import { transactionWithRetry } from "@/lib/txRetry";
import { withdrawnEmail } from "@/lib/buyerWithdrawal";
// 셀러 구독 (2026-11-23)
// - 회원 1명당 구독 셀러는 1명. 구독 셀러가 곧 폐쇄몰 캡틴(레퍼러 적립을 받는 셀러)이다.
// - 구독 해지는 없고 변경만. 변경은 30일에 1번, 바꾼 다음 주문부터 새 캡틴 기준으로 적립된다
//   (주문이 만들어질 때 mall_members.captainSellerId 를 주문에 기록하므로 지난 주문은 그대로).
// - 폐쇄몰 미가입 회원의 구독도 저장해 둔다. 가입은 쿠폰·코드·초대 링크로만 하고(2026-11-24), 그 쿠폰 셀러가 캡틴·구독 셀러가 된다.
// - 구독을 옮겨도 이전 셀러에게는 이동·취소 사실을 보여 주지 않는다(구독자 수만 줄어듦). 이력은 최고관리자만.
// - 라이브 알림(여러 셀러)은 seller_followers 로 따로 관리한다.
import { SELLER_NO_APPROVAL } from "@/lib/accountLabels";
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { getMallAccount } from "@/lib/mall/accounts";

type Db = PrismaClient | Prisma.TransactionClient;

export const SUBSCRIPTION_CHANGE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

export class SubscriptionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** 새 표가 아직 없는 DB(실서버 SQL 실행 전)에서도 화면이 깨지지 않도록 */
function tableMissing(e: unknown) {
  const code = (e as { code?: string })?.code;
  const msg = String((e as { message?: string })?.message ?? "");
  return code === "P2021" || code === "P2010" || /seller_subscription/.test(msg) && /exist/i.test(msg);
}

/** 구독 표가 DB 에 있는지(1분 캐시) — 없으면 가입 단계 셀러 선택을 강제하지 않는다(2026-11-28) */
let subReady: { at: number; ok: boolean } | null = null;
export async function subscriptionReady(db: Db): Promise<boolean> {
  if (subReady && Date.now() - subReady.at < 60_000) return subReady.ok;
  let ok = false;
  try {
    await db.sellerSubscription.findFirst({ select: { userId: true } });
    await db.sellerSubscriptionLog.findFirst({ select: { id: true } });
    ok = true;
  } catch {
    ok = false;
  }
  subReady = { at: Date.now(), ok };
  return ok;
}

export type MySubscription = {
  sellerId: string;
  changedAt: Date;
  /** 이 시각부터 다른 셀러로 바꿀 수 있음 */
  canChangeAt: Date;
  /** 표에 기록 없이 폐쇄몰 소속(캡틴)으로 계산한 구독 */
  derived: boolean;
};

const plusDays = (d: Date) => new Date(d.getTime() + SUBSCRIPTION_CHANGE_DAYS * DAY);

/** 내 구독 셀러. 표에 없으면 폐쇄몰 소속 셀러(캡틴)를 첫 구독으로 본다 */
export async function getMySubscription(db: Db, userId: string): Promise<MySubscription | null> {
  let row: { sellerId: string; changedAt: Date } | null = null;
  try {
    row = await db.sellerSubscription.findUnique({ where: { userId }, select: { sellerId: true, changedAt: true } });
  } catch (e) {
    if (!tableMissing(e)) throw e;
  }
  if (row) return { sellerId: row.sellerId, changedAt: row.changedAt, canChangeAt: plusDays(row.changedAt), derived: false };
  const m = await db.mallMember
    .findUnique({ where: { userId }, select: { entryType: true, captainSellerId: true, joinedAt: true } })
    .catch(() => null);
  if (m && m.entryType === "SELLER" && m.captainSellerId)
    return { sellerId: m.captainSellerId, changedAt: m.joinedAt, canChangeAt: plusDays(m.joinedAt), derived: true };
  return null;
}

/** 구독할 수 있는 계정인지 — 구매 회원(BUYER)만. 셀러·관리자 계정은 구독 대상이 아니라 운영자다 */
export async function assertCanSubscribe(db: Db, userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u) throw new SubscriptionError("회원 정보를 찾을 수 없어요.", 404);
  if (u.role !== "BUYER") throw new SubscriptionError("셀러·관리자 계정은 구독할 수 없어요. 구매 회원 계정으로 이용해 주세요.", 403);
  // 2026-11-28 에이전시 로그인 계정은 구매 회원 역할이지만 구독 대상이 아니다
  const { isAgencyAccount } = await import("@/lib/agencyAccount");
  if (await isAgencyAccount(userId).catch(() => false)) throw new SubscriptionError("에이전시 계정은 셀러를 구독할 수 없어요.", 403);
}

async function writeRow(tx: Db, userId: string, fromSellerId: string | null, toSellerId: string, source: string, actorUserId?: string | null) {
  const now = new Date();
  await tx.sellerSubscription.upsert({
    where: { userId },
    create: { userId, sellerId: toSellerId, source, createdAt: now, changedAt: now },
    update: { sellerId: toSellerId, source, changedAt: now },
  });
  await tx.sellerSubscriptionLog.create({ data: { userId, fromSellerId, toSellerId, source, actorUserId: actorUserId ?? null } });
}

/** 폐쇄몰 회원이면 캡틴을 새 구독 셀러로 옮긴다(다음 주문부터 적용). 셀러 본인 계정(SELF)은 건드리지 않는다 */
async function moveCaptain(tx: Db, userId: string, sellerId: string) {
  const m = await tx.mallMember.findUnique({
    where: { userId },
    select: { entryType: true, captainSellerId: true, benefitRevokedAt: true, benefitRevokedBy: true },
  });
  if (!m || m.entryType === "SELF" || m.entryType === "NONE") return false;
  if (m.entryType === "SELLER" && m.captainSellerId === sellerId) return false;
  // 회원가 해제는 옮겨도 그대로 둔다(2026-11-24) — 해제된 회원이 다른 셀러를 구독해 해제를 푸는 것을 막는다.
  // 풀어 주는 것은 최고관리자(회원 관리)만.
  await tx.mallMember.update({
    where: { userId },
    data: {
      entryType: "SELLER",
      captainSellerId: sellerId,
      inviterUserId: null,
    },
  });
  return true;
}

export type SubscribeResult = { sellerId: string; changed: boolean; captainMoved: boolean; canChangeAt: Date };

/**
 * 셀러 구독(또는 변경). 같은 셀러면 그대로. 다른 셀러로 바꾸는 것은 30일에 1번(관리자 force 는 예외).
 * 폐쇄몰 회원이면 캡틴도 함께 옮긴다.
 */
export async function subscribeSeller(
  db: PrismaClient,
  input: { userId: string; sellerId: string; source?: string; actorUserId?: string | null; force?: boolean },
): Promise<SubscribeResult> {
  const seller = await db.sellerProfile.findUnique({
    where: { id: input.sellerId },
    select: { id: true, userId: true, isApproved: true, user: { select: { isActive: true, role: true } } },
  });
  if (!seller) throw new SubscriptionError("셀러를 찾을 수 없어요.", 404);
  if (seller.userId === input.userId) throw new SubscriptionError("본인은 구독할 수 없어요.");
  // 구독할 수 있는 셀러인지(2026-11-24): 승인된·활동 중인 라이브 셀러만. 셀러 승인 전 인플루언서는 구독 대상이 아니다(관리자 force 는 예외)
  if (!input.force) {
    if (!seller.isApproved || !seller.user?.isActive || seller.user.role !== "SELLER")
      throw new SubscriptionError("지금은 구독할 수 없는 셀러예요.", 409);
    const acc = await getMallAccount(db, seller.userId);
    if (!SELLER_NO_APPROVAL && acc?.type === "INFLUENCER" && !acc.kliveboxEnabled) throw new SubscriptionError("지금은 구독할 수 없는 셀러예요.", 409);
  }
  if (!input.force) await assertCanSubscribe(db, input.userId);
  try {
    return await transactionWithRetry(db, async (tx) => {
      const cur = await getMySubscription(tx, input.userId);
      if (cur && cur.sellerId === input.sellerId) {
        if (cur.derived) await writeRow(tx, input.userId, null, input.sellerId, "MIGRATE", input.actorUserId);
        return { sellerId: cur.sellerId, changed: false, captainMoved: false, canChangeAt: cur.canChangeAt };
      }
      if (cur && !input.force && cur.canChangeAt.getTime() > Date.now()) {
        // 한국 시간 기준 날짜(서버 시간대와 무관하게)
        const d = new Date(cur.canChangeAt.getTime() + 9 * 3600_000);
        throw new SubscriptionError(
          `구독 셀러는 ${SUBSCRIPTION_CHANGE_DAYS}일에 한 번만 바꿀 수 있어요. ${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}부터 바꿀 수 있어요.`,
          429,
        );
      }
      await writeRow(tx, input.userId, cur?.sellerId ?? null, input.sellerId, input.source ?? (input.force ? "ADMIN" : "SUBSCRIBE"), input.actorUserId);
      const captainMoved = await moveCaptain(tx, input.userId, input.sellerId);
      return { sellerId: input.sellerId, changed: true, captainMoved, canChangeAt: plusDays(new Date()) };
    });
  } catch (e) {
    if (tableMissing(e)) throw new SubscriptionError("구독 기능을 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
    throw e;
  }
}

/**
 * 폐쇄몰 가입 때 호출 — 쿠폰·코드로 들어온 셀러를 구독 셀러로 맞춘다(30일 제한 없음).
 * 표가 아직 없으면 조용히 넘어간다(가입은 그대로 진행).
 */
export async function syncSubscriptionOnJoin(tx: Db, userId: string, sellerId: string, source: "COUPON" | "CODE" | "SUBSCRIBE") {
  try {
    const row = await tx.sellerSubscription.findUnique({ where: { userId }, select: { sellerId: true } });
    if (row?.sellerId === sellerId) return;
    await writeRow(tx, userId, row?.sellerId ?? null, sellerId, source, userId);
  } catch (e) {
    if (!tableMissing(e)) throw e;
  }
}

/** 폐쇄몰 미가입 상태에서 저장해 둔 구독 셀러(가입하면 캡틴이 됨) */
export async function pendingSubscriptionSellerId(db: Db, userId: string): Promise<string | null> {
  try {
    const row = await db.sellerSubscription.findUnique({ where: { userId }, select: { sellerId: true } });
    return row?.sellerId ?? null;
  } catch (e) {
    if (tableMissing(e)) return null;
    throw e;
  }
}

/** 셀러별 현재 구독자 수(표 기록 + 기록 없이 소속만 있는 기존 폐쇄몰 회원) */
export async function countSubscribers(db: Db, sellerIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(sellerIds.map((id) => [id, 0]));
  if (!sellerIds.length) return out;
  // 구버전에서 탈퇴 뒤 남은 연결도 제외한다. 정지된 일반 계정은 기존 집계 기준을 따른다.
  const removed = await db.user.findMany({
    where: { isActive: false, email: { startsWith: "withdrawn.", endsWith: "@deleted.klivebox.example" } },
    select: { id: true, email: true },
  });
  const withdrawn = removed.filter((u) => u.email === withdrawnEmail(u.id)).map((u) => u.id);
  const currentUsers = withdrawn.length ? { userId: { notIn: withdrawn } } : {};
  let rowUsers = new Set<string>();
  try {
    const rows = await db.sellerSubscription.groupBy({ by: ["sellerId"], where: { ...currentUsers, sellerId: { in: sellerIds } }, _count: { _all: true } });
    for (const r of rows) out.set(r.sellerId, (out.get(r.sellerId) ?? 0) + r._count._all);
    const members = await db.mallMember.findMany({
      where: { ...currentUsers, entryType: "SELLER", captainSellerId: { in: sellerIds } },
      select: { userId: true, captainSellerId: true },
    });
    if (members.length) {
      const has = await db.sellerSubscription.findMany({ where: { userId: { in: members.map((m) => m.userId) } }, select: { userId: true } });
      rowUsers = new Set(has.map((h) => h.userId));
    }
    for (const m of members) if (!rowUsers.has(m.userId) && m.captainSellerId) out.set(m.captainSellerId, (out.get(m.captainSellerId) ?? 0) + 1);
  } catch (e) {
    if (!tableMissing(e)) throw e;
    const g = await db.mallMember.groupBy({ by: ["captainSellerId"], where: { ...currentUsers, entryType: "SELLER", captainSellerId: { in: sellerIds } }, _count: { _all: true } });
    for (const r of g) if (r.captainSellerId) out.set(r.captainSellerId, r._count._all);
  }
  return out;
}

/**
 * 이 셀러를 한 번이라도 구독했던 회원(현재 구독 + 지난 구독). 셀러 크루/팬 목록에 쓰며,
 * 지금 구독 중인지는 셀러에게 회원별로 보여 주지 않는다(옮긴 사실이 드러나지 않도록).
 */
export async function everSubscribedUserIds(db: Db, sellerId: string): Promise<string[]> {
  const ids = new Set<string>();
  try {
    const [rows, logs] = await Promise.all([
      db.sellerSubscription.findMany({ where: { sellerId }, select: { userId: true } }),
      db.sellerSubscriptionLog.findMany({ where: { OR: [{ toSellerId: sellerId }, { fromSellerId: sellerId }] }, select: { userId: true }, distinct: ["userId"] }),
    ]);
    rows.forEach((r) => ids.add(r.userId));
    logs.forEach((r) => ids.add(r.userId));
  } catch (e) {
    if (!tableMissing(e)) throw e;
  }
  const members = await db.mallMember
    .findMany({ where: { entryType: "SELLER", captainSellerId: sellerId }, select: { userId: true } })
    .catch(() => []);
  members.forEach((m) => ids.add(m.userId));
  return [...ids];
}

/** 최고관리자용 — 회원의 구독 변경 이력 */
export async function subscriptionHistory(db: Db, userId: string) {
  try {
    return await db.sellerSubscriptionLog.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 });
  } catch (e) {
    if (tableMissing(e)) return [];
    throw e;
  }
}
