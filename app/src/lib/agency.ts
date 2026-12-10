// 에이전시(로그인 없는 꼬리표) · 셀러 직업군 · 에이전시 월 정산 (2026-11-24 회의 반영)
//  - 최고관리자가 에이전시를 등록하고 에이전시 코드를 발급한다. 셀러는 가입 때 에이전시 코드를 넣는다(없으면 비움).
//  - 에이전시 수수료 = 소속 셀러 매출 × 수수료율(본 사이트·몰 각각, 기본 2%, 에이전시별 수정 가능)
//  - 지급은 시스템 밖(계산서·기부 등)에서 하고, 여기서는 금액 확인과 '입금 완료' 기록만 한다.
//  - 새 표(mall_agencies·mall_seller_tags·mall_agency_payouts)가 없으면 모든 함수가 '기능 꺼짐'처럼 동작한다.
// 서버 전용.
import { prisma } from "@/lib/prisma";
import { AGENCY_MAIN_CHANNEL, OCCUPATIONS } from "@/lib/accountLabels";
import { getSettingsMap, setSettings } from "@/lib/settings";
import { calcOrderItems, loadSplitRateBook, type ItemCalc } from "@/lib/partnerSplit";
import { mallCardAmounts } from "@/lib/cardFee";

type Db = any;
const n = (v: unknown) => (v == null ? 0 : Number(v) || 0);
const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const round = (v: number) => Math.round(v);

export class AgencyError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const TABLES = ["mall_agencies", "mall_seller_tags", "mall_agency_payouts"];
let readyCache: { at: number; ok: boolean } | null = null;
/** 에이전시 표가 모두 있는지(1분 캐시) */
export async function agencyTablesReady(): Promise<boolean> {
  const now = Date.now();
  if (readyCache && now - readyCache.at < 60_000) return readyCache.ok;
  let ok = false;
  // prisma generate 전(새 모델이 클라이언트에 없음)이면 꺼진 것으로 본다
  if (!(prisma as Db).mallAgency || !(prisma as Db).mallSellerTag || !(prisma as Db).mallAgencyPayout) {
    readyCache = { at: now, ok: false };
    return false;
  }
  try {
    const rows: Array<{ c: bigint | number }> = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN (${TABLES.map(() => "?").join(",")})`,
      ...TABLES,
    );
    ok = Number(rows?.[0]?.c ?? 0) === TABLES.length;
  } catch {
    try {
      const db = prisma as Db;
      await Promise.all([db.mallAgency.findFirst(), db.mallSellerTag.findFirst(), db.mallAgencyPayout.findFirst()]);
      ok = true;
    } catch {
      ok = false;
    }
  }
  readyCache = { at: now, ok };
  return ok;
}

// ── 기본 수수료율(설정) ─────────────────────────
export const AGENCY_RATE_KEYS = { sellerda: "fee.agency.sellerdaRate", mall: "fee.agency.mallRate", sellerdaBase: "fee.agency.sellerdaBase" } as const;
export const AGENCY_DEFAULT_RATE = 2;
// 2026-11-28 K 라이브 박스 판매분 에이전시 수수료 기준(최고관리자 선택): SALE = 결제한 상품 금액(판매가), SUPPLY = 공급가
export type AgencyBase = "SALE" | "SUPPLY";
export const AGENCY_BASE_LABEL: Record<AgencyBase, string> = { SALE: "판매가 기준", SUPPLY: "공급가 기준" };
export type AgencyDefaults = { sellerdaRate: number; mallRate: number; sellerdaBase: AgencyBase };
const baseOf = (v: unknown): AgencyBase => (v === "SUPPLY" ? "SUPPLY" : "SALE");
const rateOf = (v: string | undefined) => {
  const x = v == null || v === "" ? NaN : Number(v);
  return Number.isFinite(x) && x >= 0 && x <= 50 ? x : AGENCY_DEFAULT_RATE;
};
export async function getAgencyDefaults(): Promise<AgencyDefaults> {
  try {
    const m = await getSettingsMap();
    return { sellerdaRate: rateOf(m[AGENCY_RATE_KEYS.sellerda]), mallRate: rateOf(m[AGENCY_RATE_KEYS.mall]), sellerdaBase: baseOf(m[AGENCY_RATE_KEYS.sellerdaBase]) };
  } catch {
    return { sellerdaRate: AGENCY_DEFAULT_RATE, mallRate: AGENCY_DEFAULT_RATE, sellerdaBase: "SALE" };
  }
}
/** 수수료율 입력값 확인: 빈 값이면 null(기본값 사용) */
export function parseRate(v: unknown, label = "수수료"): number | null {
  if (v === "" || v == null) return null;
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0 || x > 50) throw new AgencyError(`${label}는 0~50% 사이로 입력해 주세요.`);
  return Math.round(x * 100) / 100;
}
export async function saveAgencyDefaults(raw: { sellerdaRate?: unknown; mallRate?: unknown; sellerdaBase?: unknown }) {
  const out: Record<string, string> = {};
  if (raw.sellerdaRate !== undefined) out[AGENCY_RATE_KEYS.sellerda] = String(parseRate(raw.sellerdaRate, "본 사이트 기본 수수료") ?? AGENCY_DEFAULT_RATE);
  if (raw.mallRate !== undefined) out[AGENCY_RATE_KEYS.mall] = String(parseRate(raw.mallRate, "몰 기본 수수료") ?? AGENCY_DEFAULT_RATE);
  if (raw.sellerdaBase !== undefined) {
    if (raw.sellerdaBase !== "SALE" && raw.sellerdaBase !== "SUPPLY") throw new AgencyError("기준(판매가 / 공급가)을 골라 주세요.");
    out[AGENCY_RATE_KEYS.sellerdaBase] = raw.sellerdaBase;
  }
  if (Object.keys(out).length) await setSettings(out);
  return getAgencyDefaults();
}

// ── 에이전시 ─────────────────────────────────
export type Agency = {
  id: string;
  name: string;
  code: string;
  managerName: string | null;
  phone: string | null;
  email: string | null;
  settleMethod: "INVOICE" | "DONATION" | "OTHER";
  bankName: string | null;
  accountMasked: string | null;
  accountHolder: string | null;
  sellerdaRate: number | null;
  mallRate: number | null;
  isActive: boolean;
  memo: string | null;
  createdAt: Date;
};
const maskAcct = (a: string | null | undefined) => (a ? (a.length <= 4 ? a : "*".repeat(Math.max(0, a.length - 4)) + a.slice(-4)) : null);
export function toAgency(r: any): Agency {
  return {
    id: r.id,
    name: r.name,
    code: r.code,
    managerName: r.managerName ?? null,
    phone: r.phone ?? null,
    email: r.email ?? null,
    settleMethod: r.settleMethod === "DONATION" || r.settleMethod === "OTHER" ? r.settleMethod : "INVOICE",
    bankName: r.bankName ?? null,
    accountMasked: maskAcct(r.accountNumber),
    accountHolder: r.accountHolder ?? null,
    sellerdaRate: r.sellerdaRate == null ? null : n(r.sellerdaRate),
    mallRate: r.mallRate == null ? null : n(r.mallRate),
    isActive: Boolean(r.isActive),
    memo: r.memo ?? null,
    createdAt: r.createdAt,
  };
}

export function normalizeAgencyCode(v: unknown): string {
  return s(v, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
}
export async function newAgencyCode(db: Db): Promise<string> {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let i = 0; i < 40; i++) {
    let c = "A";
    for (let k = 0; k < 6; k++) c += chars[Math.floor(Math.random() * chars.length)];
    if (await db.mallAgency.findUnique({ where: { code: c }, select: { id: true } })) continue;
    // 2026-12-08 파트너 연결 코드와도 겹치지 않게(표가 없으면 건너뜀)
    if (db.sellerdaAgencyPartner && (await db.sellerdaAgencyPartner.findUnique({ where: { code: c }, select: { id: true } }).catch(() => null))) continue;
    return c;
  }
  throw new AgencyError("에이전시 코드를 만들지 못했어요. 다시 시도해 주세요.", 500);
}

export async function listAgencies(db: Db = prisma): Promise<(Agency & { sellerCount: number; partnerName: string | null })[]> {
  if (!(await agencyTablesReady())) return [];
  const [rows, counts] = await Promise.all([
    db.mallAgency.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "asc" }] }),
    db.mallSellerTag.groupBy({ by: ["agencyId"], where: { agencyId: { not: null } }, _count: { _all: true } }),
  ]);
  const cm = new Map<string, number>(counts.map((c: any) => [c.agencyId, c._count._all]));
  const pn = await partnerAgencyNames(db, rows.map((r: any) => r.id));
  return rows.map((r: any) => ({ ...toAgency(r), sellerCount: cm.get(r.id) ?? 0, partnerName: pn.get(r.id) ?? null }));
}

/** 2026-12-04 파트너 소속 에이전시 → 소속 파트너 이름(여러 곳이면 ", "로 이음 — 2026-12-08). 일반 에이전시는 없음. 표가 없으면 빈 값 */
export async function partnerAgencyNames(db: Db, agencyIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!agencyIds.length || !(await partnerAgencyTableReady())) return out;
  try {
    const links = await db.sellerdaAgencyPartner.findMany({ where: { agencyId: { in: agencyIds }, status: "APPROVED" }, select: { agencyId: true, middleAdminId: true }, orderBy: { createdAt: "asc" } });
    if (!links.length) return out;
    const mps = await db.middleAdminProfile.findMany({ where: { id: { in: [...new Set(links.map((l: any) => l.middleAdminId))] } }, select: { id: true, name: true } });
    const nm = new Map<string, string>(mps.map((m: any) => [m.id, m.name]));
    for (const l of links) {
      const name = nm.get(l.middleAdminId) ?? "파트너";
      const cur = out.get(l.agencyId);
      out.set(l.agencyId, cur ? `${cur}, ${name}` : name);
    }
  } catch {
    /* 표 없음 */
  }
  return out;
}

/** 가입 때 입력한 에이전시 코드 → 활성 에이전시(없으면 null) */
export async function agencyByCode(db: Db, code: unknown): Promise<Agency | null> {
  const c = normalizeAgencyCode(code);
  if (!c || !(await agencyTablesReady())) return null;
  const r = await db.mallAgency.findUnique({ where: { code: c } }).catch(() => null);
  return r && r.isActive ? toAgency(r) : null;
}

const SETTLE = ["INVOICE", "DONATION", "OTHER"];
/** 에이전시 등록·수정(최고관리자) */
export async function saveAgency(db: Db, raw: any, id?: string | null) {
  if (!(await agencyTablesReady())) throw new AgencyError("에이전시 표가 아직 DB 에 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
  const name = s(raw.name, 80);
  if (!name) throw new AgencyError("에이전시 이름을 입력해 주세요.");
  const phone = s(raw.phone, 20).replace(/[^0-9]/g, "") || null;
  const email = s(raw.email, 120) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AgencyError("이메일 형식을 확인해 주세요.");
  const data: Record<string, unknown> = {
    name,
    managerName: s(raw.managerName, 40) || null,
    phone,
    email,
    settleMethod: SETTLE.includes(raw.settleMethod) ? raw.settleMethod : "INVOICE",
    sellerdaRate: parseRate(raw.sellerdaRate, "본 사이트 수수료"),
    mallRate: parseRate(raw.mallRate, "몰 수수료"),
    memo: s(raw.memo, 1000) || null,
  };
  if (raw.isActive !== undefined) data.isActive = Boolean(raw.isActive);
  // 계좌: 새로 적은 경우에만 바꾼다(비워 두면 그대로)
  const acct = s(raw.accountNumber, 40).replace(/[^0-9]/g, "");
  if (acct) {
    if (acct.length < 8 || acct.length > 20) throw new AgencyError("계좌번호를 확인해 주세요.");
    data.accountNumber = acct;
  }
  if (raw.bankName !== undefined) data.bankName = s(raw.bankName, 30) || null;
  if (raw.accountHolder !== undefined) data.accountHolder = s(raw.accountHolder, 40) || null;
  if (raw.clearAccount === true) Object.assign(data, { bankName: null, accountNumber: null, accountHolder: null });
  if (id) {
    const cur = await db.mallAgency.findUnique({ where: { id } });
    if (!cur) throw new AgencyError("에이전시를 찾을 수 없어요.", 404);
    return toAgency(await db.mallAgency.update({ where: { id }, data }));
  }
  return toAgency(await db.mallAgency.create({ data: { ...data, code: await newAgencyCode(db) } }));
}
export async function regenerateAgencyCode(db: Db, id: string) {
  if (!(await agencyTablesReady())) throw new AgencyError("에이전시 표가 아직 DB 에 없어요.", 503);
  const cur = await db.mallAgency.findUnique({ where: { id } });
  if (!cur) throw new AgencyError("에이전시를 찾을 수 없어요.", 404);
  return toAgency(await db.mallAgency.update({ where: { id }, data: { code: await newAgencyCode(db) } }));
}

// ── 셀러 꼬리표(직업군·에이전시) ──────────────────
export type SellerTag = { userId: string; occupation: string | null; agencyId: string | null };
export const isOccupation = (v: unknown): v is string => typeof v === "string" && (OCCUPATIONS as readonly string[]).includes(v);

export async function sellerTagMap(db: Db, userIds: string[]): Promise<Map<string, SellerTag>> {
  const out = new Map<string, SellerTag>();
  if (!userIds.length || !(await agencyTablesReady())) return out;
  try {
    const rows = await db.mallSellerTag.findMany({ where: { userId: { in: userIds } } });
    for (const r of rows) out.set(r.userId, { userId: r.userId, occupation: r.occupation ?? null, agencyId: r.agencyId ?? null });
  } catch {
    /* 표 없음 */
  }
  return out;
}
export async function getSellerTag(db: Db, userId: string): Promise<SellerTag | null> {
  return (await sellerTagMap(db, [userId])).get(userId) ?? null;
}
/** 꼬리표 저장 — 넘긴 값만 바꾼다. 표가 없으면 조용히 건너뛴다(가입 흐름을 막지 않음) */
export async function setSellerTag(db: Db, userId: string, patch: { occupation?: string | null; agencyId?: string | null; middleAdminId?: string | null }) {
  if (!(await agencyTablesReady())) return null;
  const data: Record<string, string | null> = {};
  if (patch.occupation !== undefined) {
    if (patch.occupation !== null && !isOccupation(patch.occupation)) throw new AgencyError("직업군을 목록에서 골라 주세요.");
    data.occupation = patch.occupation;
  }
  if (patch.agencyId !== undefined) {
    if (patch.agencyId) {
      const a = await db.mallAgency.findUnique({ where: { id: patch.agencyId }, select: { id: true } });
      if (!a) throw new AgencyError("에이전시를 찾을 수 없어요.", 404);
    }
    data.agencyId = patch.agencyId || null;
  }
  if (!Object.keys(data).length) return getSellerTag(db, userId);
  await db.mallSellerTag.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  // 2026-12-04 파트너 소속 에이전시에 붙이면 그 파트너 소속까지 같이 맞춘다(에이전시 코드 가입·에이전시가 등록·최고관리자가 지정 모두 같은 결과).
  //  이렇게 해야 에이전시 수수료(파트너 몫에서 지급)가 빠지지 않는다.
  // 2026-12-08 에이전시가 여러 파트너에 소속될 수 있다: 파트너 연결 코드로 들어오면 그 파트너(patch.middleAdminId),
  //  기본 코드면(middleAdminId 를 넘기지 않음) 파트너가 직접 등록한 에이전시(isHome)일 때만 그 파트너. null 이면 붙이지 않음. 그 밖에는 파트너 소속을 건드리지 않는다(독립 활동).
  if (data.agencyId && (await partnerAgencyTableReady())) {
    let mid: string | null = null;
    if (patch.middleAdminId) {
      const l = await db.sellerdaAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId: data.agencyId, middleAdminId: patch.middleAdminId } }, select: { status: true } });
      if (l?.status === "APPROVED") mid = patch.middleAdminId;
    } else if (patch.middleAdminId === undefined) {
      const home = await db.sellerdaAgencyPartner.findFirst({ where: { agencyId: data.agencyId, isHome: true, status: "APPROVED" }, select: { middleAdminId: true } });
      mid = home?.middleAdminId ?? null;
    }
    if (mid) {
      await db.sellerProfile.updateMany({ where: { userId }, data: { middleAdminId: mid } });
      await db.user.updateMany({ where: { id: userId }, data: { managedByMiddleAdminId: mid } });
    }
  }
  return getSellerTag(db, userId);
}

// ── 매출·수수료 집계 ────────────────────────────
/** 테스트 계정이 관련된 몰 주문 id (주문 시 기록, 2026-11-25) */
export async function testOrderIds(db: Db, orderIds: string[]): Promise<Set<string>> {
  if (!orderIds.length || !(db as any).mallOrderAttribution) return new Set();
  const rows = await db.mallOrderAttribution.findMany({ where: { orderId: { in: orderIds }, isTest: true }, select: { orderId: true } });
  return new Set(rows.map((r: { orderId: string }) => r.orderId));
}

export const MALL_SALES = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"];

// ── K 라이브 박스: 본사 공급 상품 기준 금액 (2026-11-28) ─────────────
export const IZBEAU_ORDER_SELECT = {
  id: true,
  sellerId: true,
  totalAmount: true,
  discountAmount: true,
  finalAmount: true,
  shippingFee: true,
  partialCancelAmount: true,
  items: { select: { id: true, productId: true, quantity: true, totalPrice: true, supplyPriceSnap: true, priceModelSnap: true, productCommissionRateSnap: true, sellerFeeRateSnap: true, isSellerProductSnap: true, recipientRole: true, recipientId: true } },
} as const;

/** 이 상품의 에이전시 수수료 기준 금액(본사 공급 상품만) */
export function agencyBaseOfItem(c: ItemCalc | null | undefined, base: AgencyBase): number {
  if (!c || !c.izbeau) return 0;
  return base === "SUPPLY" ? c.supply : c.payBase;
}

/** 주문별 에이전시 수수료 기준 금액 합(본사 공급 상품만, 최고관리자 기준 선택 반영) */
export async function izbeauAgencyBases(db: Db, orders: any[], base?: AgencyBase): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!orders.length) return out;

  const pids = [...new Set(orders.flatMap((o) => (o.items ?? []).map((i: any) => i.productId)))];
  const prods = pids.length ? await db.product.findMany({ where: { id: { in: pids } }, select: { id: true, supplyPrice: true, priceModel: true, commissionRate: true, sellerId: true, middleAdminId: true } }) : [];
  const pm = new Map<string, any>(prods.map((p: any) => [p.id, p]));
  const book = await loadSplitRateBook({ sellerIds: orders.map((o) => o.sellerId), orderItemIds: orders.flatMap((o) => (o.items ?? []).map((i: any) => i.id)) }, db);
  for (const o of orders) {
    const calcs = calcOrderItems(o, (id) => pm.get(id), 5, book);
    out.set(o.id, calcs.reduce((sum: number, c) => sum + agencyBaseOfItem(c, base ?? baseOf(o.agencyBaseSnap)), 0));
  }
  return out;
}

// 2026-12-04 파트너 소속 에이전시 표가 DB 에 있는지 — 1분 캐시. (2026-12-08 여러 파트너 연결 표 sellerda_agency_partners 로 바뀜)
//  주문 트랜잭션 안에서 '없는 표'를 매번 조회하다 실패하는 일이 없도록, 트랜잭션 밖 연결로 미리 확인해 둔다.
let partnerAgencyTableCache: { at: number; ok: boolean } | null = null;
export async function partnerAgencyTableReady(): Promise<boolean> {
  const now = Date.now();
  if (partnerAgencyTableCache && now - partnerAgencyTableCache.at < 60_000) return partnerAgencyTableCache.ok;
  let ok = false;
  const db = prisma as Db;
  if (db.sellerdaAgencyPartner) {
    try {
      await db.sellerdaAgencyPartner.findFirst({ select: { id: true } });
      ok = true;
    } catch {
      ok = false;
    }
  }
  partnerAgencyTableCache = { at: now, ok };
  return ok;
}

/** 주문 트랜잭션 안에서 소속과 요율을 고정한다. 이후 소속 변경은 새 주문에만 적용된다. */
export async function orderAgencySnapshot(db: Db, sellerId: string, channel: "MALL" | "SELLERDA") {
  const seller = await db.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true, middleAdminId: true } });
  const tag = seller && await db.mallSellerTag.findUnique({ where: { userId: seller.userId }, select: { agencyId: true } });
  if (!tag?.agencyId) return { agencyRateSnap: 0 };
  if (await db.testAccount.findUnique({ where: { userId: seller.userId }, select: { userId: true } })) return { agencyRateSnap: 0 };
  // 2026-12-04 파트너 소속 에이전시는 본사가 주는 에이전시 수수료 대상이 아니다(파트너 몫에서 따로 지급 — lib/partnerAgency.ts)
  // 2026-12-08 여러 파트너 소속: 이 셀러의 소속 파트너와 에이전시 사이에 승인된 연결이 있을 때만 본사 수수료를 주지 않는다.
  //  (연결이 없는 셀러 판매 = 에이전시의 독립 활동 → 본사 에이전시 수수료 그대로)
  if (seller.middleAdminId && (await partnerAgencyTableReady())) {
    const pa = await db.sellerdaAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId: tag.agencyId, middleAdminId: seller.middleAdminId } }, select: { status: true } });
    if (pa?.status === "APPROVED") return { agencyRateSnap: 0 };
  }
  const agency = await db.mallAgency.findUniqueOrThrow({ where: { id: tag.agencyId }, select: { id: true, sellerdaRate: true, mallRate: true } });
  const key = channel === "MALL" ? AGENCY_RATE_KEYS.mall : AGENCY_RATE_KEYS.sellerda;
  const settings = await db.setting.findMany({ where: { key: { in: [key, AGENCY_RATE_KEYS.sellerdaBase] } } });
  const values = Object.fromEntries(settings.map((r: { key: string; value: string }) => [r.key, r.value]));
  const rate = channel === "MALL" ? agency.mallRate : agency.sellerdaRate;
  return {
    agencyIdSnap: agency.id as string,
    agencyRateSnap: rate == null ? rateOf(values[key]) : Number(rate),
    ...(channel === "SELLERDA" ? { agencyBaseSnap: baseOf(values[AGENCY_RATE_KEYS.sellerdaBase]) } : {}),
  };
}
export function monthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AgencyError("월을 확인해 주세요. (예: 2026-11)");
  const [y, m] = month.split("-").map(Number);
  const from = new Date(`${month}-01T00:00:00+09:00`);
  const nm = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const to = new Date(`${nm}-01T00:00:00+09:00`);
  return { from, to };
}
export const kstMonth = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 7);

export type AgencySeller = { userId: string; sellerId: string | null; name: string; email: string | null; occupation: string | null; isTest: boolean; mallSales: number; mainSales: number; mallClawback?: number; mainClawback?: number };
export type AgencyRow = Agency & {
  sellerCount: number;
  mallSales: number;
  mainSales: number;
  /** 지난달 이전에 입금 완료한 매출 중 이번 달 취소·반품분(이번 달 수수료에서 차감) */
  mallClawback: number;
  mainClawback: number;
  mallRecovered: number; mainRecovered: number; mallRemaining: number; mainRemaining: number;
  mallRateApplied: number;
  mainRateApplied: number;
  mallFee: number;
  mainFee: number;
  totalFee: number;
  payouts: { channel: string; amount: number; sales: number; rate: number; paidAt: Date; memo: string | null }[];
  sellers?: AgencySeller[];
  /** 2026-12-04 파트너 소속 에이전시면 소속 파트너 이름 — 본사 수수료 대상이 아님(파트너 몫에서 출금 신청으로 정산) */
  partnerName?: string | null;
};

type AgencyChannel = "MALL" | "SELLERDA";
type AgencySale = {
  agencyId: string; sellerId: string; channel: AgencyChannel; paidAt: Date;
  refundAt: Date | null; amount: number; rate: number; fee?: number; legacyRefundCounted: boolean;
};
type Payment = { agencyId: string; channel: string; month: string; rate: unknown; amount: unknown; sales: unknown; paidAt: Date; memo?: string | null; recoveredFee: unknown };

/** 부분환불이 여러 달에 걸치면 각 환불분과 잔여 매출을 나누어 실제 지급일과 비교한다. */
function sellerdaSaleParts(order: any, base: number): AgencySale[] {
  const terminal = order.paymentStatus === "REFUNDED" || ["CANCELLED", "REFUNDED"].includes(order.status);
  const rated = { channel: "SELLERDA" as const, agencyId: order.agencyIdSnap, sellerId: order.sellerId,
    paidAt: order.paidAt, rate: n(order.agencyRateSnap), legacyRefundCounted: terminal && order.paymentStatus === "COMPLETED" };
  const productPaid = Math.max(0, n(order.finalAmount) - n(order.shippingFee));
  const events: { at: Date; amount: number }[] = [];
  if (n(order.partialCancelAmount) > 0 && order.pgAuthData) {
    let entries: unknown;
    try { entries = JSON.parse(order.pgAuthData)?.cancels; } catch { /* 이전 주문은 누적액과 환불 일시를 사용한다. */ }
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        const at = new Date(entry?.at);
        if (entry?.at && Number.isFinite(at.getTime()) && n(entry.ccAmt) > 0) events.push({ at, amount: n(entry.ccAmt) });
      }
    }
  }
  const recorded = events.reduce((sum, e) => sum + e.amount, 0);
  const missing = n(order.partialCancelAmount) - recorded;
  const partialAt = order.partialCancelledAt ?? order.refundedAt;
  if (missing > 0 && partialAt) {
    const at = terminal && n(order.partialCancelAmount) >= n(order.finalAmount) ? order.refundedAt ?? partialAt : partialAt;
    events.push({ at, amount: missing });
  }
  events.sort((a, b) => a.at.getTime() - b.at.getTime());
  let remaining = base;
  let refunded = 0;
  const parts: AgencySale[] = [];
  const fee = (amount: number) => round(amount * rated.rate / 100);
  for (const event of events) {
    refunded += event.amount;
    const after = productPaid > 0 ? base * Math.max(0, 1 - refunded / productPaid) : 0;
    if (remaining > after) parts.push({ ...rated, refundAt: event.at, amount: remaining - after, fee: fee(remaining) - fee(after) });
    remaining = after;
  }
  if (remaining > 0) parts.push({ ...rated, refundAt: terminal ? order.cancelledAt ?? order.refundedAt : null, amount: remaining, fee: fee(remaining) });
  return parts;
}

async function agencySalesForReport(db: Db, agencyIds: string[], from: Date, to: Date, firstPaidMonth?: string): Promise<AgencySale[]> {
  const earliest = firstPaidMonth ? monthRange(firstPaidMonth).from : from;
  const scope = { agencyIdSnap: { in: agencyIds } };
  const period = { gte: from, lt: to };
  const prior = { gte: earliest, lt: from };
  const [mall, main] = await Promise.all([
    db.mallOrder.findMany({
      where: { ...scope, entryType: "SELLER", OR: [
        { paidAt: period, status: { in: MALL_SALES } },
        { paidAt: prior, status: { in: ["CANCELLED", "RETURNED"] }, cancelledAt: { lt: to } },
        { paidAt: period, status: { in: ["CANCELLED", "RETURNED"] }, cancelledAt: { not: null } },
      ] },
      select: { id: true, agencyIdSnap: true, agencyRateSnap: true, captainSellerId: true, paidAt: true, cancelledAt: true, itemAmount: true, shippingFee: true, finalAmount: true, cardRateSnap: true },
    }),
    db.order.findMany({
      where: { ...scope, OR: [
        { paidAt: period, paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] } },
        { paidAt: prior, paymentStatus: { in: ["COMPLETED", "REFUNDED"] }, status: { in: ["CANCELLED", "REFUNDED"] },
          OR: [{ refundedAt: { lt: to } }, { refundedAt: null, cancelledAt: { lt: to } }] },
        { paidAt: prior, paymentStatus: { in: ["COMPLETED", "REFUNDED"] }, partialCancelAmount: { gt: 0 } },
        { paidAt: period, paymentStatus: { in: ["COMPLETED", "REFUNDED"] }, status: { in: ["CANCELLED", "REFUNDED"] },
          OR: [{ refundedAt: { not: null } }, { cancelledAt: { not: null } }] },
      ] },
      select: { ...IZBEAU_ORDER_SELECT, agencyIdSnap: true, agencyRateSnap: true, agencyBaseSnap: true, paidAt: true, cancelledAt: true, refundedAt: true, partialCancelledAt: true, pgAuthData: true, status: true, paymentStatus: true },
    }),
  ]);
  const tests = await testOrderIds(db, mall.map((o: any) => o.id));
  const bases = await izbeauAgencyBases(db, main.map((o: any) => ({ ...o, partialCancelAmount: 0 })));
  const sales: AgencySale[] = [];
  for (const o of mall) if (!tests.has(o.id)) sales.push({
    channel: "MALL", agencyId: o.agencyIdSnap, sellerId: o.captainSellerId, paidAt: o.paidAt, refundAt: o.cancelledAt,
    // K 브랜드몰: 카드 결제 수수료를 뺀 금액 기준(2026-11-30, 옛 주문은 판매금액 그대로)
    rate: n(o.agencyRateSnap), amount: mallCardAmounts(o).base, legacyRefundCounted: true,
  });
  for (const o of main) sales.push(...sellerdaSaleParts(o, bases.get(o.id) ?? 0));
  return sales;
}

/** 지급 후 환불만 원래 수수료로 회수한다. 상계한 금액만 원장에서 빼므로 무매출 월에도 잔액이 남는다. */
export function agencyChannelBalance(sales: AgencySale[], payments: Payment[], month: string) {
  const closed = new Map(payments.map(p => [p.month, p]));
  const legacyByMonth = new Map<string, number>();
  const bySeller = new Map<string, { sales: number; refunds: number }>();
  let gross = 0, commission = 0, refunds = 0, debt = 0;
  for (const sale of sales) {
    const saleMonth = kstMonth(sale.paidAt);
    const seller = bySeller.get(sale.sellerId) ?? { sales: 0, refunds: 0 };
    bySeller.set(sale.sellerId, seller);
    const origin = closed.get(saleMonth);
    if (saleMonth === month && (!sale.refundAt || (origin && sale.refundAt > origin.paidAt))) {
      seller.sales += sale.amount;
      gross += sale.amount;
      commission += sale.fee ?? round(sale.amount * sale.rate / 100);
      continue;
    }
    if (!sale.refundAt || !origin || sale.refundAt <= origin.paidAt) continue;
    const refundMonth = kstMonth(sale.refundAt);
    if (refundMonth > month) continue;
    debt += sale.fee ?? round(sale.amount * sale.rate / 100);
    if (sale.legacyRefundCounted) legacyByMonth.set(refundMonth, (legacyByMonth.get(refundMonth) ?? 0) + sale.amount);
    if (refundMonth === month) { seller.refunds += sale.amount; refunds += sale.amount; }
  }
  for (const p of payments) {
    if (p.month >= month) continue;
    if (p.recoveredFee != null) debt -= n(p.recoveredFee);
    else {
      // 기존 지급 기록의 sales는 차감 후 순매출이다. 실제 지급액을 넘겨 상계한 것으로 보지 않는다.
      const base = Math.max(0, n(p.sales) + (legacyByMonth.get(p.month) ?? 0));
      debt -= Math.max(0, round(base * n(p.rate) / 100) - n(p.amount));
    }
  }
  const owed = Math.max(0, round(debt));
  const earned = round(commission);
  const recorded = closed.get(month)?.recoveredFee;
  const recovered = recorded == null ? Math.min(owed, earned) : n(recorded);
  return { bySeller, gross, refunds, earned, recovered, remaining: Math.max(0, owed - recovered), fee: earned - recovered };
}

/** 전체 기간을 한 번 읽고 월 정산 보고서와 같은 환불·확정 수수료 규칙을 적용한다. */
export async function agencyMonthlyFees(db: Db, agencyId: string, months: string[], payments: Payment[]) {
  const fees = new Map<string, number>();
  if (!months.length) return fees;
  const sales = await agencySalesForReport(db, [agencyId], monthRange(months[0]).from, monthRange(months[months.length - 1]).to);
  for (const channel of ["MALL", "SELLERDA"] as const) {
    const earned = sales.filter(sale => sale.channel === channel);
    const closed = payments.filter(payment => payment.channel === channel);
    const fixed = new Map(closed.map(payment => [payment.month, n(payment.amount)]));
    for (const month of months) {
      const amount = fixed.get(month) ?? agencyChannelBalance(earned, closed.filter(payment => payment.month <= month), month).fee;
      fees.set(month, (fees.get(month) ?? 0) + amount);
    }
  }
  return fees;
}

export async function agencyReport(db: Db, month: string, opts: { withSellers?: boolean; agencyId?: string } = {}) {
  const { from, to } = monthRange(month);
  const defaults = await getAgencyDefaults();
  if (!(await agencyTablesReady())) return { month, defaults, mainChannel: AGENCY_MAIN_CHANNEL, rows: [] as AgencyRow[], unassigned: 0, ready: false };
  const agencies: Agency[] = (await db.mallAgency.findMany({ where: opts.agencyId ? { id: opts.agencyId } : {}, orderBy: [{ isActive: "desc" }, { createdAt: "asc" }] })).map(toAgency);
  const agencyIds = agencies.map(a => a.id);
  const [tags, payments] = await Promise.all([
    db.mallSellerTag.findMany({ where: { agencyId: { in: agencyIds } } }),
    db.mallAgencyPayout.findMany({ where: { agencyId: { in: agencyIds }, month: { lte: month } }, orderBy: { month: "asc" } }) as Promise<Payment[]>,
  ]);
  const sales = await agencySalesForReport(db, agencyIds, from, to, payments[0]?.month);
  const users = await db.user.findMany({
    where: { role: "SELLER", OR: [{ id: { in: tags.map((t: any) => t.userId) } }, { sellerProfile: { id: { in: [...new Set(sales.map(o => o.sellerId))] } } }] },
    select: { id: true, name: true, email: true, sellerProfile: { select: { id: true } } },
  });
  const tagged = new Map<string, any>(tags.map((t: any) => [t.userId, t]));
  const tests = new Set((await db.testAccount.findMany({ where: { userId: { in: users.map((u: any) => u.id) } }, select: { userId: true } })).map((x: any) => x.userId));
  const partnerNames = await partnerAgencyNames(db, agencyIds);
  const rows: AgencyRow[] = agencies.map(a => {
    const mine = payments.filter(p => p.agencyId === a.id);
    const balance = (ch: AgencyChannel) => agencyChannelBalance(sales.filter(o => o.agencyId === a.id && o.channel === ch), mine.filter(p => p.channel === ch), month);
    const mall = balance("MALL"), main = balance("SELLERDA");
    const sellers: AgencySeller[] = [];
    let sellerCount = 0;
    for (const u of users) {
      const tag = tagged.get(u.id), current = tag?.agencyId === a.id;
      const sid = u.sellerProfile?.id, m = mall.bySeller.get(sid), l = main.bySeller.get(sid);
      if (current) sellerCount++;
      if (!current && !m?.sales && !l?.sales && !m?.refunds && !l?.refunds) continue;
      sellers.push({ userId: u.id, sellerId: sid ?? null, name: u.name ?? "", email: current ? u.email : null, occupation: current ? tag.occupation : null, isTest: tests.has(u.id),
        mallSales: m?.sales ?? 0, mainSales: l?.sales ?? 0, mallClawback: m?.refunds ?? 0, mainClawback: l?.refunds ?? 0 });
    }
    const payouts = mine.filter(p => p.month === month).map(p => ({ channel: p.channel, amount: n(p.amount), sales: n(p.sales), rate: n(p.rate), paidAt: p.paidAt, memo: p.memo ?? null }));
    const fixed = (ch: AgencyChannel, value: number) => payouts.find(p => p.channel === ch)?.amount ?? value;
    const mainFee = fixed("SELLERDA", main.fee), mallFee = fixed("MALL", mall.fee);
    return { ...a, sellerCount, mallSales: mall.gross, mainSales: main.gross, mallClawback: mall.refunds, mainClawback: main.refunds,
      mallRecovered: mall.recovered, mainRecovered: main.recovered, mallRemaining: mall.remaining, mainRemaining: main.remaining,
      mallRateApplied: a.mallRate ?? defaults.mallRate, mainRateApplied: a.sellerdaRate ?? defaults.sellerdaRate,
      mallFee, mainFee, totalFee: mainFee + mallFee, payouts, partnerName: partnerNames.get(a.id) ?? null,
      ...(opts.withSellers ? { sellers: sellers.sort((x, y) => y.mallSales + y.mainSales - x.mallSales - x.mainSales) } : {}) };
  });
  // 에이전시 없는 셀러 수(참고)
  let unassigned = 0;
  try {
    const all = await db.user.count({ where: { role: "SELLER" } });
    const tagged = await db.mallSellerTag.count({ where: { agencyId: { not: null } } });
    unassigned = Math.max(0, all - tagged);
  } catch {
    /* ignore */
  }
  return { month, defaults, mainChannel: AGENCY_MAIN_CHANNEL, rows, unassigned, ready: true };
}

/** 재시도 시 이미 확정된 금액을 돌려준다. 이월액은 같은 에이전시의 확정 처리와 직렬화한다. */
export async function markAgencyPaid(db: Db, adminId: string, raw: { agencyId?: unknown; month?: unknown; channel?: unknown; memo?: unknown }) {
  const agencyId = s(raw.agencyId, 40);
  const month = s(raw.month, 7);
  const channel = raw.channel === "SELLERDA" ? "SELLERDA" : raw.channel === "MALL" ? "MALL" : null;
  if (!agencyId || !channel) throw new AgencyError("요청이 올바르지 않아요.");
  if (channel === "SELLERDA" && !AGENCY_MAIN_CHANNEL) throw new AgencyError("이 서비스는 몰 매출만 에이전시 수수료를 계산해요.");
  if (month >= kstMonth()) throw new AgencyError("지난달까지만 입금 완료로 표시할 수 있어요(이번 달은 아직 매출이 바뀌어요).");
  // 2026-12-04 출금 신청 방식과 겹쳐 두 번 지급되지 않게: 파트너 소속 에이전시 · 출금 신청을 쓴 에이전시는 월 입금 완료 표시를 막는다
  //  (2026-12-08 파트너 연결이 하나라도 있으면 파트너 몫 수수료와 함께 출금 신청으로 정산)
  if ((await partnerAgencyTableReady()) && (await db.sellerdaAgencyPartner.findFirst({ where: { agencyId, status: { in: ["APPROVED", "PAUSED"] } }, select: { id: true } })))
    throw new AgencyError("파트너 소속 에이전시는 출금 신청으로 정산해요(정산관리 › 에이전시 출금 요청).", 409);
  return db.$transaction(async (tx: Db) => {
    await tx.$queryRaw`SELECT id FROM mall_agencies WHERE id = ${agencyId} FOR UPDATE`;
    if (tx.sellerdaAgencyPayoutRequest && await tx.sellerdaAgencyPayoutRequest.findFirst({ where: { agencyId, status: { in: ["REQUESTED", "PAID"] } }, select: { id: true } }))
      throw new AgencyError("이 에이전시는 출금 신청으로 정산하고 있어요. 정산관리 › 에이전시 출금 요청에서 처리해 주세요.", 409);
    const exact = await tx.mallAgencyPayout.findUnique({ where: { agencyId_month_channel: { agencyId, month, channel } } });
    if (exact) return { ok: true, amount: n(exact.amount) };
    await ensureLatestAgencyMonth(tx, agencyId, channel, month);
    const row = (await agencyReport(tx, month, { agencyId })).rows[0];
    if (!row) throw new AgencyError("에이전시를 찾을 수 없어요.", 404);
    const mall = channel === "MALL";
    const amount = mall ? row.mallFee : row.mainFee;
    const recoveredFee = mall ? row.mallRecovered : row.mainRecovered;
    if (amount + recoveredFee <= 0) throw new AgencyError("확정할 지급액이나 상계액이 없어요.", 409);
    await tx.mallAgencyPayout.create({ data: { agencyId, month, channel, recoveredFee, amount,
      sales: mall ? row.mallSales : row.mainSales, rate: mall ? row.mallRateApplied : row.mainRateApplied,
      memo: s(raw.memo, 500) || null, createdBy: adminId } });
    return { ok: true, amount };
  });
}

async function ensureLatestAgencyMonth(db: Db, agencyId: string, channel: string, month: string) {
  if (await db.mallAgencyPayout.findFirst({ where: { agencyId, channel, month: { gt: month } }, select: { id: true } }))
    throw new AgencyError("이후 월의 확정 정산에 이월액이 반영되어 있어요. 최근 확정 건부터 확인해 주세요.", 409);
}
export async function unmarkAgencyPaid(db: Db, raw: { agencyId?: unknown; month?: unknown; channel?: unknown }) {
  const agencyId = s(raw.agencyId, 40);
  const month = s(raw.month, 7);
  const channel = raw.channel === "SELLERDA" ? "SELLERDA" : "MALL";
  await db.$transaction(async (tx: Db) => {
    await tx.$queryRaw`SELECT id FROM mall_agencies WHERE id = ${agencyId} FOR UPDATE`;
    await ensureLatestAgencyMonth(tx, agencyId, channel, month);
    await tx.mallAgencyPayout.deleteMany({ where: { agencyId, month, channel } });
  });
  return { ok: true };
}

/**
 * 예전 파트너(중간관리자) → 에이전시로 옮기기(최고관리자가 버튼으로 실행, 여러 번 눌러도 안전).
 * 파트너마다 같은 이름의 에이전시를 만들고(이미 있으면 그대로), 그 파트너 바로 아래 셀러·인플루언서에 에이전시 꼬리표를 붙인다.
 * 이미 다른 에이전시가 붙은 셀러는 건드리지 않는다. 파트너 계정·데이터는 지우지 않는다.
 */
export async function importPartnersAsAgencies(db: Db) {
  if (!(await agencyTablesReady())) throw new AgencyError("에이전시 표가 아직 DB 에 없어요.", 503);
  const partners = await db.mallAccountProfile.findMany({ where: { type: "PARTNER" } }).catch(() => []);
  let created = 0;
  let linked = 0;
  for (const p of partners) {
    const u = await db.user.findUnique({ where: { id: p.userId }, select: { name: true, email: true, phone: true, bankName: true, bankAccount: true, bankHolder: true } });
    if (!u) continue;
    const marker = `파트너에서 옮김:${p.userId}`;
    let ag = await db.mallAgency.findFirst({ where: { memo: { contains: marker } } });
    if (!ag) {
      ag = await db.mallAgency.create({
        data: {
          name: u.name || u.email || "에이전시",
          code: await newAgencyCode(db),
          managerName: u.name ?? null,
          phone: u.phone ?? null,
          email: u.email ?? null,
          bankName: u.bankName ?? null,
          accountNumber: u.bankAccount ?? null,
          accountHolder: u.bankHolder ?? null,
          memo: marker,
        },
      });
      created++;
    }
    const kids = await db.mallAccountProfile.findMany({ where: { parentUserId: p.userId, type: { in: ["SELLER", "INFLUENCER"] } }, select: { userId: true } });
    for (const k of kids) {
      const t = await db.mallSellerTag.findUnique({ where: { userId: k.userId } });
      if (t?.agencyId) continue;
      await db.mallSellerTag.upsert({ where: { userId: k.userId }, create: { userId: k.userId, agencyId: ag.id }, update: { agencyId: ag.id } });
      linked++;
    }
  }
  return { ok: true, partners: partners.length, created, linked };
}
