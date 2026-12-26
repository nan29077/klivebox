// 파트너 소속 에이전시 (2026-12-04, 2026-12-08 여러 파트너 소속으로 확장, K 라이브 박스)
//  - 에이전시 1곳이 여러 파트너에 소속될 수 있다(klivebox_agency_partners: 에이전시 × 파트너 연결 1줄).
//    · 파트너가 직접 등록한 에이전시: 바로 승인 완료(isHome — 에이전시 기본 코드로 가입한 셀러도 그 파트너 소속)
//    · 에이전시 가입 때 파트너 코드를 넣으면: 그 파트너가 가입과 연결을 함께 승인
//    · 에이전시 › 파트너 지정에서 파트너 코드를 넣으면: 그 파트너가 연결을 승인
//  - 연결마다 셀러 가입 코드(code)가 따로 있다 → 그 코드로 가입한 셀러는 에이전시 + 그 파트너 소속.
//    에이전시 기본 코드(mall_agencies.code)는 독립 활동용(isHome 연결이 있으면 그 파트너 소속).
//  - 수수료: 판매가(구매자가 결제한 상품 금액 — 할인 반영, 배송비 제외, 부분취소분 제외) × 연결의 % 를 그 파트너 몫에서 떼어 에이전시에 지급.
//    파트너 몫보다 크면 파트너 몫까지만. 승인된 연결이 있는 파트너 소속 셀러의 판매에는 본사 에이전시 수수료(기본 2%)를 주지 않는다(이중 지급 방지).
//    그 밖의 소속 셀러(파트너 없음·연결 없는 파트너) 판매는 예전처럼 본사 에이전시 수수료(독립 활동).
//  - 주문 당시 에이전시·파트너·%를 klivebox_partner_agency_orders 에 남긴다 → 나중에 %·소속을 바꿔도 지난 주문은 그대로.
//  - 새 표가 없으면(SQL 실행 전) 기능을 끄고(목록 빈 값·등록 막음) 다른 화면은 그대로 둔다. K 라이브 박스 코드는 이 파일을 쓰지 않는다.
// 서버 전용.
import { createTableCheck } from "@/lib/tableReady";
import { isTxConflict } from "@/lib/txRetry";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { AgencyError, newAgencyCode, normalizeAgencyCode, toAgency, type Agency } from "@/lib/agency";
import { randomAvatar } from "@/lib/defaults";
import { isReadonlyPreview } from "@/lib/hq/readonly";

type Db = any;
const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^01[016789][0-9]{7,8}$/;
export const PARTNER_AGENCY_MAX_RATE = 30;
export type LinkStatus = "PENDING" | "APPROVED" | "REJECTED" | "PAUSED";

// ── 준비 여부 ─────────────────────────────
const agencyLinkTables = createTableCheck(async () => {
  const db = prisma as Db;
  if (!db.kliveboxAgencyPartner || !db.kliveboxPartnerAgencyOrder || !db.kliveboxAgencyAccount) return false;
  await Promise.all([
    db.kliveboxAgencyPartner.findFirst({ select: { id: true } }),
    db.kliveboxPartnerAgencyOrder.findFirst({ select: { id: true } }),
  ]);
  return true;
});
/** 에이전시-파트너 연결 표가 있는지(트랜잭션 밖 연결로 확인) */
export async function partnerAgencyReady(_db: Db = prisma): Promise<boolean> {
  return agencyLinkTables();
}
export function resetPartnerAgencyReadyCache() {
  agencyLinkTables.reset();
}

export function parsePartnerAgencyRate(v: unknown): number | null {
  if (v === "" || v === null || v === undefined) return null;
  const x = Math.round(Number(v) * 100) / 100;
  if (!Number.isFinite(x) || x < 0 || x > PARTNER_AGENCY_MAX_RATE) return null;
  return x;
}

export type PartnerAgencyLink = {
  id: string;
  agencyId: string;
  middleAdminId: string;
  rate: number;
  status: LinkStatus;
  code: string | null;
  origin: string;
  isHome: boolean;
};
const toLink = (r: any): PartnerAgencyLink => ({
  id: r.id,
  agencyId: r.agencyId,
  middleAdminId: r.middleAdminId,
  rate: n(r.rate),
  status: (["PENDING", "APPROVED", "REJECTED", "PAUSED"].includes(r.status) ? r.status : "PENDING") as LinkStatus,
  code: r.code ?? null,
  origin: r.origin ?? "AGENCY",
  isHome: !!r.isHome,
});

/** 이 에이전시의 파트너 연결(기본: 승인 완료만) */
export async function agencyLinks(agencyId: string | null | undefined, db: Db = prisma, statuses: LinkStatus[] = ["APPROVED"]): Promise<PartnerAgencyLink[]> {
  if (!agencyId || !db.kliveboxAgencyPartner) return [];
  const rows = await db.kliveboxAgencyPartner.findMany({ where: { agencyId, status: { in: statuses } }, orderBy: { createdAt: "asc" } });
  return rows.map(toLink);
}

/** 에이전시 × 파트너 승인 연결(없으면 null) */
export async function getAgencyPartnerLink(agencyId: string | null | undefined, middleAdminId: string | null | undefined, db: Db = prisma): Promise<PartnerAgencyLink | null> {
  if (!agencyId || !middleAdminId || !(await partnerAgencyReady())) return null;
  try {
    const r = await db.kliveboxAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId, middleAdminId } } });
    return r && r.status === "APPROVED" ? toLink(r) : null;
  } catch {
    return null;
  }
}

/** 기본 코드로 가입한 셀러가 붙는 파트너 연결(파트너가 직접 등록한 에이전시만) */
export async function homeLinkOf(agencyId: string | null | undefined, db: Db = prisma): Promise<PartnerAgencyLink | null> {
  return (await agencyLinks(agencyId, db)).find((l) => l.isHome) ?? null;
}

/** 여러 에이전시 → 승인된 파트너 연결 목록 */
export async function partnerAgencyMap(agencyIds: string[], db: Db = prisma): Promise<Map<string, PartnerAgencyLink[]>> {
  const out = new Map<string, PartnerAgencyLink[]>();
  if (!agencyIds.length || !(await partnerAgencyReady())) return out;
  try {
    const rows = await db.kliveboxAgencyPartner.findMany({ where: { agencyId: { in: agencyIds }, status: "APPROVED" }, orderBy: { createdAt: "asc" } });
    for (const r of rows) out.set(r.agencyId, [...(out.get(r.agencyId) ?? []), toLink(r)]);
  } catch {
    /* 표 없음 */
  }
  return out;
}

/** 연결 코드 → 연결 (승인된 것만) */
async function linkByCode(db: Db, code: string): Promise<PartnerAgencyLink | null> {
  if (!(await partnerAgencyReady())) return null;
  const r = await db.kliveboxAgencyPartner.findUnique({ where: { code } }).catch(() => null);
  return r && r.status === "APPROVED" ? toLink(r) : null;
}

/**
 * 셀러 가입·신청 때 넣은 에이전시 코드 → 에이전시 + 붙일 파트너.
 *  - 파트너 연결 코드: 그 에이전시 + 그 파트너
 *  - 에이전시 기본 코드: 그 에이전시 + (파트너가 직접 등록한 에이전시면 그 파트너, 아니면 파트너 없음 = 독립 활동)
 */
export async function resolveAgencyJoinCode(db: Db, code: unknown): Promise<{ agency: Agency; middleAdminId: string | null; viaLink: boolean } | null> {
  const c = normalizeAgencyCode(code);
  if (!c) return null;
  const link = await linkByCode(db, c);
  if (link) {
    const ag = await db.mallAgency.findUnique({ where: { id: link.agencyId } }).catch(() => null);
    if (!ag || !ag.isActive) return null;
    return { agency: toAgency(ag), middleAdminId: link.middleAdminId, viaLink: true };
  }
  const ag = await db.mallAgency.findUnique({ where: { code: c } }).catch(() => null);
  if (!ag || !ag.isActive) return null;
  const home = await homeLinkOf(ag.id, db);
  return { agency: toAgency(ag), middleAdminId: home?.middleAdminId ?? null, viaLink: false };
}

/** 에이전시 코드·연결 코드 모두와 겹치지 않는 새 코드 */
export async function newLinkCode(db: Db = prisma): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const c = await newAgencyCode(db);
    if (!(await db.kliveboxAgencyPartner.findUnique({ where: { code: c }, select: { id: true } }).catch(() => null))) return c;
  }
  throw new AgencyError("코드를 만들지 못했어요. 다시 시도해 주세요.", 500);
}

// ── 판매 시점 기록 ─────────────────────────────
/**
 * 셀러의 지금 소속으로 파트너 소속 에이전시 기록값을 만든다(없으면 null).
 *  - 셀러 꼬리표의 에이전시와 셀러의 소속 파트너 사이에 '승인된 연결'이 있을 때만
 *  - 테스트 계정·쉬는 중인 에이전시·0% 는 기록하지 않는다
 */
export async function partnerAgencySnapshotForSeller(db: Db, sellerId: string | null | undefined): Promise<PartnerAgencyLink | null> {
  if (!sellerId || !(await partnerAgencyReady())) return null;
  const seller = await db.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true, middleAdminId: true } });
  if (!seller?.middleAdminId) return null;
  const tag = await db.mallSellerTag.findUnique({ where: { userId: seller.userId }, select: { agencyId: true } });
  if (!tag?.agencyId) return null;
  const r = await db.kliveboxAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId: tag.agencyId, middleAdminId: seller.middleAdminId } } });
  const link = r && r.status === "APPROVED" ? toLink(r) : null;
  if (!link || link.rate <= 0) return null;
  const ag = await db.mallAgency.findUnique({ where: { id: link.agencyId }, select: { isActive: true } });
  if (!ag?.isActive) return null;
  if (await db.testAccount.findUnique({ where: { userId: seller.userId }, select: { userId: true } })) return null;
  return link;
}

/**
 * 주문 트랜잭션 안에서 파트너 소속 에이전시 기록을 남긴다(K 라이브 박스 라이브·상품 주문).
 * 표가 없거나 소속이 아니면 아무것도 하지 않는다. 기록 실패는 주문을 막지 않는다.
 */
export async function recordPartnerAgencyOrder(db: Db, channel: "KLIVEBOX" | "MALL", orderId: string, sellerId: string | null | undefined, fixedFee?: number | null) {
  try {
    const link = await partnerAgencySnapshotForSeller(db, sellerId);
    if (!link) return null;
    await db.kliveboxPartnerAgencyOrder.upsert({
      where: { channel_orderId: { channel, orderId } },
      create: { channel, orderId, agencyId: link.agencyId, middleAdminId: link.middleAdminId, rate: link.rate, ...(fixedFee != null ? { fixedFee } : {}) },
      update: {},
    });
    return link;
  } catch (e) {
    // 충돌로 되돌려진 트랜잭션이면 삼키지 않는다 — 앞서 잡은 재고까지 취소된 상태라 주문 전체를 다시 실행해야 한다.
    if (isTxConflict(e)) throw e;
    console.error("[partnerAgency] 주문 기록 실패(주문은 그대로 진행):", (e as Error)?.message);
    return null;
  }
}

/** K 라이브 박스 주문 1건의 에이전시 수수료 기준 금액 = 결제한 상품 금액(배송비·부분취소 제외) */
export function mainOrderAgencyBase(o: { finalAmount?: unknown; shippingFee?: unknown; partialCancelAmount?: unknown }): number {
  const cancelled = Math.max(0, n(o.partialCancelAmount));
  if (cancelled > 0 && cancelled >= n(o.finalAmount)) return 0;
  return Math.max(0, n(o.finalAmount) - n(o.shippingFee) - cancelled);
}
export function partnerAgencyFee(base: number, rate: number): number {
  return Math.max(0, Math.round((base * rate) / 100));
}

/** 이 파트너의 주문들에 남은 에이전시 기록 (orderId → {agencyId, rate}) */
export async function partnerAgencyOrdersFor(middleAdminId: string, channel: "KLIVEBOX" | "MALL", orderIds: string[], db: Db = prisma) {
  const out = new Map<string, { agencyId: string; rate: number; fixedFee: number | null }>();
  if (!orderIds.length || !db.kliveboxPartnerAgencyOrder) return out;
  for (let i = 0; i < orderIds.length; i += 1000) {
    const rows = await db.kliveboxPartnerAgencyOrder.findMany({ where: { middleAdminId, channel, orderId: { in: orderIds.slice(i, i + 1000) } } });
    for (const r of rows) out.set(r.orderId, { agencyId: r.agencyId, rate: n(r.rate), fixedFee: r.fixedFee == null ? null : n(r.fixedFee) });
  }
  return out;
}

// ── 파트너 화면: 목록·등록·승인·수정 ─────────────────────────────
export type PartnerAgencyRow = {
  agency: Agency;
  linkId: string;
  rate: number;
  status: LinkStatus;
  /** 이 파트너 소속으로 셀러를 받는 코드(파트너가 직접 등록한 에이전시는 에이전시 기본 코드) */
  joinCode: string | null;
  /** 파트너가 직접 등록한 에이전시 — 이름·담당자·비밀번호·활동 여부까지 고칠 수 있다 */
  owned: boolean;
  origin: string;
  /** 승인 대기: 에이전시 가입도 함께 승인하는 건지(가입 때 파트너 코드를 넣은 경우) */
  accountPending: boolean;
  /** 2026-12-09 에이전시 직접 가입 신청 상태(PENDING·APPROVED·REJECTED). 로그인 계정이 없으면 null */
  accountStatus: string | null;
  loginEmail: string | null;
  loginName: string | null;
  sellerCount: number;
  activeSellerCount: number;
  otherPartners: number;
  requestedAt: Date;
  rejectReason: string | null;
  intro: string | null;
};

export async function listPartnerAgencies(middleAdminId: string, db: Db = prisma): Promise<PartnerAgencyRow[]> {
  if (!(await partnerAgencyReady())) return [];
  const links = await db.kliveboxAgencyPartner.findMany({ where: { middleAdminId }, orderBy: { createdAt: "desc" } });
  if (!links.length) return [];
  const ids = links.map((l: any) => l.agencyId);
  const [ags, accs, tags, others] = await Promise.all([
    db.mallAgency.findMany({ where: { id: { in: ids } } }),
    db.kliveboxAgencyAccount.findMany({ where: { agencyId: { in: ids } }, select: { agencyId: true, userId: true, status: true } }),
    db.mallSellerTag.findMany({ where: { agencyId: { in: ids } }, select: { userId: true, agencyId: true } }),
    db.kliveboxAgencyPartner.groupBy({ by: ["agencyId"], where: { agencyId: { in: ids }, status: "APPROVED", middleAdminId: { not: middleAdminId } }, _count: { _all: true } }).catch(() => []),
  ]);
  const users = accs.length ? await db.user.findMany({ where: { id: { in: accs.map((a: any) => a.userId) } }, select: { id: true, email: true, name: true } }) : [];
  // 소속 셀러 수 = 이 에이전시 소속이면서 이 파트너 소속인 셀러
  const sellerUsers = tags.length
    ? await db.user.findMany({ where: { id: { in: tags.map((t: any) => t.userId) }, role: "SELLER" }, select: { id: true, isActive: true, sellerProfile: { select: { isApproved: true, middleAdminId: true } } } })
    : [];
  const am = new Map<string, any>(ags.map((a: any) => [a.id, a]));
  const accBy = new Map<string, any>(accs.map((a: any) => [a.agencyId, a]));
  const um = new Map<string, any>(users.map((u: any) => [u.id, u]));
  const su = new Map<string, any>(sellerUsers.map((u: any) => [u.id, u]));
  const om = new Map<string, number>(others.map((o: any) => [o.agencyId, o._count._all]));
  return links
    .filter((l: any) => am.has(l.agencyId))
    .map((l: any): PartnerAgencyRow => {
      const ag = am.get(l.agencyId);
      const mine = tags
        .filter((t: any) => t.agencyId === l.agencyId)
        .map((t: any) => su.get(t.userId))
        .filter((x: any) => x && x.sellerProfile?.middleAdminId === middleAdminId);
      const acc = accBy.get(l.agencyId);
      const u = acc ? um.get(acc.userId) : null;
      const memo = typeof ag.memo === "string" ? ag.memo : "";
      const intro = memo.includes("소개:") ? memo.slice(memo.indexOf("소개:") + 3).trim().slice(0, 300) : null;
      return {
        agency: toAgency(ag),
        linkId: l.id,
        rate: n(l.rate),
        status: toLink(l).status,
        joinCode: l.status === "APPROVED" ? (l.isHome ? ag.code : l.code ?? null) : null,
        owned: !!l.isHome,
        origin: l.origin ?? "AGENCY",
        accountPending: l.status === "PENDING" && acc?.status === "PENDING",
        accountStatus: acc?.status ?? null,
        loginEmail: u?.email ?? null,
        loginName: u?.name ?? null,
        sellerCount: mine.length,
        activeSellerCount: mine.filter((x: any) => x.isActive && x.sellerProfile?.isApproved).length,
        otherPartners: om.get(l.agencyId) ?? 0,
        requestedAt: l.createdAt,
        rejectReason: l.rejectReason ?? null,
        intro,
      };
    });
}

/** 이 파트너의 연결(상태 무관). 없으면 404 */
async function requireLink(middleAdminId: string, agencyId: string, db: Db) {
  if (!(await partnerAgencyReady())) throw new AgencyError("DB 에 필요한 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
  const r = await db.kliveboxAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId, middleAdminId } } });
  if (!r) throw new AgencyError("우리 파트너에 연결된 에이전시가 아니에요.", 404);
  return toLink(r);
}

export type PartnerAgencyInput = {
  name?: unknown;
  managerName?: unknown;
  phone?: unknown;
  email?: unknown;
  password?: unknown;
  rate?: unknown;
  memo?: unknown;
};

/** 파트너가 소속 에이전시 등록 — 로그인 계정 + 에이전시(바로 활동) + 승인 완료 연결(기본 코드 = 이 파트너 소속)을 한 번에 */
export async function createPartnerAgency(middleAdminId: string, raw: PartnerAgencyInput, byUserId: string | null, db: Db = prisma) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  if (!(await partnerAgencyReady())) throw new AgencyError("DB 에 필요한 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
  const name = s(raw.name, 80);
  const managerName = s(raw.managerName, 40);
  const phone = s(raw.phone, 20).replace(/[^0-9]/g, "");
  const email = s(raw.email, 120).toLowerCase();
  const password = typeof raw.password === "string" ? raw.password : "";
  const rate = parsePartnerAgencyRate(raw.rate);
  if (!name) throw new AgencyError("에이전시 이름을 입력해 주세요.");
  if (!managerName) throw new AgencyError("담당자 이름을 입력해 주세요.");
  if (!PHONE_RE.test(phone)) throw new AgencyError("담당자 휴대폰 번호를 정확히 입력해 주세요. (예: 01012345678)");
  if (!EMAIL_RE.test(email)) throw new AgencyError("로그인 아이디(이메일) 형식을 확인해 주세요.");
  if (password.length < 8) throw new AgencyError("비밀번호는 8자 이상으로 정해 주세요.");
  if (rate === null) throw new AgencyError(`에이전시 수수료는 0~${PARTNER_AGENCY_MAX_RATE}% 사이로 입력해 주세요.`);
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) throw new AgencyError("이미 가입된 이메일이에요. 다른 이메일을 로그인 아이디로 써 주세요.");
  const partner = await db.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { name: true } });
  const hashed = await bcrypt.hash(password, 12);
  const code = await newAgencyCode(db);
  const memo = [`파트너 소속 에이전시 (등록: ${partner?.name ?? "파트너"})`, s(raw.memo, 300)].filter(Boolean).join(" · ");
  try {
    return await db.$transaction(async (tx: Db) => {
      const user = await tx.user.create({
        data: { name: managerName, email, password: hashed, phone, role: "BUYER", isActive: true, avatar: randomAvatar(Math.random() < 0.5 ? "male" : "female") },
        select: { id: true },
      });
      const ag = await tx.mallAgency.create({ data: { name, code, managerName, phone, email, settleMethod: "INVOICE", isActive: true, memo } });
      await tx.kliveboxAgencyAccount.create({ data: { agencyId: ag.id, userId: user.id, status: "APPROVED", decidedAt: new Date(), decidedBy: byUserId } });
      await tx.kliveboxAgencyPartner.create({
        data: { agencyId: ag.id, middleAdminId, rate, status: "APPROVED", origin: "PARTNER", isHome: true, requestedBy: byUserId, decidedAt: new Date(), decidedBy: byUserId },
      });
      return { ok: true, agency: toAgency(ag), loginEmail: email };
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new AgencyError("이미 가입된 이메일이거나 코드가 겹쳤어요. 다시 시도해 주세요.");
    throw e;
  }
}

/**
 * 파트너가 연결 승인·반려 (2026-12-08)
 *  - 승인: 수수료 %를 정하고 셀러 가입 코드를 만든다. 에이전시 가입도 승인 대기(가입 때 이 파트너 코드를 넣음)면 가입까지 함께 승인
 *  - 반려: 사유 필수. 가입 승인 대기였으면 가입도 반려(에이전시는 고쳐서 다시 신청 가능)
 */
export async function decidePartnerAgencyLink(middleAdminId: string, agencyId: string, raw: { action?: unknown; rate?: unknown; reason?: unknown }, byUserId: string | null, db: Db = prisma) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  const link = await requireLink(middleAdminId, agencyId, db);
  if (link.status !== "PENDING") throw new AgencyError("이미 처리된 요청이에요.", 409);
  const acc = await db.kliveboxAgencyAccount.findUnique({ where: { agencyId }, select: { status: true, userId: true } });
  if (raw.action === "APPROVE") {
    const rate = parsePartnerAgencyRate(raw.rate);
    if (rate === null) throw new AgencyError(`에이전시 수수료는 0~${PARTNER_AGENCY_MAX_RATE}% 사이로 입력해 주세요.`);
    const code = await newLinkCode(db);
    await db.$transaction(async (tx: Db) => {
      const r = await tx.kliveboxAgencyPartner.updateMany({
        where: { id: link.id, status: "PENDING" },
        data: { status: "APPROVED", rate, code, decidedAt: new Date(), decidedBy: byUserId, rejectReason: null },
      });
      if (r.count !== 1) throw new AgencyError("이미 처리된 요청이에요.", 409);
      if (acc?.status === "PENDING") {
        await tx.kliveboxAgencyAccount.update({ where: { agencyId }, data: { status: "APPROVED", decidedAt: new Date(), decidedBy: byUserId, rejectReason: null } });
        await tx.mallAgency.update({ where: { id: agencyId }, data: { isActive: true } });
      }
    });
    return { ok: true, code };
  }
  if (raw.action === "REJECT") {
    const reason = s(raw.reason, 300);
    if (!reason) throw new AgencyError("반려 사유를 입력해 주세요.");
    await db.$transaction(async (tx: Db) => {
      await tx.kliveboxAgencyPartner.update({ where: { id: link.id }, data: { status: "REJECTED", rejectReason: reason, decidedAt: new Date(), decidedBy: byUserId } });
      if (acc?.status === "PENDING")
        await tx.kliveboxAgencyAccount.update({ where: { agencyId }, data: { status: "REJECTED", rejectReason: `파트너 반려: ${reason}`, decidedAt: new Date(), decidedBy: byUserId } });
    });
    return { ok: true };
  }
  throw new AgencyError("요청이 올바르지 않아요.");
}

/** 파트너가 소속 에이전시 수정 — 수수료·연결 쉬게 하기는 모든 연결, 이름·담당자·연락처·활동 여부·비밀번호는 직접 등록한 에이전시만 */
export async function updatePartnerAgency(
  middleAdminId: string,
  agencyId: string,
  raw: PartnerAgencyInput & { isActive?: unknown; newPassword?: unknown; linkActive?: unknown },
  db: Db = prisma,
) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  const link = await requireLink(middleAdminId, agencyId, db);
  const owned = link.isHome;
  const data: Record<string, unknown> = {};
  const touchesBase = raw.name !== undefined || raw.managerName !== undefined || raw.phone !== undefined || raw.isActive !== undefined || (raw.newPassword !== undefined && raw.newPassword !== "");
  if (touchesBase && !owned) throw new AgencyError("이름·담당자·로그인 정보는 이 에이전시를 직접 등록한 파트너만 고칠 수 있어요. 수수료와 연결 쉬게 하기만 바꿀 수 있어요.", 403);
  if (raw.name !== undefined) {
    const v = s(raw.name, 80);
    if (!v) throw new AgencyError("에이전시 이름을 입력해 주세요.");
    data.name = v;
  }
  if (raw.managerName !== undefined) data.managerName = s(raw.managerName, 40) || null;
  if (raw.phone !== undefined) {
    const p = s(raw.phone, 20).replace(/[^0-9]/g, "");
    if (p && !PHONE_RE.test(p)) throw new AgencyError("연락처를 정확히 입력해 주세요.");
    data.phone = p || null;
  }
  if (raw.isActive !== undefined) data.isActive = !!raw.isActive;
  const ops: any[] = [];
  if (Object.keys(data).length) ops.push(db.mallAgency.update({ where: { id: agencyId }, data }));
  const linkData: Record<string, unknown> = {};
  if (raw.rate !== undefined) {
    if (link.status === "PENDING" || link.status === "REJECTED") throw new AgencyError("승인한 연결만 수수료를 바꿀 수 있어요.");
    const rate = parsePartnerAgencyRate(raw.rate);
    if (rate === null) throw new AgencyError(`에이전시 수수료는 0~${PARTNER_AGENCY_MAX_RATE}% 사이로 입력해 주세요.`);
    linkData.rate = rate;
  }
  if (raw.linkActive !== undefined) {
    if (link.status !== "APPROVED" && link.status !== "PAUSED") throw new AgencyError("승인한 연결만 쉬게 하거나 다시 켤 수 있어요.");
    linkData.status = raw.linkActive ? "APPROVED" : "PAUSED";
  }
  if (Object.keys(linkData).length) ops.push(db.kliveboxAgencyPartner.update({ where: { id: link.id }, data: linkData }));
  if (raw.newPassword !== undefined && raw.newPassword !== "") {
    const pw = typeof raw.newPassword === "string" ? raw.newPassword : "";
    if (pw.length < 8) throw new AgencyError("새 비밀번호는 8자 이상으로 정해 주세요.");
    const acc = await db.kliveboxAgencyAccount.findUnique({ where: { agencyId }, select: { userId: true } });
    if (!acc) throw new AgencyError("이 에이전시에는 로그인 계정이 없어요.");
    ops.push(db.user.update({ where: { id: acc.userId }, data: { password: await bcrypt.hash(pw, 12) } }));
  }
  if (!ops.length) return { ok: true };
  await db.$transaction(ops);
  return { ok: true };
}

// ── 에이전시 화면: 파트너 지정 ─────────────────────────────
export type AgencyPartnerRow = {
  linkId: string;
  middleAdminId: string;
  partnerName: string;
  status: LinkStatus;
  rate: number;
  joinCode: string | null;
  isHome: boolean;
  requestedAt: Date;
  decidedAt: Date | null;
  rejectReason: string | null;
};

/** 에이전시의 파트너 연결 전체(승인 대기·반려 포함) */
export async function listAgencyPartners(agencyId: string, db: Db = prisma): Promise<AgencyPartnerRow[]> {
  if (!(await partnerAgencyReady())) return [];
  const rows = await db.kliveboxAgencyPartner.findMany({ where: { agencyId }, orderBy: { createdAt: "asc" } });
  if (!rows.length) return [];
  const [mps, ag] = await Promise.all([
    db.middleAdminProfile.findMany({ where: { id: { in: rows.map((r: any) => r.middleAdminId) } }, select: { id: true, name: true } }),
    db.mallAgency.findUnique({ where: { id: agencyId }, select: { code: true } }),
  ]);
  const nm = new Map<string, string>(mps.map((m: any) => [m.id, m.name]));
  return rows.map((r: any) => ({
    linkId: r.id,
    middleAdminId: r.middleAdminId,
    partnerName: nm.get(r.middleAdminId) ?? "파트너",
    status: toLink(r).status,
    rate: n(r.rate),
    joinCode: r.status === "APPROVED" ? (r.isHome ? ag?.code ?? null : r.code ?? null) : null,
    isHome: !!r.isHome,
    requestedAt: r.createdAt,
    decidedAt: r.decidedAt ?? null,
    rejectReason: r.rejectReason ?? null,
  }));
}

/** 에이전시가 파트너 코드로 파트너 지정 요청(그 파트너가 승인하면 활동). 반려된 요청은 다시 요청할 수 있다 */
export async function requestAgencyPartner(agencyId: string, partnerCode: unknown, byUserId: string | null, db: Db = prisma) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  if (!(await partnerAgencyReady())) throw new AgencyError("파트너 지정을 준비 중이에요(서버 새 DB 구조 반영 전).", 503);
  const { partnerByCode } = await import("@/lib/partnerLink");
  const pt = await partnerByCode(db, partnerCode);
  if (!pt) throw new AgencyError("파트너 코드를 찾을 수 없어요. 파트너에게 받은 코드를 다시 확인해 주세요.");
  const cur = await db.kliveboxAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId, middleAdminId: pt.middleAdminId } } });
  if (cur) {
    if (cur.status === "APPROVED" || cur.status === "PAUSED") throw new AgencyError(`이미 ${pt.name} 파트너에 소속돼 있어요.`, 409);
    if (cur.status === "PENDING") throw new AgencyError(`${pt.name} 파트너의 승인을 기다리고 있어요.`, 409);
    await db.kliveboxAgencyPartner.update({ where: { id: cur.id }, data: { status: "PENDING", rejectReason: null, decidedAt: null, decidedBy: null, requestedBy: byUserId, origin: "AGENCY" } });
    return { ok: true, partnerName: pt.name };
  }
  await db.kliveboxAgencyPartner.create({ data: { agencyId, middleAdminId: pt.middleAdminId, status: "PENDING", origin: "AGENCY", requestedBy: byUserId } });
  return { ok: true, partnerName: pt.name };
}

/** 에이전시가 승인 대기 중인 파트너 지정 요청을 취소 */
export async function cancelAgencyPartnerRequest(agencyId: string, linkId: unknown, db: Db = prisma) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  const id = s(linkId, 191);
  const r = await db.kliveboxAgencyPartner.deleteMany({ where: { id, agencyId, status: { in: ["PENDING", "REJECTED"] } } });
  if (r.count !== 1) throw new AgencyError("승인 대기·반려된 요청만 취소할 수 있어요.", 409);
  return { ok: true };
}

/** 에이전시 가입 때 넣은 파트너 코드로 연결 요청을 만든다(가입 트랜잭션 안) */
export async function createSignupPartnerLink(tx: Db, agencyId: string, middleAdminId: string, userId: string) {
  await tx.kliveboxAgencyPartner.create({ data: { agencyId, middleAdminId, status: "PENDING", origin: "SIGNUP", requestedBy: userId } });
}
