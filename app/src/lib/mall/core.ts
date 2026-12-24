import { ORDER_BUSY_MESSAGE, isDbBusy, transactionWithRetry } from "@/lib/txRetry";
import { channelPrices, channelUnitPrice } from "@/lib/klivebox/prices";
// K 라이브 박스 폐쇄몰 — DB 처리(가입·주문·결제완료·구매확정·취소/반품·포인트·정산)
// 모든 함수는 prisma 클라이언트를 인자로 받는다(테스트·시뮬레이션에서 별도 DB를 쓰기 위함).
// 금액은 원 단위 정수로 다루고, Decimal 컬럼에는 숫자로 넣는다.
import { mallPhoneOwner, releaseBuyerMembership } from "@/lib/buyerWithdrawal";
import { orderAgencySnapshot } from "@/lib/agency";
import { partnerAgencyFee, partnerAgencySnapshotForSeller } from "@/lib/partnerAgency";
import { releaseLinkedStockInTx, reserveLinkedStockInTx } from "@/lib/mall/linkedStock";
import { mallCardAmounts } from "@/lib/cardFee";
import { createHash } from "node:crypto";
import { brandSplitSnapshot } from "./brandSplit";
import { AGENCY_MODE, PARTNER_ENABLED, PARTNER_PRODUCTS_PRIVATE } from "@/lib/accountLabels";
// K 라이브 박스(본사) K 브랜드몰 배분 — partnerSplit.PARTNER_SPLIT_ENABLED 와 같은 조건
const PARTNER_SPLIT_ENABLED = PARTNER_ENABLED && PARTNER_PRODUCTS_PRIVATE;
import type { MallOrder, Prisma, PrismaClient } from "@/generated/prisma";
import { MALL_RATE_DEFAULTS, MALL_SETTING_KEYS, parseMallRates, resolveSellerRates, type MallRates, type MallSellerRateOverride } from "./rates";
import { computeOrder, computeRewards, effectiveDiscountRate, type MallEntry } from "./pricing";
import { syncSubscriptionOnJoin } from "@/lib/subscription";
import { accountTablesReady, captainContext, getMallAccount, isTestUser, productBrandMap, sellerAccountType, spreadShares, uplineChain } from "./accounts";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export class MallError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const n = (v: unknown) => Number(v ?? 0);

export type MallOption = { label: string; extraPrice: number; soldOut?: boolean };
export function parseOptions(raw?: string | null): MallOption[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((o) => o && typeof o.label === "string" && o.label.trim())
      .map((o) => ({ label: String(o.label).trim(), extraPrice: Math.max(0, Math.floor(Number(o.extraPrice) || 0)), soldOut: Boolean(o.soldOut) }));
  } catch {
    return [];
  }
}

// ── 설정 ─────────────────────────────────────
export async function loadMallRates(db: Db | Tx): Promise<MallRates> {
  try {
    const rows = await db.setting.findMany({
      where: { key: { in: Object.values(MALL_SETTING_KEYS) } },
      select: { key: true, value: true },
    });
    return parseMallRates(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  } catch {
    return { ...MALL_RATE_DEFAULTS };
  }
}

/** 셀러별 지정 비율(없으면 null → 공통값) */
export async function loadSellerOverride(db: Db | Tx, sellerId?: string | null): Promise<MallSellerRateOverride | null> {
  if (!sellerId) return null;
  // 인플루언서·바이어용 셀러 계정은 개인별 적립률이 없으면 유형별 기본 수익률을 쓴다(2026-11-22)
  const accountType = await sellerAccountType(db, sellerId);
  try {
    const r = await db.mallSellerRate.findUnique({ where: { sellerId } });
    if (!r) return accountType ? { discountRate: null, commissionRate: null, selfDiscountRate: null, accountType } : null;
    const v = (x: unknown) => (x === null || x === undefined ? null : Number(x));
    return { discountRate: v(r.discountRate), commissionRate: v(r.commissionRate), selfDiscountRate: v(r.selfDiscountRate), accountType };
  } catch {
    return accountType ? { discountRate: null, commissionRate: null, selfDiscountRate: null, accountType } : null;
  }
}

/** 셀러의 실제 적용 비율(셀러별 지정값 우선, 없으면 공통값) */
export async function sellerEffectiveRates(db: Db | Tx, sellerId: string, rates?: MallRates) {
  const r = rates ?? (await loadMallRates(db));
  return resolveSellerRates(r, await loadSellerOverride(db, sellerId));
}

// ── 코드 ─────────────────────────────────────
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 헷갈리는 0/O, 1/I 제외
export function randomCode(len = 8) {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}
export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");

/** 셀러 코드·회원 내부 코드·1인 초대 링크는 같은 입력칸을 쓰므로 서로 겹치지 않게 만든다. */
export async function uniqueCode(db: Db | Tx, prefix = "", len = 8): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = (prefix + randomCode(len)).slice(0, 32);
    const [a, b, c] = await Promise.all([
      db.mallSellerCode.findUnique({ where: { code }, select: { id: true } }),
      db.mallMember.findUnique({ where: { inviteCode: code }, select: { userId: true } }),
      db.mallPersonalInvite.findUnique({ where: { token: code }, select: { id: true } }).catch(() => null),
    ]);
    if (!a && !b && !c) return code;
  }
  throw new MallError("코드를 만들지 못했습니다. 다시 시도해 주세요.", 500);
}

export async function isCodeTaken(db: Db | Tx, code: string) {
  const [a, b, c] = await Promise.all([
    db.mallSellerCode.findUnique({ where: { code }, select: { id: true } }),
    db.mallMember.findUnique({ where: { inviteCode: code }, select: { userId: true } }),
    db.mallPersonalInvite.findUnique({ where: { token: code }, select: { id: true } }).catch(() => null),
  ]);
  return Boolean(a || b || c);
}

// ── 코드 확인(가입 전 미리보기) ──────────────────
export type CodeLookup =
  | { kind: "SELLER"; codeId: string; sellerId: string; sellerUserId: string; shopName: string; discountRate: number; personalInviteId?: string; personalPhone?: string }
  | { kind: "CREW"; inviterUserId: string; discountRate: number }
  | { kind: "INVALID"; reason: string };

export async function lookupCode(db: Db | Tx, raw: string, rates?: MallRates): Promise<CodeLookup> {
  const code = normalizeCode(raw || "");
  if (!code) return { kind: "INVALID", reason: "코드를 입력해 주세요." };
  const r = rates ?? (await loadMallRates(db));
  const sc = await db.mallSellerCode.findUnique({ where: { code } });
  if (sc) {
    const now = new Date();
    if (!sc.isActive) return { kind: "INVALID", reason: "사용이 중지된 코드입니다." };
    if (sc.startAt && sc.startAt > now) return { kind: "INVALID", reason: "아직 사용 기간이 아닌 코드입니다." };
    if (sc.endAt && sc.endAt < now) return { kind: "INVALID", reason: "사용 기간이 끝난 코드입니다." };
    if (sc.maxUses != null && sc.usedCount >= sc.maxUses) return { kind: "INVALID", reason: "선착순 수량이 모두 소진된 코드입니다." };
    const seller = await db.sellerProfile.findUnique({ where: { id: sc.sellerId }, select: { userId: true, shopName: true } });
    if (!seller) return { kind: "INVALID", reason: "셀러 정보를 찾을 수 없습니다." };
    const eff = resolveSellerRates(r, await loadSellerOverride(db, sc.sellerId));
    return {
      kind: "SELLER",
      codeId: sc.id,
      sellerId: sc.sellerId,
      sellerUserId: seller.userId,
      shopName: seller.shopName,
      discountRate: eff.discountRate,
    };
  }
  // 1인 전용 초대(알림톡으로 받은 링크): 받은 사람 번호로만 1번
  const pi = await db.mallPersonalInvite.findUnique({ where: { token: code } }).catch(() => null);
  if (pi) {
    if (pi.usedAt) return { kind: "INVALID", reason: "이미 사용한 초대 링크예요. 초대는 받은 분이 한 번만 쓸 수 있어요." };
    if (pi.expiresAt < new Date()) return { kind: "INVALID", reason: "기간이 지난 초대 링크예요. 셀러에게 다시 요청해 주세요." };
    const sc2 = await db.mallSellerCode.findUnique({ where: { id: pi.codeId }, select: { code: true } });
    if (!sc2) return { kind: "INVALID", reason: "초대한 셀러의 코드를 찾을 수 없어요." };
    const base = await lookupCode(db, sc2.code, r);
    if (base.kind !== "SELLER") return base;
    return { ...base, personalInviteId: pi.id, personalPhone: pi.phone };
  }
  // 회원 개인 초대 코드(2차 추천)는 기본 꺼짐 — 최고관리자가 '2차 추천 적립' 스위치를 켰을 때만 쓸 수 있다(2026-11-22)
  const inviter = await db.mallMember.findUnique({ where: { inviteCode: code }, select: { userId: true, entryType: true, benefitRevokedAt: true } });
  if (inviter) {
    if (r.crewRewardEnabled !== 1) return { kind: "INVALID", reason: "회원끼리 초대하는 코드는 지금 쓸 수 없어요. 셀러가 발급한 쿠폰·코드로 가입해 주세요." };
    if (inviter.entryType === "NONE" || inviter.benefitRevokedAt) return { kind: "INVALID", reason: "지금은 쓸 수 없는 초대 코드예요." };
    return { kind: "CREW", inviterUserId: inviter.userId, discountRate: r.crewDiscountRate };
  }
  return { kind: "INVALID", reason: "등록되지 않은 코드입니다." };
}

// ── 가입 ─────────────────────────────────────
/**
 * 폐쇄몰 회원 등록. 셀러 쿠폰·코드 또는 회원 초대 코드(링크)로만 가입할 수 있다(코드 없는 가입 없음).
 * 소속(캡틴)은 셀러 구독으로 30일에 한 번 바꿀 수 있다(2026-11-23, lib/subscription.ts). 셀러 계정은 가입 없이 셀러 본인 구매가로 이용한다.
 */
export type JoinPhone = { phone: string; source: "KAKAO" | "NAVER" | "SMS" };

/**
 * 폐쇄몰 회원 등록. 셀러 쿠폰·코드(또는 셀러가 보낸 1인 전용 초대 링크)로만 가입한다.
 * 확인된 전화번호가 있어야 하고, 전화번호 1개당 몰 회원은 1명이다(셀러 본인 계정은 예외).
 */
async function lockMallUser(tx: Tx, userId: string) {
  const users = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${userId} AND isActive = 1 FOR UPDATE`;
  if (!users.length) throw new MallError("이용할 수 있는 회원 계정이 아닙니다.", 403);
}

async function claimVerifiedPhone(tx: Tx, userId: string, phone: string) {
  const owner = await mallPhoneOwner(tx, phone, userId);
  if (!owner) return;
  if (!owner.withdrawn) throw new MallError("이 전화번호로 이미 등록된 몰 회원이 있어요. 한 사람당 한 계정만 등록할 수 있어요.", 409);
  await releaseBuyerMembership(tx, owner.userId);
}

/** 2차 추천 적립을 사용하는 경우에만 회원 초대 코드를 받는다. */
async function joinAsCrew(
  tx: Tx,
  userId: string,
  existing: { userId: string } | null,
  found: { inviterUserId: string; discountRate: number },
  phoneInfo?: JoinPhone | null,
) {
  if (found.inviterUserId === userId) throw new MallError("본인 초대 코드로는 가입할 수 없습니다.");
  const phone = phoneInfo?.phone ? phoneInfo.phone.replace(/[^0-9]/g, "") : "";
  if (!/^01[016789][0-9]{7,8}$/.test(phone)) throw new MallError("PHONE_REQUIRED", 428);
  await claimVerifiedPhone(tx, userId, phone);

  const data = {
    entryType: "CREW" as MallEntry,
    captainSellerId: null,
    sellerCodeId: null,
    inviterUserId: found.inviterUserId,
    discountRate: found.discountRate,
    phone,
    phoneSource: phoneInfo!.source,
  };
  try {
    if (existing) return await tx.mallMember.update({ where: { userId }, data });
    const inviteCode = await uniqueCode(tx);
    return await tx.mallMember.create({ data: { userId, inviteCode, ...data } });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new MallError("이 전화번호로 이미 등록된 몰 회원이 있어요. 한 사람당 한 계정만 등록할 수 있어요.", 409);
    throw e;
  }
}

export async function joinMall(db: Db, userId: string, rawCode?: string | null, phoneInfo?: JoinPhone | null) {
  return db.$transaction(async (tx) => {
    await lockMallUser(tx, userId);
    const existing = await tx.mallMember.findUnique({ where: { userId } });
    if (existing && existing.entryType !== "NONE") {
      if (rawCode) throw new MallError(existing.entryType === "SELF" ? "셀러 계정은 셀러 구매가로 이용해요. 코드 등록이 필요 없어요." : "이미 소속이 정해진 회원이에요. 셀러를 바꾸려면 그 셀러를 구독해 주세요(30일에 한 번).", 409);
      return existing;
    }
    const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true, sellerProfile: { select: { id: true } } } });
    if (!user) throw new MallError("회원 정보를 찾을 수 없습니다.", 404);
    if (user.role === "SELLER" && user.sellerProfile) {
      if (existing) return existing;
      const self = await ensureSelfMember(tx, userId);
      if (!self) throw new MallError("셀러 정보를 찾을 수 없습니다.", 404);
      return self;
    }
    if (!rawCode || !normalizeCode(rawCode)) {
      // 2026-11-24 대표 결정: 셀러 구독만으로는 가입할 수 없다 — 쿠폰·코드·초대 링크가 있어야 한다
      // (쿠폰의 선착순 수량·사용 기간·1인 전용 초대 제한을 지키기 위해). 구독은 가입 후 캡틴 변경에만 쓴다.
      throw new MallError("셀러에게 받은 쿠폰·코드나 초대 링크로만 가입할 수 있어요. 코드를 입력해 주세요.");
    }
    // 코드부터 확인한다 → 잘못된 코드면 문자 인증(요금 발생)을 받기 전에 바로 알려 준다
    const rates = await loadMallRates(tx);
    const found = await lookupCode(tx, rawCode, rates);
    if (found.kind === "INVALID") throw new MallError(found.reason);
    if (found.kind === "CREW") return joinAsCrew(tx, userId, existing, found, phoneInfo);
    if (found.sellerUserId === userId) throw new MallError("본인 코드로는 가입할 수 없습니다.");
    const phone = phoneInfo?.phone ? phoneInfo.phone.replace(/[^0-9]/g, "") : "";
    if (!/^01[016789][0-9]{7,8}$/.test(phone)) throw new MallError("PHONE_REQUIRED", 428);
    await claimVerifiedPhone(tx, userId, phone);

    if (found.personalInviteId) {
      // 1인 전용 초대: 받은 사람 번호와 같아야 하고, 한 번만 쓸 수 있다(동시에 눌러도 1번)
      if (found.personalPhone !== phone) throw new MallError("이 초대 링크는 초대받은 분의 전화번호로만 쓸 수 있어요.", 403);
      const used = await tx.mallPersonalInvite.updateMany({ where: { id: found.personalInviteId, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date(), usedByUserId: userId } });
      if (used.count !== 1) throw new MallError("이미 사용한 초대 링크예요.", 409);
    }
    // 선착순 수량은 동시에 들어와도 넘지 않게 조건부로 올린다(비어 있으면 무제한).
    const limit = await tx.mallSellerCode.findUnique({ where: { id: found.codeId }, select: { maxUses: true } });
    const bumped = await tx.mallSellerCode.updateMany({
      where: limit?.maxUses == null
        ? { id: found.codeId, isActive: true }
        : { id: found.codeId, isActive: true, usedCount: { lt: limit.maxUses } },
      data: { usedCount: { increment: 1 } },
    });
    if (bumped.count !== 1) throw new MallError("선착순 수량이 모두 소진된 코드입니다.");
    const data = {
      entryType: "SELLER" as MallEntry,
      captainSellerId: found.sellerId,
      sellerCodeId: found.codeId,
      inviterUserId: null,
      discountRate: found.discountRate,
      phone,
      phoneSource: phoneInfo!.source,
    };
    try {
      const saved = existing
        ? await tx.mallMember.update({ where: { userId }, data })
        : await tx.mallMember.create({ data: { userId, inviteCode: await uniqueCode(tx), ...data } });
      // 쿠폰·코드로 들어온 셀러가 곧 구독 셀러(캡틴)
      await syncSubscriptionOnJoin(tx, userId, found.sellerId, found.personalInviteId ? "COUPON" : "CODE");
      return saved;
    } catch (e) {
      // 같은 번호로 동시에 등록하면 DB 의 '전화번호 1개당 1명' 제약이 막는다
      if ((e as { code?: string })?.code === "P2002") throw new MallError("이 전화번호로 이미 등록된 몰 회원이 있어요. 한 사람당 한 계정만 등록할 수 있어요.", 409);
      throw e;
    }
  });
}

/**
 * 회원가 해제/복구(⑤). 셀러는 자기가 데려온 회원만, 관리자는 모든 회원.
 * 해제된 회원은 정상가로 구매하고 셀러 적립도 생기지 않는다. 이미 낸 주문은 그대로.
 */
export async function setMemberBenefit(
  db: Db,
  input: { memberUserId: string; actorUserId: string; revoke: boolean; reason?: string | null; sellerId?: string | null },
) {
  const m = await db.mallMember.findUnique({ where: { userId: input.memberUserId } });
  if (!m) throw new MallError("몰 회원을 찾을 수 없어요.", 404);
  if (m.entryType === "SELF") throw new MallError("셀러 본인 계정은 해제할 수 없어요.");
  if (input.sellerId && m.captainSellerId !== input.sellerId) throw new MallError("내가 데려온 회원만 해제할 수 있어요.", 403);
  // 셀러는 자기가 해제한 것만 풀 수 있다 — 관리자가 해제한 회원은 관리자만 복구(셀러가 덮어써서 풀 수도 없음)
  if (input.sellerId && m.benefitRevokedAt && m.benefitRevokedBy && m.benefitRevokedBy !== input.actorUserId)
    throw new MallError(input.revoke ? "이미 관리자가 회원가를 해제한 회원이에요." : "관리자가 해제한 회원은 관리자만 복구할 수 있어요.", 403);
  const reason = (input.reason ?? "").trim().slice(0, 200) || null;
  return db.mallMember.update({
    where: { userId: m.userId },
    data: input.revoke
      ? { benefitRevokedAt: new Date(), benefitRevokedBy: input.actorUserId, benefitRevokeReason: reason }
      : { benefitRevokedAt: null, benefitRevokedBy: null, benefitRevokeReason: null },
  });
}

/** 셀러 계정의 본인 구매용 회원 정보(없으면 만든다). 셀러가 아니면 null */
export async function ensureSelfMember(tx: Tx, userId: string) {
  const existing = await tx.mallMember.findUnique({ where: { userId } });
  if (existing) return existing;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true, sellerProfile: { select: { id: true } } } });
  if (user?.role !== "SELLER" || !user.sellerProfile) return null;
  const inviteCode = await uniqueCode(tx);
  return tx.mallMember.create({
    data: { userId, inviteCode, entryType: "SELF", captainSellerId: user.sellerProfile.id, discountRate: 0 },
  });
}

// ── 포인트 ────────────────────────────────────
async function changePoints(
  tx: Tx,
  userId: string,
  delta: number,
  reason: "EARN" | "USE" | "REFUND" | "REVOKE" | "ADJUST" | "EXPIRE",
  extra: { orderId?: string; rewardId?: string; memo?: string; allowNegative?: boolean } = {},
) {
  if (delta === 0) return null;
  if (delta < 0 && !extra.allowNegative) {
    const r = await tx.mallMember.updateMany({
      where: { userId, pointBalance: { gte: -delta } },
      data: { pointBalance: { increment: delta } },
    });
    if (r.count !== 1) throw new MallError("포인트가 부족합니다.");
  } else {
    const r = await tx.mallMember.updateMany({ where: { userId }, data: { pointBalance: { increment: delta } } });
    if (r.count !== 1) throw new MallError("폐쇄몰 회원 정보가 없습니다.", 404);
  }
  const m = await tx.mallMember.findUnique({ where: { userId }, select: { pointBalance: true } });
  return tx.mallPointLedger.create({
    data: {
      userId,
      delta,
      balanceAfter: n(m?.pointBalance),
      reason,
      orderId: extra.orderId,
      rewardId: extra.rewardId,
      memo: extra.memo,
    },
  });
}

export async function adjustPoints(db: Db, userId: string, delta: number, memo: string) {
  if (!Number.isInteger(delta) || delta === 0) throw new MallError("조정 포인트를 정수로 입력해 주세요.");
  return db.$transaction((tx) => changePoints(tx, userId, delta, "ADJUST", { memo }));
}

// ── 주문 ─────────────────────────────────────
export type PlaceOrderInput = {
  group?: { slug: string; coupon: string; expectedUnit?: number; expectedUnits?: number[]; expectedTotal: number; requestId: string; clearCart?: boolean };
  userId: string;
  items: { productId: string; quantity: number; optionLabel?: string | null }[];
  pointRequested?: number;
  address?: {
    receiverName?: string;
    receiverPhone?: string;
    zipCode?: string;
    address1?: string;
    address2?: string;
    memo?: string;
  };
  payMethod?: string;
};

/** 공동구매 주문번호: 같은 주문서(requestId)는 항상 같은 번호라 다시 눌러도 주문이 두 번 생기지 않는다. G + 10자리(2026-12-17, 예전 33자리에서 단축) */
function groupOrderNumber(requestId: string) {
  const digest = createHash("sha256").update("group-order:" + requestId).digest();
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let code = "", buffer = 0, size = 0, index = 0;
  while (code.length < 10) {
    if (size < 5) { buffer = ((buffer << 8) | digest[index++]) & 0xffff; size += 8; }
    code += alphabet[(buffer >> (size - 5)) & 31];
    size -= 5;
  }
  return "G" + code;
}

function orderNumber() {
  // 한국 시간 기준(서버 시간대와 무관하게) — 2026-11-24
  const d = new Date(Date.now() + 9 * 3600_000);
  const p = (x: number) => String(x).padStart(2, "0");
  return `M${String(d.getUTCFullYear()).slice(2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${randomCode(5)}`;
}

/** 주문 생성: 재고 차감·포인트 차감까지 한 번에. 결제할 금액이 0원이면 바로 결제 완료 처리. */
type ChainRow = { userId: string; side: "SELLER" | "BRAND"; level: number; rate: number; sourceUserId: string | null; brandUserId?: string | null };

/**
 * 주문 시점의 소속·비율 기록 (2026-11-23 소속 구조)
 * - 판 사람 줄(SELLER): 셀러·인플루언서가 데려온 회원 구매일 때, 그 위 파트너·총판이 차등으로 가져간다
 * - 공급 브랜드 줄(BRAND): 바이어(브랜드사) 상품이 팔리면, 그 바이어 위 파트너·총판이 차등으로 가져간다
 * - 테스트 계정 주문은 기록만 하고 수익은 없다
 */
async function recordAttribution(
  tx: Tx,
  order: { id: string; userId: string; captainSellerId: string | null },
  ctx: { entry: MallEntry; revoked: boolean; rewardRate: number | null; rates: MallRates },
) {
  if (!(await accountTablesReady())) return;
  const db = tx as any;
  const cap = ctx.entry === "SELLER" || ctx.entry === "SELF" ? await captainContext(db, order.captainSellerId) : null;
  const isTest = (await isTestUser(db, order.userId)) || (cap?.captainUserId ? await isTestUser(db, cap.captainUserId) : false);
  const chain: ChainRow[] = [];
  // 2026-11-24 에이전시 방식: 총판·파트너 차등 수익은 만들지 않는다(에이전시 수수료는 월별로 따로 계산·정산)
  if (!isTest && !AGENCY_MODE) {
    // 판 사람 줄: 셀러·인플루언서가 데려온 회원(SELLER 단계)의 구매. 회원가 해제·본인 구매는 없음
    if (ctx.entry === "SELLER" && !ctx.revoked && cap?.captainUserId) {
      const ups = await uplineChain(db, cap.captainUserId);
      for (const sh of spreadShares(ups, ctx.rewardRate ?? 0))
        chain.push({ userId: sh.userId, side: "SELLER", level: sh.level, rate: sh.rate, sourceUserId: sh.sourceUserId ?? cap.captainUserId });
    }
    // 공급 브랜드 줄: 이 주문에 들어 있는 바이어(브랜드사) 상품별
    const items = await db.mallOrderItem.findMany({ where: { orderId: order.id }, select: { productId: true } });
    const bmap = await productBrandMap(db, items.map((i: { productId: string }) => i.productId));
    for (const brandUserId of new Set(bmap.values())) {
      if (await isTestUser(db, brandUserId)) continue;
      const ups = await uplineChain(db, brandUserId);
      for (const sh of spreadShares(ups, 0))
        chain.push({ userId: sh.userId, side: "BRAND", level: sh.level, rate: sh.rate, sourceUserId: sh.sourceUserId ?? brandUserId, brandUserId });
    }
  }
  const first = chain.find((c) => c.side === "SELLER" && c.level === 1) ?? chain.find((c) => c.side === "SELLER") ?? null;
  await db.mallOrderAttribution.create({
    data: {
      orderId: order.id,
      captainSellerId: order.captainSellerId,
      captainUserId: cap?.captainUserId ?? null,
      captainType: ctx.entry === "SELF" ? "SELF" : cap?.type ?? null,
      captainRate: ctx.rewardRate,
      partnerUserId: first?.userId ?? null,
      partnerRate: first?.rate ?? null,
      chain: chain.length ? JSON.stringify(chain) : null,
      isTest,
    },
  });
}

function parseChain(raw: unknown): ChainRow[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => x && typeof x.userId === "string" && (x.side === "SELLER" || x.side === "BRAND") && Number(x.rate) > 0) : [];
  } catch {
    return [];
  }
}

/**
 * 결제 완료 시 상위 수익(총판·파트너) 만들기.
 * 기준 금액: 판 사람 줄 = 상품 금액(할인 후, 배송비 제외), 브랜드 줄 = 그 바이어 상품 금액.
 * 플랫폼 마진(상품 금액 − 공급·브랜드 정산 − 셀러 적립·포인트)을 넘으면 넘는 만큼 위쪽부터 줄인다.
 */
async function createChainRewards(tx: Tx, order: any, attr: any, costOfRewards: number) {
  const chain = parseChain(attr?.chain);
  if (!chain.length) return;
  const d = tx as any;
  const items = await tx.mallOrderItem.findMany({ where: { orderId: order.id }, select: { productId: true, lineAmount: true, unitSupply: true, quantity: true } });
  const bmap = await productBrandMap(d, items.map((i) => i.productId));
  const brandAcc = new Map<string, Awaited<ReturnType<typeof getMallAccount>>>();
  for (const b of new Set(bmap.values())) brandAcc.set(b, await getMallAccount(d, b));
  const itemAmount = Math.max(0, Math.floor(n(order.itemAmount)));
  let payout = 0;
  const brandBase = new Map<string, number>();
  for (const it of items) {
    const line = n(it.lineAmount);
    const b = bmap.get(it.productId);
    const acc = b ? brandAcc.get(b) : null;
    if (b) brandBase.set(b, (brandBase.get(b) ?? 0) + line);
    if (acc?.brandBasis === "SALES") payout += line * (1 - (acc.brandRate ?? 0) / 100);
    else payout += n(it.unitSupply) * it.quantity;
  }
  let room = Math.max(0, Math.floor(itemAmount - payout - costOfRewards));
  // 아래 단계부터(판 사람 줄 → 브랜드 줄) 마진 안에서 배분
  const ordered = [...chain].sort((a, b) => (a.side === b.side ? a.level - b.level : a.side === "SELLER" ? -1 : 1));
  // 같은 사람이 같은 줄에서 여러 번 받을 수 있다(예: 같은 파트너 아래 브랜드사 2곳 상품을 한 주문에 구매) →
  // 주문·사람·줄당 1건만 저장되므로 합쳐서 저장한다(2026-11-24, 예전에는 두 번째 몫이 빠졌음)
  const merged = new Map<string, { c: ChainRow; base: number; amount: number }>();
  for (const c of ordered) {
    const base = c.side === "SELLER" ? itemAmount : Math.floor(brandBase.get(c.brandUserId ?? "") ?? 0);
    let amount = Math.floor((base * n(c.rate)) / 100);
    if (amount > room) amount = room;
    if (amount <= 0) continue;
    room -= amount;
    const key = `${c.userId}|${c.side}`;
    const cur = merged.get(key);
    if (cur) {
      cur.base += base;
      cur.amount += amount;
    } else merged.set(key, { c, base, amount });
  }
  for (const { c, base, amount } of merged.values()) {
    // 여러 건을 합친 경우 비율은 실제 지급액 기준 평균(소수 둘째 자리)
    const rate = base > 0 ? Math.round((amount / base) * 10000) / 100 : n(c.rate);
    await d.mallPartnerReward.upsert({
      where: { orderId_partnerUserId_side: { orderId: order.id, partnerUserId: c.userId, side: c.side } },
      create: {
        orderId: order.id,
        partnerUserId: c.userId,
        side: c.side,
        level: c.level,
        sourceUserId: c.sourceUserId,
        influencerSellerId: c.side === "SELLER" ? order.captainSellerId : null,
        baseAmount: base,
        rate: c.side === "SELLER" ? n(c.rate) : rate,
        amount,
        status: "PENDING",
      },
      update: {},
    });
  }
}

export async function placeOrder(db: Db, input: PlaceOrderInput) {
  if (!input.items?.length) throw new MallError("주문할 상품이 없습니다.");
  if (input.items.length > 50) throw new MallError("한 번에 50개 상품까지 주문할 수 있습니다.");
  const order = await transactionWithRetry(db, async (tx) => {
    await lockMallUser(tx, input.userId);
    const groupNumber = input.group ? groupOrderNumber(input.group.requestId) : null;
    if (groupNumber) {
      const existing = await tx.mallOrder.findUnique({ where: { orderNumber: groupNumber } });
      if (existing && existing.userId === input.userId) return existing;
      if (existing) throw new MallError("주문서를 다시 열어 주세요.", 409);
    }
    const group = input.group ? await tx.groupStore.findFirst({
      where: { seller: { slug: input.group.slug, isApproved: true, user: { isActive: true } } },
      select: { sellerId: true, coupon: true }
    }) : null;
    if (input.group && !group) throw new MallError("공동구매 몰 주문 정보를 확인해 주세요.");
    let invited = !!group && group.coupon === input.group?.coupon;
    if (group) {
      const membership = await tx.groupMember.findUnique({ where:{sellerId_userId:{sellerId:group.sellerId,userId:input.userId}} });
      if (membership?.blocked || (input.group?.clearCart && !membership)) throw new MallError("이 몰에서 주문할 수 없는 계정입니다.",403);
      // 한 번 셀러 쿠폰·초대 링크로 들어온 회원은 다음 주문도 공동구매가·셀러 적립 대상(2026-12-17)
      if (membership?.couponUsedAt) invited = true;
      const productIds = [...new Set(input.items.map(item => item.productId))];
      const count = await tx.groupListing.count({ where:{sellerId:group.sellerId,productId:{in:productIds}} });
      if (count !== productIds.length) throw new MallError("이 공동구매 몰에 진열된 상품만 주문할 수 있어요.");
      if (input.group?.clearCart) {
        const cart = await tx.groupCartItem.findMany({ where:{sellerId:group.sellerId,userId:input.userId} });
        if (cart.length !== input.items.length || input.items.some(item=>!cart.some(row=>
          row.productId===item.productId && row.optionLabel===(item.optionLabel || "") && row.quantity===item.quantity
        ))) throw new MallError("장바구니가 변경됐습니다. 새로고침하고 다시 주문해 주세요.",409);
      }
    }
    const member = group
      ? { entryType: invited ? "SELLER" as const : "NONE" as const, captainSellerId: group.sellerId, benefitRevokedAt: null, pointBalance: 0, inviterUserId: null }
      : (await tx.mallMember.findUnique({ where: { userId: input.userId } })) ?? (await ensureSelfMember(tx, input.userId));
    if (!member || (!group && member.entryType === "NONE")) throw new MallError("셀러 쿠폰·코드나 초대 링크로 가입한 회원만 주문할 수 있습니다.", 403);
    const rates = await loadMallRates(tx);
    const entry = member.entryType as MallEntry;
    const override = entry === "SELLER" || entry === "SELF" ? await loadSellerOverride(tx, member.captainSellerId) : null;
    const revoked = Boolean(member.benefitRevokedAt);
    const discountRate = effectiveDiscountRate({ entryType: entry, benefitRevokedAt: member.benefitRevokedAt }, rates, override);
    // 적립률도 주문할 때 정해 둔다(이후 비율을 바꿔도 이 주문은 그대로). 회원가 해제·크루(철회)는 적립 없음
    const crewOn = rates.crewRewardEnabled === 1;
    const rewardRate =
      entry === "SELLER" && !revoked
        ? resolveSellerRates(rates, override).commissionRate
        : entry === "CREW" && crewOn && !revoked
          ? rates.crewPointRate
          : null;
    const ids = [...new Set(input.items.map((i) => i.productId))];
    const products = await tx.mallProduct.findMany({ where: { id: { in: ids } } });
    const map = new Map(products.map((p) => [p.id, p]));

    const prices = await channelPrices(tx, products);
    const lines = input.items.map((i, index) => {
      const p = map.get(i.productId);
      if (!p || !p.isActive) throw new MallError("판매하지 않는 상품이 포함되어 있습니다.");
      if (p.isSoldOut) throw new MallError(`품절된 상품입니다: ${p.name}`);
      const qty = Math.floor(Number(i.quantity));
      if (!Number.isFinite(qty) || qty < 1 || qty > 999) throw new MallError("수량을 확인해 주세요.");
      // 옵션 추가금은 클라이언트 값을 믿지 않고 상품에 저장된 옵션에서 찾는다.
      const opts = parseOptions(p.options);
      let extra = 0;
      let optionLabel: string | null = null;
      if (opts.length) {
        const o = opts.find((x) => x.label === i.optionLabel);
        if (!o) throw new MallError(`옵션을 선택해 주세요: ${p.name}`);
        if (o.soldOut) throw new MallError(`품절된 옵션입니다: ${p.name} ${o.label}`);
        extra = Math.max(0, Math.floor(Number(o.extraPrice) || 0));
        optionLabel = o.label;
      }
      const tiers = prices.get(p.id);
      const unit = channelUnitPrice(tiers, discountRate || rates.captainDiscountRate, discountRate > 0, extra);
      if (!tiers || unit === null) throw new MallError(p.name + "의 판매 가격을 확인 중입니다.", 409);
      if (input.group && unit !== (input.group.expectedUnits?.[index] ?? input.group.expectedUnit)) throw new MallError("가격 또는 쿠폰 상태가 바뀌었어요. 상품 가격을 다시 확인해 주세요.", 409);
      return {
        productId: p.id,
        name: p.name,
        optionLabel,
        quantity: qty,
        unitListPrice: tiers.regular + extra,
        unitSupply: n(p.supplyPrice),
        shippingFee: n(p.shippingFee),
      };
    });

    // 재고: 같은 상품 수량 합산 후 조건부 차감(동시 주문에도 음수 재고가 되지 않음)
    const qtyByProduct = new Map<string, number>();
    for (const l of lines) qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) ?? 0) + l.quantity);
    const reservedGroups = new Set<string>();
    for (const [pid, qty] of [...qtyByProduct].sort(([a],[b])=>a.localeCompare(b))) {
      const p = map.get(pid)!;
      // 상품 관리 상품과 연결된 폐쇄몰 상품은 그 상품(옵션) 재고를 같이 쓴다(2026-12-03 폐쇄몰에도 올리기)
      const linkedId = (p as { linkedProductId?: string | null }).linkedProductId;
      if (group && !linkedId) throw new MallError("공동구매 채널 상품만 주문할 수 있어요.", 409);
      if (linkedId) {
        const [source] = await tx.$queryRaw<{saleChannel:string; startsLater:number}[]>`
          SELECT saleChannel, COALESCE(groupStartsAt > UTC_TIMESTAMP(3), 0) AS startsLater
          FROM products WHERE id = ${linkedId} FOR UPDATE`;
        if (group && source?.saleChannel !== "GROUP") throw new MallError("공동구매 채널 상품만 주문할 수 있어요.", 409);
        if (source?.saleChannel === "GROUP") {
          if (source.startsLater) throw new MallError("아직 공동구매가 시작되지 않았습니다.", 409);
          const reserved = await tx.$executeRaw`
            UPDATE products SET groupReserved = groupReserved + ${qty}
            WHERE id = ${linkedId} AND saleChannel = ${"GROUP"} AND isActive = 1 AND isApproved = 1
              AND (groupStartsAt IS NULL OR groupStartsAt <= UTC_TIMESTAMP(3))
              AND groupEndsAt > UTC_TIMESTAMP(3) AND groupReserved + ${qty} <= groupLimit`;
          if (reserved !== 1) throw new MallError("공동구매가 마감되었거나 남은 수량이 부족합니다.", 409);
          reservedGroups.add(pid);
        }
        const problem = await reserveLinkedStockInTx(
          tx,
          { name: p.name, linkedProductId: linkedId },
          lines.filter((l) => l.productId === pid).map((l) => ({ optionLabel: l.optionLabel, quantity: l.quantity })),
        );
        if (problem) throw new MallError(problem);
        continue;
      }
      if (p.stock == null) continue;
      const r = await tx.mallProduct.updateMany({ where: { id: pid, stock: { gte: qty } }, data: { stock: { decrement: qty } } });
      if (r.count !== 1) throw new MallError(`재고가 부족합니다: ${p.name}`);
    }

    const calc = computeOrder({
      lines,
      discountRate,
      pointBalance: n(member.pointBalance),
      pointRequested: Number(input.pointRequested ?? 0),
      rates,
    });

    if (input.group && calc.finalAmount !== input.group.expectedTotal) throw new MallError("배송비 또는 금액이 변경됐습니다. 다시 확인해 주세요.", 409);
    const created = await tx.mallOrder.create({
      data: {
        ...(entry === "SELLER" && !revoked && member.captainSellerId ? await orderAgencySnapshot(tx, member.captainSellerId, "MALL") : { agencyRateSnap: 0 }),
        // K 라이브 박스(본사): 카드 결제 수수료·본사 수수료·소속 파트너 수수료율을 주문 당시 값으로 남긴다(2026-11-30)
        ...(PARTNER_SPLIT_ENABLED ? await brandSplitSnapshot(tx, { sellerId: member.captainSellerId, sellerEntry: entry === "SELLER" && !revoked }) : {}),
        groupSellerId: group?.sellerId,
        orderNumber: groupNumber ?? orderNumber(),
        userId: input.userId,
        status: "PENDING",
        listAmount: calc.listAmount,
        discountRate: calc.discountRate,
        discountAmount: calc.discountAmount,
        itemAmount: calc.itemAmount,
        pointUsed: calc.pointUsed,
        shippingFee: calc.shippingFee,
        finalAmount: calc.finalAmount,
        rewardRate,
        // 회원가가 해제된 회원·크루(철회) 주문은 적립 대상이 아니다
        entryType: revoked || (member.entryType === "CREW" && !crewOn) ? "NONE" : member.entryType,
        captainSellerId: member.captainSellerId,
        inviterUserId: member.inviterUserId,
        payMethod: input.payMethod ?? null,
        receiverName: input.address?.receiverName ?? null,
        receiverPhone: input.address?.receiverPhone ?? null,
        zipCode: input.address?.zipCode ?? null,
        address1: input.address?.address1 ?? null,
        address2: input.address?.address2 ?? null,
        memo: input.address?.memo ?? null,
        items: {
          create: calc.lines.map((l) => ({
            productId: l.productId,
            productName: l.name,
            reservedGroupStock: reservedGroups.has(l.productId),
            optionLabel: l.optionLabel ?? null,
            quantity: l.quantity,
            unitListPrice: l.unitListPrice,
            unitPrice: l.unitPrice,
            unitSupply: l.unitSupply,
            lineAmount: l.lineAmount,
          })),
        },
      },
    });
    if (created.partnerUserIdSnap && created.captainSellerId) {
      const link = await partnerAgencySnapshotForSeller(tx, created.captainSellerId);
      if (link) {
        const base = mallCardAmounts(created).base;
        const fee = Math.min(partnerAgencyFee(base, n(created.partnerRateSnap)), partnerAgencyFee(base, link.rate));
        await tx.kliveboxPartnerAgencyOrder.create({
          data: { channel: "MALL", orderId: created.id, agencyId: link.agencyId, middleAdminId: link.middleAdminId, rate: link.rate, fixedFee: fee },
        });
      }
    }
    if (calc.pointUsed > 0)
      await changePoints(tx, input.userId, -calc.pointUsed, "USE", { orderId: created.id, memo: created.orderNumber });
    // 주문 시점의 귀속·수익률 기록(2026-11-22) — 이후 소속·비율이 바뀌어도 이 주문은 기록대로 계산·차감한다
    await recordAttribution(tx, created, { entry, revoked, rewardRate, rates });
    if (group && input.group?.clearCart) {
      for (const line of lines) {
        await tx.groupCartItem.deleteMany({ where:{
          sellerId:group.sellerId, userId:input.userId, productId:line.productId,
          optionLabel:line.optionLabel || "", quantity:line.quantity
        } });
      }
    }
    return created;
  }).catch((e) => {
    throw isDbBusy(e) ? new MallError(ORDER_BUSY_MESSAGE, 503) : e;
  });
  if (n(order.finalAmount) === 0) return markOrderPaid(db, order.id, { payMethod: "POINT" });
  return order;
}

/** 결제 완료: 수익을 '적립 예정'으로 만든다. 여러 번 불려도 한 번만 처리된다. */
export async function markOrderPaid(
  db: Db,
  orderId: string,
  pay: { payMethod?: string; pgProvider?: string; pgTid?: string } = {},
) {
  let changed = false;
  const result = await transactionWithRetry(db, async (tx) => {
    changed = false;
    const r = await tx.mallOrder.updateMany({
      where: { id: orderId, status: "PENDING", OR: [{ pgTid: null }, ...(pay.pgTid ? [{ pgTid: pay.pgTid }] : [])] },
      data: { status: "PAID", paidAt: new Date(), payMethod: pay.payMethod, pgProvider: pay.pgProvider, pgTid: pay.pgTid },
    });
    const order = await tx.mallOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new MallError("주문을 찾을 수 없습니다.", 404);
    if (!r.count && order.status === "PENDING") throw new MallError("다른 결제의 승인 결과를 확인 중이에요.", 409);
    if (r.count !== 1) return order; // 이미 처리됨
    changed = true;
    const rates = await loadMallRates(tx);
    const attr = (await accountTablesReady())
      ? await (tx as any).mallOrderAttribution.findUnique({ where: { orderId } }).catch(() => null)
      : null;
    // 테스트 계정 주문은 수익을 만들지 않는다(수익·정산 제외, 주문 목록에는 남는다)
    if (attr?.isTest) return order;
    let captainUserId: string | null = null;
    if (order.captainSellerId) {
      const s = await tx.sellerProfile.findUnique({ where: { id: order.captainSellerId }, select: { userId: true } });
      captainUserId = s?.userId ?? null;
    }
    const rewards = computeRewards({
      buyerUserId: order.userId,
      entryType: order.entryType as MallEntry,
      captainSellerId: order.captainSellerId,
      captainUserId,
      inviterUserId: order.inviterUserId,
      // 카드 결제 수수료를 뺀 금액에서 나눈다(옛 주문은 카드율이 비어 있어 판매금액 그대로)
      itemAmount: mallCardAmounts(order).base,
      rates,
      rate: order.rewardRate == null ? null : n(order.rewardRate),
    });
    for (const rw of rewards) {
      await tx.mallReward.create({ data: { orderId, ...rw, status: "PENDING" } });
    }
    // 상위 수익(총판·파트너) — 셀러 적립·포인트를 뺀 플랫폼 마진 안에서
    if (attr) await createChainRewards(tx, order, attr, rewards.reduce((a, r) => a + n(r.amount), 0));
    // 소속 파트너 K 브랜드몰 수수료(본사 부담, 2026-11-30) — 주문 당시 파트너·율로. 확정·취소는 다른 파트너 수익과 같이 처리된다
    const pUser = (order as any).partnerUserIdSnap as string | null;
    const pRate = n((order as any).partnerRateSnap);
    if (pUser && pRate > 0 && (await accountTablesReady())) {
      const base = mallCardAmounts(order).base;
      // 과거 결제 대기 주문에 기록이 없으면 당시 파트너에게 전액 귀속한다.
      const snapshot = await tx.kliveboxPartnerAgencyOrder.findUnique({
        where: { channel_orderId: { channel: "MALL", orderId } }, select: { fixedFee: true },
      }).catch((error) => { if (error.code === "P2021") return null; throw error; });
      const amount = Math.max(0, partnerAgencyFee(base, pRate) - n(snapshot?.fixedFee));
      if (amount > 0)
        await (tx as any).mallPartnerReward.upsert({
          where: { orderId_partnerUserId_side: { orderId, partnerUserId: pUser, side: "SELLER" } },
          update: {},
          create: { orderId, partnerUserId: pUser, side: "SELLER", level: 1, sourceUserId: captainUserId, influencerSellerId: order.captainSellerId, baseAmount: base, rate: pRate, amount, status: "PENDING" },
        });
    }
    return order;
  });
  // 새 주문 알림(관리자·구매자, 2026-11-25) — 처음 결제 완료로 바뀐 때 한 번만
  if (changed) void import("./orderNotify").then((m) => m.queueMallOrderNotice(orderId, "PAID")).catch(() => {});
  return result;
}

const NEXT_STATUS: Record<string, string[]> = {
  PAID: ["PREPARING"],
  PREPARING: ["SHIPPING"],
  SHIPPING: ["DELIVERED"],
  DELIVERED: ["CONFIRMED"],
};

/** 관리자 배송 진행(본사 전달 → 배송 → 배송완료). 구매 확정은 confirmOrder 로. */
export async function advanceOrder(
  db: Db,
  orderId: string,
  to: "PREPARING" | "SHIPPING" | "DELIVERED",
  extra: { externalOrderNo?: string; courier?: string; trackingNo?: string } = {},
) {
  const order = await db.mallOrder.findUnique({ where: { id: orderId } });
  if (!order) throw new MallError("주문을 찾을 수 없습니다.", 404);
  if (!NEXT_STATUS[order.status]?.includes(to)) throw new MallError(`'${order.status}' 상태에서 '${to}'(으)로 바꿀 수 없습니다.`);
  const now = new Date();
  const r = await db.mallOrder.updateMany({
    where: { id: orderId, status: order.status },
    data: {
      status: to,
      ...(to === "PREPARING" ? { forwardedAt: now, externalOrderNo: extra.externalOrderNo ?? order.externalOrderNo } : {}),
      ...(to === "SHIPPING" ? { courier: extra.courier ?? order.courier, trackingNo: extra.trackingNo ?? order.trackingNo } : {}),
      ...(to === "DELIVERED" ? { deliveredAt: now } : {}),
    },
  });
  if (r.count !== 1) throw new MallError("주문 상태가 방금 바뀌었습니다. 새로고침 후 다시 시도해 주세요.", 409);
  // 배송 시작·배송 완료 구매자 알림 (2026-11-25)
  if (to === "SHIPPING" || to === "DELIVERED") void import("./orderNotify").then((m) => m.queueMallOrderNotice(orderId, to)).catch(() => {});
  return db.mallOrder.findUnique({ where: { id: orderId } });
}

/** 구매 확정: 수익 확정. 크루 포인트는 이때 초대한 크루에게 적립된다. */
export async function confirmOrder(db: Db, orderId: string, byUserId?: string) {
  return transactionWithRetry(db, async (tx) => {
    const order = await tx.mallOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new MallError("주문을 찾을 수 없습니다.", 404);
    if (byUserId && order.userId !== byUserId) throw new MallError("본인 주문만 확정할 수 있습니다.", 403);
    const allowed = byUserId ? ["DELIVERED", "SHIPPING"] : ["PAID", "PREPARING", "SHIPPING", "DELIVERED"];
    if (!allowed.includes(order.status)) {
      if (order.status === "CONFIRMED") return order;
      throw new MallError("구매 확정할 수 없는 주문 상태입니다.");
    }
    const r = await tx.mallOrder.updateMany({ where: { id: orderId, status: order.status }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
    if (r.count !== 1) throw new MallError("주문 상태가 방금 바뀌었습니다.", 409);
    const rewards = await tx.mallReward.findMany({ where: { orderId, status: "PENDING" } });
    for (const rw of rewards) {
      await tx.mallReward.update({ where: { id: rw.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
      if (rw.type === "CREW_POINT")
        await changePoints(tx, rw.beneficiaryUserId, n(rw.amount), "EARN", { orderId, rewardId: rw.id, memo: order.orderNumber });
    }
    if (await accountTablesReady())
      await (tx as any).mallPartnerReward.updateMany({ where: { orderId, status: "PENDING" }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
    return tx.mallOrder.findUnique({ where: { id: orderId } });
  });
}

/**
 * 취소(배송 전) / 반품(배송 후·확정 후). 사용 포인트 환급, 재고 복구, 수익 회수.
 * 이미 적립된 크루 포인트는 회수(잔액이 모자라면 마이너스로 남겨 다음 적립에서 상계).
 * 이미 정산된 캡틴 수익은 CANCELLED 로 바꾸고 다음 정산에서 차감된다(clawback).
 * 카드 취소는 주문 상태와 후속 변경을 잠근 트랜잭션에서 마지막으로 처리한다.
 */
export async function cancelOrder(db: Db, orderId: string, opts: { reason?: string; byUserId?: string; pendingOnly?: boolean; failedApprovalTid?: string; refundPayment?: (order: MallOrder) => Promise<void> } = {}) {
  let notice: "CANCELLED" | "RETURNED" | null = null;
  const cancel = async (tx: Prisma.TransactionClient) => {
    notice = null;
    await tx.$queryRaw`SELECT id FROM mall_orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.mallOrder.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new MallError("주문을 찾을 수 없습니다.", 404);
    if (opts.byUserId && order.userId !== opts.byUserId) throw new MallError("본인 주문만 취소할 수 있습니다.", 403);
    if (opts.pendingOnly && order.status !== "PENDING") throw new MallError("결제 대기 상태가 아닙니다.", 409);
    if (order.status === "PENDING" && order.pgTid && order.pgTid !== opts.failedApprovalTid)
      throw new MallError("결제 승인 결과를 확인 중이에요. 잠시 후 주문 내역을 확인해 주세요.", 409);
    if (order.status === "CANCELLED" || order.status === "RETURNED") return order;
    const beforeShip = ["PENDING", "PAID", "PREPARING"].includes(order.status);
    if (opts.byUserId && !["PENDING", "PAID"].includes(order.status))
      throw new MallError("상품 준비가 시작된 주문은 고객센터로 취소·반품을 요청해 주세요.");
    if (order.captainSellerId)
      await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${order.captainSellerId} FOR UPDATE`;
    const to = beforeShip ? "CANCELLED" : "RETURNED";
    const r = await tx.mallOrder.updateMany({
      where: { id: orderId, status: order.status },
      data: { status: to, cancelledAt: new Date(), memo: opts.reason ? `${order.memo ?? ""}\n[취소사유] ${opts.reason}`.trim() : order.memo },
    });
    if (r.count !== 1) throw new MallError("주문 상태가 방금 바뀌었습니다.", 409);
    // 결제까지 된 주문만 구매자에게 알린다(결제 대기 자동 취소·결제 실패는 알리지 않음)
    if (order.status !== "PENDING") notice = to;

    // 재고 복구
    const productIds = [...new Set(order.items.map((i) => i.productId))];
    const products = await tx.mallProduct.findMany({ where: { id: { in: productIds } }, select: { id: true, stock: true, linkedProductId: true } as any }) as unknown as { id: string; stock: number | null; linkedProductId: string | null }[];
    for (const p of products) {
      // 연결된 폐쇄몰 상품은 상품 관리 상품(옵션) 재고로 되돌린다(2026-12-03)
      if (p.linkedProductId) {
        const released = order.items.filter(i => i.productId === p.id && i.reservedGroupStock).reduce((sum, i) => sum + i.quantity, 0);
        if (released) await tx.product.update({ where: { id: p.linkedProductId }, data: { groupReserved: { decrement: released } } });
        await releaseLinkedStockInTx(
          tx,
          p.linkedProductId,
          order.items.filter((i: { productId: string }) => i.productId === p.id).map((i: { optionLabel: string | null; quantity: number }) => ({ optionLabel: i.optionLabel, quantity: i.quantity })),
        );
        continue;
      }
      if (p.stock == null) continue;
      const qty = order.items.filter((i) => i.productId === p.id).reduce((s, i) => s + i.quantity, 0);
      await tx.mallProduct.update({ where: { id: p.id }, data: { stock: { increment: qty } } });
    }
    // 사용 포인트 환급
    if (n(order.pointUsed) > 0)
      await changePoints(tx, order.userId, n(order.pointUsed), "REFUND", { orderId, memo: order.orderNumber });
    // 수익 회수
    const rewards = await tx.mallReward.findMany({ where: { orderId, status: { in: ["PENDING", "CONFIRMED"] } } });
    for (const rw of rewards) {
      await tx.mallReward.update({ where: { id: rw.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      if (rw.type === "CREW_POINT" && rw.status === "CONFIRMED")
        await changePoints(tx, rw.beneficiaryUserId, -n(rw.amount), "REVOKE", { orderId, rewardId: rw.id, memo: order.orderNumber, allowNegative: true });
    }
    // 파트너 수익도 회수(이미 정산됐으면 다음 정산에서 차감)
    if (await accountTablesReady())
      await (tx as any).mallPartnerReward.updateMany({ where: { orderId, status: { in: ["PENDING", "CONFIRMED"] } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    const updated = await tx.mallOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (opts.refundPayment && order.status !== "PENDING") await opts.refundPayment(order);
    return updated;
  };
  // 카드 취소가 들어 있으면 다시 실행하지 않는다(카드사에 취소가 두 번 갈 수 있다).
  const result = opts.refundPayment
    ? await db.$transaction(cancel, { timeout: 45_000 })
    : await transactionWithRetry(db, cancel);
  if (notice) { const ev = notice; void import("./orderNotify").then((m) => m.queueMallOrderNotice(orderId, ev)).catch(() => {}); }
  return result;
}

// ── 자동 처리(크론, 2026-11-24) ──────────────────
/** 결제 대기 자동 취소 시간(분) — 결제창을 닫고 떠난 주문의 재고·포인트를 되돌린다 */
export const MALL_PENDING_CANCEL_MINUTES = 30;
/** 배송 완료 후 자동 구매 확정까지(일) */
export const MALL_AUTO_CONFIRM_DAYS = 7;

/** 승인 요청 전 30분 넘게 대기한 주문의 재고·포인트를 복구한다. 승인 결과를 확인 중인 주문은 유지한다. */
export async function cancelStalePendingMallOrders(db: Db, minutes = MALL_PENDING_CANCEL_MINUTES) {
  const cutoff = new Date(Date.now() - minutes * 60_000);
  const rows = await db.mallOrder.findMany({ where: { status: "PENDING", pgTid: null, createdAt: { lt: cutoff } }, select: { id: true }, take: 200 });
  let cancelled = 0;
  for (const r of rows) {
    try {
      const o = await cancelOrder(db, r.id, { pendingOnly: true, reason: `결제 시간 초과(${minutes}분) 자동 취소` });
      if (o?.status === "CANCELLED") cancelled++;
    } catch (e) {
      if (e instanceof MallError && e.status === 409) continue;
      console.warn("[mall] 결제 대기 자동 취소 실패", r.id, (e as Error).message);
    }
  }
  return cancelled;
}

/** 배송 완료 후 7일이 지난 주문을 구매 확정(셀러 적립·상위 수익 확정) */
export async function autoConfirmMallOrders(db: Db, days = MALL_AUTO_CONFIRM_DAYS) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const rows = await db.mallOrder.findMany({ where: { status: "DELIVERED", deliveredAt: { lt: cutoff } }, select: { id: true }, take: 500 });
  let confirmed = 0;
  for (const r of rows) {
    try {
      const o = await confirmOrder(db, r.id);
      if (o?.status === "CONFIRMED") confirmed++;
    } catch (e) {
      console.warn("[mall] 자동 구매 확정 실패", r.id, (e as Error).message);
    }
  }
  return confirmed;
}

/**
 * 포인트 유효기간 소멸(설정 '포인트 유효기간'이 0 이면 안 함).
 * 먼저 쌓인 포인트부터 쓴 것으로 본다: 소멸할 양 = (기간이 지난 적립 합계) − (지금까지 쓰거나 회수·소멸된 합계).
 */
export async function expireMallPoints(db: Db) {
  const rates = await loadMallRates(db);
  const days = Math.floor(rates.pointExpiryDays || 0);
  if (days <= 0) return 0;
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const members = await db.mallMember.findMany({ where: { pointBalance: { gt: 0 } }, select: { userId: true }, take: 2000 });
  let expired = 0;
  for (const m of members) {
    try {
      await db.$transaction(async (tx) => {
        const rows = await tx.mallPointLedger.findMany({ where: { userId: m.userId }, select: { delta: true, createdAt: true } });
        let oldCredit = 0;
        let debit = 0;
        for (const r of rows) {
          const d = n(r.delta);
          if (d > 0 && r.createdAt < cutoff) oldCredit += d;
          else if (d < 0) debit += -d;
        }
        const cur = await tx.mallMember.findUnique({ where: { userId: m.userId }, select: { pointBalance: true } });
        const amount = Math.floor(Math.min(n(cur?.pointBalance), Math.max(0, oldCredit - debit)));
        if (amount > 0) {
          await changePoints(tx, m.userId, -amount, "EXPIRE", { memo: `유효기간(${days}일) 만료` });
          expired += amount;
        }
      });
    } catch (e) {
      console.warn("[mall] 포인트 소멸 실패", m.userId, (e as Error).message);
    }
  }
  return expired;
}

// ── 캡틴 정산 ─────────────────────────────────
export async function captainSettlementSummary(db: Db | Tx, sellerId?: string) {
  const where = sellerId ? { sellerId } : {};
  const [payable, clawback, pending, settled, clawed] = await Promise.all([
    db.mallReward.groupBy({ by: ["sellerId"], where: { ...where, type: "CAPTAIN_COMMISSION", status: "CONFIRMED", settledAt: null }, _sum: { amount: true, recoveredAmount: true }, _count: true }),
    db.mallReward.groupBy({ by: ["sellerId"], where: { ...where, type: "CAPTAIN_COMMISSION", status: "CANCELLED", settledAt: { not: null }, clawbackAt: null }, _sum: { amount: true, recoveredAmount: true }, _count: true }),
    db.mallReward.groupBy({ by: ["sellerId"], where: { ...where, type: "CAPTAIN_COMMISSION", status: "PENDING" }, _sum: { amount: true, recoveredAmount: true }, _count: true }),
    db.mallReward.groupBy({ by: ["sellerId"], where: { ...where, type: "CAPTAIN_COMMISSION", settledAt: { not: null } }, _sum: { amount: true, recoveredAmount: true }, _count: true }),
    db.mallReward.groupBy({ by: ["sellerId"], where: { ...where, type: "CAPTAIN_COMMISSION", clawbackAt: { not: null } }, _sum: { amount: true, recoveredAmount: true }, _count: true }),
  ]);
  const ids = new Set<string>();
  for (const g of [...payable, ...clawback, ...pending, ...settled, ...clawed]) if (g.sellerId) ids.add(g.sellerId);
  const pick = (arr: typeof payable, id: string) => n(arr.find((g) => g.sellerId === id)?._sum.amount);
  const partial = (id: string) => n(clawback.find((g: { sellerId: string | null }) => g.sellerId === id)?._sum.recoveredAmount);
  return [...ids].map((id) => ({
    sellerId: id,
    pending: pick(pending, id),
    payable: pick(payable, id),
    clawback: pick(clawback, id) - partial(id),
    net: pick(payable, id) - pick(clawback, id) + partial(id),
    // 누적 정산 = 지급 처리한 수익 - 이후 정산에서 차감 처리한 금액(순지급액)
    settledTotal: pick(settled, id) - pick(clawed, id) - partial(id),
  }));
}

/** 정산 처리: 확정 수익을 정산 완료로, 정산 후 취소분을 차감 완료로 표시. 실제 송금은 기존 정산 절차로. */
async function applyRewardSettlement(model: any, owner: object, summary: { payable: number; clawback: number; net: number } | undefined) {
  const now = new Date();
  const credits = await model.findMany({ where: { ...owner, status: "CONFIRMED", settledAt: null }, select: { id: true, amount: true } });
  const payable = credits.reduce((sum: number, r: { amount: unknown }) => sum + n(r.amount), 0);
  if (!payable) throw new MallError("새로 확정된 수익이 없습니다. 미회수 환불액은 다음 정산으로 이월됩니다.");
  const paid = await model.updateMany({ where: { id: { in: credits.map((r: { id: string }) => r.id) }, status: "CONFIRMED", settledAt: null }, data: { settledAt: now } });
  if (paid.count !== credits.length) throw new MallError("수익 내역이 바뀌었습니다. 다시 확인해 주세요.", 409);
  let available = payable;
  const debts = await model.findMany({ where: { ...owner, status: "CANCELLED", settledAt: { not: null }, clawbackAt: null },
    orderBy: [{ settledAt: "asc" }, { id: "asc" }], select: { id: true, amount: true, recoveredAmount: true } });
  const clawback = debts.reduce((sum: number, r: { amount: unknown; recoveredAmount: unknown }) => sum + n(r.amount) - n(r.recoveredAmount), 0);
  for (const debt of debts) {
    if (!available) break;
    const outstanding = n(debt.amount) - n(debt.recoveredAmount);
    const offset = Math.min(available, outstanding);
    await model.update({ where: { id: debt.id }, data: { recoveredAmount: { increment: offset }, ...(offset === outstanding ? { clawbackAt: now } : {}) } });
    available -= offset;
  }
  return { ...summary, payable, clawback, net: available, recovered: payable - available, remaining: Math.max(0, clawback - payable) };
}

export async function settleCaptain(db: Db, sellerId: string) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
    const [summary] = await captainSettlementSummary(tx, sellerId);
    return applyRewardSettlement(tx.mallReward, { sellerId, type: "CAPTAIN_COMMISSION" }, summary);
  });
}

// ── 파트너 수익 정산(소속 인플루언서 고객 구매액 × 파트너 수익률, 2026-11-22) ──
export async function partnerMallSettlementSummary(db: Db | Tx, partnerUserId?: string) {
  if (!(await accountTablesReady())) return [];
  const d = db as any;
  const where = partnerUserId ? { partnerUserId } : {};
  const g = (w: object) => d.mallPartnerReward.groupBy({ by: ["partnerUserId"], where: { ...where, ...w }, _sum: { amount: true, recoveredAmount: true }, _count: true });
  const [payable, clawback, pending, settled, clawed] = await Promise.all([
    g({ status: "CONFIRMED", settledAt: null }),
    g({ status: "CANCELLED", settledAt: { not: null }, clawbackAt: null }),
    g({ status: "PENDING" }),
    g({ settledAt: { not: null } }),
    g({ clawbackAt: { not: null } }),
  ]);
  const ids = new Set<string>();
  for (const x of [...payable, ...clawback, ...pending, ...settled, ...clawed]) ids.add(x.partnerUserId);
  const pick = (arr: any[], id: string) => n(arr.find((x) => x.partnerUserId === id)?._sum.amount);
  const partial = (id: string) => n(clawback.find((g: { partnerUserId: string | null }) => g.partnerUserId === id)?._sum.recoveredAmount);
  return [...ids].map((id) => ({
    partnerUserId: id,
    pending: pick(pending, id),
    payable: pick(payable, id),
    clawback: pick(clawback, id) - partial(id),
    net: pick(payable, id) - pick(clawback, id) + partial(id),
    settledTotal: pick(settled, id) - pick(clawed, id) - partial(id),
  }));
}

/** 파트너 수익 정산 처리(확정분 정산 완료, 정산 후 취소분 차감 완료). 실제 송금은 기존 정산 절차로. */
export async function settlePartnerMall(db: Db, partnerUserId: string) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${partnerUserId} FOR UPDATE`;
    const [summary] = await partnerMallSettlementSummary(tx, partnerUserId);
    return applyRewardSettlement(tx.mallPartnerReward, { partnerUserId }, summary);
  });
}
