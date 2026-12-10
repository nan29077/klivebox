// 몰 계정·소속 구조·가입 신청·주문 귀속·테스트 계정 공용 도우미 (2026-11-22 회의 결정, 2026-11-23 소속 구조 개정)
// 계정 유형: DISTRIBUTOR(총판) · PARTNER(파트너=K 라이브 박스 중간관리자) · BUYER(바이어=K 라이브 박스 브랜드사) · INFLUENCER · SELLER
// 새 표(account_applications, mall_account_profiles, mall_order_attributions, mall_partner_rewards,
// mall_live_prices, test_accounts, mall_product_brands)가 아직 DB 에 없으면 모든 함수가 '기능 꺼짐'처럼 동작한다(기존 기능 영향 없음).
import { BRAND_ACCOUNTS_ENABLED, SELLER_NO_APPROVAL } from "@/lib/accountLabels";
import { prisma } from "@/lib/prisma";

type Db = any;

export const ACCOUNT_TYPES = ["DISTRIBUTOR", "PARTNER", "BUYER", "INFLUENCER", "SELLER"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const isAccountType = (v: unknown): v is AccountType => typeof v === "string" && (ACCOUNT_TYPES as readonly string[]).includes(v);
/** 몰 가입 신청 화면에서 고를 수 있는 유형 */
export const APPLY_TYPES = ["INFLUENCER", "BUYER"] as const;
export type ApplyType = (typeof APPLY_TYPES)[number];
export const isApplyType = (v: unknown): v is ApplyType => typeof v === "string" && (APPLY_TYPES as readonly string[]).includes(v);
/** 유형 ↔ 사용자 역할 */
export const TYPE_ROLE: Record<AccountType, string> = { DISTRIBUTOR: "NODE", PARTNER: "MIDDLE_ADMIN", BUYER: "BRAND_ADMIN", INFLUENCER: "SELLER", SELLER: "SELLER" };
/** 하위로 붙을 수 있는 위 계정 유형 */
export const ALLOWED_PARENT: Record<AccountType, AccountType[]> = {
  DISTRIBUTOR: [],
  PARTNER: ["DISTRIBUTOR", "PARTNER"], // 총판 아래 또는 파트너 아래(여러 단계), 또는 최고관리자 직속(부모 없음)
  BUYER: ["DISTRIBUTOR", "PARTNER"],
  INFLUENCER: ["DISTRIBUTOR", "PARTNER"],
  SELLER: ["DISTRIBUTOR", "PARTNER"],
};
/** 수수료를 하위에 나눠 줄 수 있는(위 계정이 될 수 있는) 유형 */
export const isUplineType = (t: unknown) => t === "DISTRIBUTOR" || t === "PARTNER";

const TABLES = [
  "account_applications",
  "mall_account_profiles",
  "mall_order_attributions",
  "mall_partner_rewards",
  "mall_live_prices",
  "test_accounts",
  "mall_product_brands",
];

let readyCache: { at: number; ok: boolean } | null = null;
/** 새 표가 모두 있는지(1분 캐시). 없으면 계정·귀속 기능을 쓰지 않는다. */
export async function accountTablesReady(): Promise<boolean> {
  const now = Date.now();
  if (readyCache && now - readyCache.at < 60_000) return readyCache.ok;
  let ok = false;
  try {
    const rows: Array<{ c: bigint | number }> = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN (${TABLES.map(() => "?").join(",")})`,
      ...TABLES,
    );
    ok = Number(rows?.[0]?.c ?? 0) === TABLES.length;
  } catch {
    // 원시 SQL 이 막힌 환경(K 브랜드몰 읽기 전용 미리보기)에서는 표마다 한 줄씩 읽어 본다
    try {
      const db = prisma as any;
      await Promise.all(
        ["accountApplication", "mallAccountProfile", "mallOrderAttribution", "mallPartnerReward", "mallLivePrice", "testAccount", "mallProductBrand"].map((m) => db[m].findFirst()),
      );
      ok = true;
    } catch {
      ok = false;
    }
  }
  readyCache = { at: now, ok };
  return ok;
}
/** 테스트에서 표를 만든 직후 바로 반영되게 */
export function resetAccountTablesCache() {
  readyCache = null;
}

export type MallAccount = {
  userId: string;
  type: AccountType;
  parentUserId: string | null;
  partnerCode: string | null;
  commissionRate: number | null;
  canApprove: boolean;
  brandBasis: "SALES" | "SUPPLY" | null;
  brandRate: number | null;
  sellerdaEnabled: boolean;
  sellerRequestedAt: Date | null;
  isTest: boolean;
};

export function toMallAccount(r: any): MallAccount | null {
  if (!r || !isAccountType(r.type)) return null;
  return {
    userId: r.userId,
    type: r.type,
    parentUserId: r.parentUserId ?? null,
    partnerCode: r.partnerCode ?? null,
    commissionRate: r.commissionRate == null ? null : Number(r.commissionRate),
    canApprove: Boolean(r.canApprove),
    brandBasis: r.brandBasis === "SALES" || r.brandBasis === "SUPPLY" ? r.brandBasis : null,
    brandRate: r.brandRate == null ? null : Number(r.brandRate),
    sellerdaEnabled: Boolean(r.sellerdaEnabled),
    sellerRequestedAt: r.sellerRequestedAt ?? null,
    isTest: Boolean(r.isTest),
  };
}

export async function getMallAccount(db: Db, userId: string | null | undefined): Promise<MallAccount | null> {
  if (!userId || !(await accountTablesReady())) return null;
  try {
    return toMallAccount(await db.mallAccountProfile.findUnique({ where: { userId } }));
  } catch {
    return null;
  }
}

/** 테스트 계정 여부(수익·정산 제외 대상 — 주문 목록·매출 합계에는 그대로 보인다) */
export async function isTestUser(db: Db, userId: string | null | undefined): Promise<boolean> {
  if (!userId || !(await accountTablesReady())) return false;
  try {
    return Boolean(await db.testAccount.findUnique({ where: { userId }, select: { userId: true } }));
  } catch {
    return false;
  }
}

export async function testUserIds(db: Db = prisma): Promise<Set<string>> {
  if (!(await accountTablesReady())) return new Set();
  try {
    const rows = await db.testAccount.findMany({ select: { userId: true } });
    return new Set(rows.map((r: { userId: string }) => r.userId));
  } catch {
    return new Set();
  }
}

export type UplineStep = { userId: string; type: AccountType; rate: number };

/**
 * userId 의 위 계정들(바로 위부터 최대 5단계). 활성 계정이고 역할이 유형과 맞을 때만 인정한다.
 * rate = 위에서 배정받은 수수료(%) — 비어 있으면 0.
 */
export async function uplineChain(db: Db, userId: string | null | undefined): Promise<UplineStep[]> {
  const out: UplineStep[] = [];
  if (!userId || !(await accountTablesReady())) return out;
  try {
    const seen = new Set<string>([userId]);
    let cur = await db.mallAccountProfile.findUnique({ where: { userId }, select: { parentUserId: true } });
    let parentId: string | null = cur?.parentUserId ?? null;
    while (parentId && out.length < 5 && !seen.has(parentId)) {
      seen.add(parentId);
      const p = toMallAccount(await db.mallAccountProfile.findUnique({ where: { userId: parentId } }));
      if (!p || !isUplineType(p.type)) break;
      const u = await db.user.findUnique({ where: { id: parentId }, select: { role: true, isActive: true } });
      if (!u || !u.isActive || u.role !== TYPE_ROLE[p.type]) break;
      out.push({ userId: parentId, type: p.type, rate: p.commissionRate ?? 0 });
      parentId = p.parentUserId;
    }
  } catch {
    /* 표 없음 */
  }
  return out;
}

/**
 * 차등 배분: 아래 계정의 비율(bottomRate)부터 위로 올라가며 "내 % − 바로 아래 %"를 가져간다(음수면 0).
 * 예) 셀러 5% · 파트너 7% · 총판 10% → 파트너 2%, 총판 3%
 */
export function spreadShares(chain: UplineStep[], bottomRate: number) {
  const shares: Array<{ userId: string; type: AccountType; level: number; rate: number; ownRate: number; sourceUserId: string | null }> = [];
  let floor = Math.max(0, bottomRate || 0);
  chain.forEach((c, i) => {
    const own = Math.max(0, c.rate);
    const spread = Math.round((own - floor) * 100) / 100;
    if (spread > 0) shares.push({ userId: c.userId, type: c.type, level: i + 1, rate: spread, ownRate: own, sourceUserId: i === 0 ? null : chain[i - 1].userId });
    floor = Math.max(floor, own);
  });
  return shares;
}

/** 셀러(캡틴) 쪽 계정 정보: 셀러·인플루언서 중 무엇인지, 바로 위 계정이 누구인지 */
export async function captainContext(
  db: Db,
  captainSellerId: string | null | undefined,
): Promise<{ captainUserId: string | null; type: "SELLER" | "INFLUENCER"; parentUserId: string | null }> {
  if (!captainSellerId) return { captainUserId: null, type: "SELLER", parentUserId: null };
  const sp = await db.sellerProfile.findUnique({ where: { id: captainSellerId }, select: { userId: true } });
  const captainUserId = sp?.userId ?? null;
  const acc = await getMallAccount(db, captainUserId);
  return { captainUserId, type: acc?.type === "INFLUENCER" ? "INFLUENCER" : "SELLER", parentUserId: acc?.parentUserId ?? null };
}

/** 셀러 계정 → 몰 계정 유형(INFLUENCER·없음). 개인별 적립률이 없을 때 유형별 기본값을 고르는 데 쓴다. */
export async function sellerAccountType(db: Db, sellerId: string | null | undefined): Promise<string | null> {
  if (!sellerId || !(await accountTablesReady())) return null;
  try {
    const sp = await db.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true } });
    const acc = await getMallAccount(db, sp?.userId);
    return acc?.type === "INFLUENCER" ? "INFLUENCER" : null;
  } catch {
    return null;
  }
}

/** 몰 상품 → 공급 바이어(브랜드사) User.id */
export async function productBrandMap(db: Db, productIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  // K 라이브 박스·K 브랜드몰은 본사가 상품을 직접(또는 API로) 등록 — 바이어(브랜드사) 줄 수익·정산 없음, 마진은 본사 공급가 기준 (2026-11-23)
  if (!BRAND_ACCOUNTS_ENABLED) return out;
  if (!productIds.length || !(await accountTablesReady())) return out;
  try {
    const rows = await db.mallProductBrand.findMany({ where: { productId: { in: productIds } } });
    for (const r of rows) out.set(r.productId, r.brandUserId);
  } catch {
    /* 표 없음 */
  }
  return out;
}

/** 몰 상품 라이브 특가 맵 */
export async function livePriceMap(db: Db, productIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!productIds.length || !(await accountTablesReady())) return out;
  try {
    const rows = await db.mallLivePrice.findMany({ where: { productId: { in: productIds } } });
    for (const r of rows) out.set(r.productId, Number(r.livePrice));
  } catch {
    /* 표 없음 */
  }
  return out;
}

/** 소속 코드(총판·파트너) — 가입 신청 때 입력하면 그 아래로 들어간다 */
export function newPartnerCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "P";
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/** 셀러 승인 전 인플루언서(User.id) — 공개 라이브 셀러 목록에서 뺀다 */
export async function influencerOnlyUserIds(db: Db = prisma): Promise<string[]> {
  // 2026-11-24 인플루언서도 셀러로 통합 — 숨길 계정 없음
  if (SELLER_NO_APPROVAL || !(await accountTablesReady())) return [];
  try {
    const rows = await db.mallAccountProfile.findMany({ where: { type: "INFLUENCER", sellerdaEnabled: false }, select: { userId: true } });
    return rows.map((r: { userId: string }) => r.userId);
  } catch {
    return [];
  }
}
