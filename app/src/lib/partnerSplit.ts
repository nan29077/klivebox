// K 라이브 박스 정산 계산 — 셀러 수수료(결제 금액 기준) · 파트너 배분 · 파트너 추가 수수료 (2026-11-28)
// 계산 규칙은 이 파일 하나에서만 정한다. (settlement.ts · revenue.ts · orderFee.ts 가 같이 쓴다)
//
// 1) 셀러 수수료(5% + 부가세 = 5.5%)는 모든 상품에서 '구매자가 결제한 상품 금액' 기준이다.
//    = 상품 금액 − 할인(장바구니·쿠폰 등), 배송비 제외. 주문의 할인은 상품 금액 비율대로 나눠 붙인다.
//    (K 라이브 박스는 공급가 상품에 '(판매가 − 공급가) × 수수료'를 쓰지만 K 라이브 박스는 결제 금액 기준 — accountLabels.SELLER_FEE_ON_PAID_AMOUNT)
// 2) 파트너 소속 셀러가 팔면, 셀러 몫이 될 금액(공급가 상품: 판매가 − 공급가 / 수수료 상품: 판매가 × 셀러 수수료율)을
//    파트너가 정한 비율로 파트너·셀러가 나눈다. 셀러 수수료는 셀러 몫에서 뺀다.
//    - 파트너가 직접 소싱한 상품(SOURCED): 공급가(원가)는 파트너가 받는다. 추가 수수료 없음.
//    - K 라이브 박스(본사) 공급 상품(SUPPLIED): 공급가는 공급사. K 라이브 박스가 파트너에게 추가 수수료(공통 3%, 파트너별 값 우선)를 준다.
//      추가 수수료 기준은 최고관리자가 고른다: 판매가(=결제한 상품 금액) / 공급가.
// 3) 셀러 몫이 수수료보다 작으면 셀러 정산은 0원, 모자란 금액은 파트너 몫에서 뺀다(그래도 모자라면 K 라이브 박스 부담).
// 4) 적용 시점: 최고관리자가 '오픈하고 고정하기'를 누르기 전에는 모든 주문을 지금 설정으로 계산한다(소급).
//    누른 뒤에는 주문 시점 값(소속 파트너·비율·추가 수수료)을 기록해 두고 그 값으로 계산한다.
// 새 표가 없으면(SQL 실행 전) 기본값(파트너 몫 0%, 추가 수수료 3% 판매가 기준)으로 계산하고 저장만 막는다.
// 서버 전용.
import { createTableCheck } from "@/lib/tableReady";
import { prisma } from "@/lib/prisma";
import { PARTNER_ENABLED, PARTNER_PRODUCTS_PRIVATE, SELLER_FEE_ON_PAID_AMOUNT } from "@/lib/accountLabels";

type Db = any;

/** K 라이브 박스에서만 켜진다 */
export const PARTNER_SPLIT_ENABLED = PARTNER_ENABLED && PARTNER_PRODUCTS_PRIVATE;
export const FEE_ON_PAID = SELLER_FEE_ON_PAID_AMOUNT;
export const DEFAULT_PARTNER_RATE = 0;
export const DEFAULT_BONUS_RATE = 3;
export type BonusBase = "SALE" | "SUPPLY";
export const DEFAULT_BONUS_BASE: BonusBase = "SALE";
export const BONUS_BASE_LABEL: Record<BonusBase, string> = { SALE: "판매가 기준", SUPPLY: "공급가 기준" };
export const PARTNER_SPLIT_LOCK_KEY = "klivebox.partnerSplitLockedAt";
export const BONUS_RATE_KEY = "klivebox.partnerBonusRate";
export const BONUS_BASE_KEY = "klivebox.partnerBonusBase";
// 2026-11-28 K 라이브 박스·본사는 다른 사업자. 본사가 공급한 상품이 팔리면 본사가 K 라이브 박스에 판매금액(결제한 상품 금액)의 N%를 낸다.
//  율은 최고관리자 › 수수료 설정(lib/feeSettings.ts, 카테고리별·기본 3%)에서 정한다.
//  파트너 추가 수수료·에이전시 수수료도 본사가 낸다(K 라이브 박스가 대신 지급하고 본사 정산에서 뺀다). 파트너 직접 소싱 상품·셀러 직접 상품에는 붙지 않는다.
export const DEFAULT_HQ_FEE_RATE = 3;

const r2 = (n: number) => Math.round(n * 100) / 100;
const toBase = (v: unknown): BonusBase | null => (v === "SALE" || v === "SUPPLY" ? v : null);

/** 0~100 사이 % 로 정리(소수 둘째 자리까지). 숫자가 아니면 null */
export function parseRate(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[%\s,]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return r2(n);
}

// ───── 한 주문 상품 계산 ─────
export type PartnerKind = "SOURCED" | "SUPPLIED";
export type ItemType = "direct" | "supply" | "commission";

export type ItemCalc = {
  type: ItemType;
  sale: number; // 상품 금액(판매가 × 수량)
  payBase: number; // 결제한 상품 금액(할인 뒤, 배송비 제외) — 셀러 수수료 기준
  supply: number; // 공급자 몫(공급가 합계 / 수수료 상품은 판매가 − 셀러 몫)
  pool: number; // 셀러 몫이 될 금액(나누기 전)
  feeRate: number; // 셀러 수수료율 %(부가세 전, 예 5)
  fee: number; // 셀러 수수료(부가세 포함)
  sellerShare: number; // 나눈 뒤 셀러 몫(수수료 전)
  sellerNet: number; // 셀러가 받는 돈(수수료 뒤). 배분 상품은 0원 하한
  // 파트너 배분(있을 때만)
  partnerId: string | null;
  kind: PartnerKind | null;
  partnerRate: number; // 파트너 몫 %
  partnerShare: number; // 파트너 몫(부족분 차감 뒤)
  shortfall: number; // 셀러 몫이 수수료보다 모자란 금액
  shortfallFromPartner: number; // 그중 파트너 몫에서 뺀 금액
  bonusRate: number;
  bonusBase: BonusBase;
  bonus: number; // 본사가 파트너에게 주는 추가 수수료(SUPPLIED 만, K 라이브 박스가 대신 지급 → 본사 정산에서 뺌)
  partnerTotal: number; // 파트너가 받는 돈 = (SOURCED: 원가 +) 파트너 몫 + 추가 수수료
  // 본사(공급 사업자) — 2026-11-28
  hq: boolean; // 본사가 공급한 상품인지(셀러 직접 상품·파트너 직접 소싱 상품은 아님)
  hqRate: number; // 본사 → K 라이브 박스 수수료율 %
  hqFee: number; // 본사가 K 라이브 박스에 내는 수수료 = 결제한 상품 금액 × 율
};

export type SplitRates = { partnerRate: number; bonusRate: number; bonusBase: BonusBase; source: "ORDER" | "SELLER" | "PARTNER" | "DEFAULT" };

/** 숫자 계산만(입력은 모두 정해진 값). 합계: 공급 + 파트너 + 셀러 + K 라이브 박스(수수료 − 파트너 부담분 − 추가 수수료) = 상품 금액 − 할인 */
export function calcItem(opts: {
  type: ItemType;
  sale: number;
  payBase: number;
  supply: number;
  pool: number;
  feeRate: number;
  partnerId?: string | null;
  kind?: PartnerKind | null;
  rates?: SplitRates | null;
  hq?: boolean;
  hqRate?: number;
}): ItemCalc {
  const sale = Math.round(opts.sale);
  const payBase = Math.max(0, Math.round(opts.payBase));
  const pool = Math.max(0, Math.round(opts.pool));
  const supply = Math.max(0, Math.round(opts.supply));
  const feeRate = Number(opts.feeRate) || 0;
  const fee = Math.round((payBase * feeRate * 1.1) / 100);
  const kind = opts.partnerId && opts.kind ? opts.kind : null;
  const rates = kind ? opts.rates ?? null : null;
  const partnerRate = rates ? rates.partnerRate : 0;
  const bonusRate = rates ? rates.bonusRate : 0;
  const bonusBase = rates ? rates.bonusBase : DEFAULT_BONUS_BASE;
  let partnerShare = kind ? Math.round((pool * partnerRate) / 100) : 0;
  const sellerShare = pool - partnerShare;
  let sellerNet = sellerShare - fee;
  let shortfall = 0;
  let shortfallFromPartner = 0;
  if (kind && sellerNet < 0) {
    // 셀러 정산은 0원 밑으로 내려가지 않고, 모자란 금액은 파트너 몫에서 뺀다
    shortfall = -sellerNet;
    shortfallFromPartner = Math.min(shortfall, partnerShare);
    partnerShare -= shortfallFromPartner;
    sellerNet = 0;
  }
  const bonus = kind === "SUPPLIED" && opts.type !== "direct" ? Math.round(((bonusBase === "SUPPLY" ? supply : payBase) * bonusRate) / 100) : 0;
  const partnerTotal = kind ? (kind === "SOURCED" ? supply : 0) + partnerShare + bonus : 0;
  const hq = !!opts.hq && opts.type !== "direct" && kind !== "SOURCED";
  const hqRate = hq ? Number(opts.hqRate) || 0 : 0;
  const hqFee = hq ? Math.round((payBase * hqRate) / 100) : 0;
  return {
    type: opts.type,
    sale,
    payBase,
    supply,
    pool,
    feeRate,
    fee,
    sellerShare,
    sellerNet,
    partnerId: kind ? opts.partnerId ?? null : null,
    kind,
    partnerRate,
    partnerShare,
    shortfall,
    shortfallFromPartner,
    bonusRate,
    bonusBase,
    bonus,
    partnerTotal,
    hq,
    hqRate,
    hqFee,
  };
}

// ───── 주문 상품 → 계산 입력 (settlement.ts 의 스냅샷 우선 규칙과 같다) ─────
export type CalcItemInput = {
  id?: string;
  productId: string;
  quantity: number;
  totalPrice: unknown;
  supplyPriceSnap?: unknown;
  priceModelSnap?: string | null;
  productCommissionRateSnap?: unknown;
  sellerFeeRateSnap?: unknown;
  isSellerProductSnap?: boolean | null;
  recipientRole?: string | null;
  recipientId?: string | null;
};
export type CalcProduct = { supplyPrice?: unknown; priceModel?: unknown; commissionRate?: unknown; sellerId?: string | null; middleAdminId?: string | null } | null | undefined;

const num = (v: unknown) => (v == null ? null : Number(v));

/** 상품 유형·공급가·셀러 몫. 스냅샷도 상품도 없으면 null(정산 0원 — 기존 동작) */
export function itemBasics(it: CalcItemInput, live: CalcProduct, orderSellerId: string | null | undefined, fallbackFeeRate: number) {
  const hasSnap = it.sellerFeeRateSnap != null && it.isSellerProductSnap != null;
  if (!hasSnap && !live) return null;
  const supplyPrice = hasSnap ? num(it.supplyPriceSnap) : num(live?.supplyPrice);
  const priceModel = hasSnap ? it.priceModelSnap ?? "SUPPLY" : String(live?.priceModel ?? "SUPPLY");
  const commRate = hasSnap ? num(it.productCommissionRateSnap) : num(live?.commissionRate);
  const isSellerProduct = hasSnap ? it.isSellerProductSnap === true : !!live?.sellerId && live?.sellerId === orderSellerId;
  const feeRate = hasSnap ? Number(it.sellerFeeRateSnap) : fallbackFeeRate;
  const sale = Number(it.totalPrice) || 0;
  let type: ItemType;
  let pool: number;
  let supply: number;
  if (isSellerProduct) {
    type = "direct";
    pool = sale;
    supply = 0;
  } else if (priceModel === "COMMISSION" && commRate != null) {
    type = "commission";
    pool = sale * (commRate / 100);
    supply = sale - pool;
  } else {
    type = "supply";
    supply = (supplyPrice ?? 0) * it.quantity;
    pool = Math.max(0, sale - supply);
  }
  return { type, sale, supply, pool, feeRate };
}

/** 파트너가 직접 소싱한 상품이면 그 파트너 id (주문 시점 기록 우선, 없으면 지금 상품 정보) */
export function sourcedPartnerOf(it: CalcItemInput, live: CalcProduct): string | null {
  if (!PARTNER_SPLIT_ENABLED) return null;
  if (it.recipientRole) {
    if (it.recipientRole !== "MIDDLE_ADMIN" || !it.recipientId || it.isSellerProductSnap === true) return null;
    return it.recipientId;
  }
  if (it.isSellerProductSnap != null) return null; // 기록은 있는데 수취인이 없음 = 최고관리자(K 라이브 박스) 등록 상품
  if (!live?.middleAdminId || live.sellerId) return null;
  return live.middleAdminId;
}

// ───── 표 준비 여부 · 고정 시점 · 공통값 ─────
const splitTables = createTableCheck(async () => {
  const db = prisma as Db;
  if (!db.kliveboxPartnerSplit || !db.kliveboxPartnerSellerSplit || !db.kliveboxOrderItemSplit) return false;
  await Promise.all([
    db.kliveboxPartnerSplit.findFirst({ select: { middleAdminId: true } }),
    db.kliveboxPartnerSellerSplit.findFirst({ select: { sellerId: true } }),
    db.kliveboxOrderItemSplit.findFirst({ select: { orderItemId: true } }),
  ]);
  return true;
});
export async function partnerSplitReady(): Promise<boolean> {
  return PARTNER_SPLIT_ENABLED && splitTables();
}
export function resetPartnerSplitReadyCache() {
  splitTables.reset();
}

async function settingValues(keys: string[], db: Db = prisma): Promise<Record<string, string>> {
  const rows = await db.setting.findMany({ where: { key: { in: keys } } });
  return Object.fromEntries(rows.map((r: any) => [r.key, r.value]));
}

export async function getPartnerSplitLockedAt(db: Db = prisma): Promise<Date | null> {
  if (!PARTNER_SPLIT_ENABLED) return null;
  const v = (await settingValues([PARTNER_SPLIT_LOCK_KEY], db))[PARTNER_SPLIT_LOCK_KEY];
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 추가 수수료 공통값(최고관리자). 없으면 3% · 판매가 기준 */
export async function getBonusDefaults(db: Db = prisma): Promise<{ bonusRate: number; bonusBase: BonusBase }> {
  const m = await settingValues([BONUS_RATE_KEY, BONUS_BASE_KEY], db);
  return { bonusRate: parseRate(m[BONUS_RATE_KEY]) ?? DEFAULT_BONUS_RATE, bonusBase: toBase(m[BONUS_BASE_KEY]) ?? DEFAULT_BONUS_BASE };
}

// ───── 비율 장부 (한 번에 읽어서 주문 상품마다 찾아 쓴다) ─────
type PartnerRow = { partnerRate: number; bonusRate: number | null; bonusBase: BonusBase | null };
type Snap = { middleAdminId: string; kind: PartnerKind; partnerRate: number; bonusRate: number; bonusBase: BonusBase };

export class SplitRateBook {
  constructor(
    private partners: Map<string, PartnerRow>,
    private sellerRates: Map<string, { middleAdminId: string; partnerRate: number }>,
    private sellerPartner: Map<string, string | null>, // 셀러 → 지금 소속 파트너
    private snaps: Map<string, Snap>,
    private bonusDefault: { bonusRate: number; bonusBase: BonusBase },
    readonly locked: boolean,
    readonly hqRate: number = DEFAULT_HQ_FEE_RATE,
    private channelPartner: Map<string, string> = new Map(), // 파트너 채널 방송실(숨은 셀러) → 파트너
  ) {}

  /** 지금 설정 기준 비율(주문 기록 무시) */
  current(middleAdminId: string, sellerId: string | null | undefined): SplitRates {
    const p = this.partners.get(middleAdminId);
    const bonusRate = p?.bonusRate ?? this.bonusDefault.bonusRate;
    const bonusBase = p?.bonusBase ?? this.bonusDefault.bonusBase;
    const s = sellerId ? this.sellerRates.get(sellerId) : undefined;
    if (s && s.middleAdminId === middleAdminId) return { partnerRate: s.partnerRate, bonusRate, bonusBase, source: "SELLER" };
    if (p) return { partnerRate: p.partnerRate, bonusRate, bonusBase, source: "PARTNER" };
    return { partnerRate: DEFAULT_PARTNER_RATE, bonusRate, bonusBase, source: "DEFAULT" };
  }

  /** 파트너 채널 방송실에서 바로 등록한 상품의 비율 */
  channelRates(): SplitRates {
    return { partnerRate: 100, bonusRate: 0, bonusBase: this.bonusDefault.bonusBase, source: "SELLER" };
  }

  sellerPartnerOf(sellerId: string | null | undefined): string | null {
    return sellerId ? this.sellerPartner.get(sellerId) ?? null : null;
  }

  /** 파트너 채널 방송실이면 그 파트너 id */
  channelPartnerOf(sellerId: string | null | undefined): string | null {
    return sellerId ? this.channelPartner.get(sellerId) ?? null : null;
  }

  /**
   * 이 주문 상품의 파트너 배분: 고정 이후에는 주문 시점 기록만 사용하고, 고정 전에는
   * 직접 소싱 상품 → 그 파트너 / 그 밖의 공급 상품 → 판매 셀러의 지금 소속 파트너.
   * 셀러 직접 등록 상품은 배분하지 않는다. 다만 파트너 채널 방송실에서 바로 등록한 상품(말로 등록·빠른 등록, 2026-12-24)은
   * 방송실 매출이 모두 파트너 것이므로 100% 파트너 몫으로 계산한다(추가 수수료 없음).
   */
  resolve(opts: { orderItemId?: string | null; sellerId?: string | null; sourcedPartnerId?: string | null; type: ItemType }): { partnerId: string; kind: PartnerKind; rates: SplitRates } | null {
    if (!PARTNER_SPLIT_ENABLED) return null;
    const channel = opts.type === "direct" ? this.channelPartnerOf(opts.sellerId) : null;
    if (opts.type === "direct" && !channel) return null;
    if (this.locked && opts.orderItemId) {
      const s = this.snaps.get(opts.orderItemId);
      if (!s) return null; // 고정 당시 미소속 주문은 이후 소속에도 배분하지 않는다
      return { partnerId: s.middleAdminId, kind: s.kind, rates: { partnerRate: s.partnerRate, bonusRate: s.bonusRate, bonusBase: s.bonusBase, source: "ORDER" } };
    }
    if (channel) return { partnerId: channel, kind: "SUPPLIED", rates: this.channelRates() };
    if (opts.sourcedPartnerId) {
      // 파트너 직접 소싱 상품은 그 파트너 소속 셀러만 팔 수 있다. 소속이 다르면(옮긴 경우) 배분 없이 기존처럼 계산
      const sp = this.sellerPartnerOf(opts.sellerId);
      if (sp && sp !== opts.sourcedPartnerId) return null;
      return { partnerId: opts.sourcedPartnerId, kind: "SOURCED", rates: this.current(opts.sourcedPartnerId, opts.sellerId) };
    }
    const mid = this.sellerPartnerOf(opts.sellerId);
    if (!mid) return null;
    return { partnerId: mid, kind: "SUPPLIED", rates: this.current(mid, opts.sellerId) };
  }
}

/** 필요한 파트너·셀러·주문상품만 읽는다. 표가 없으면 기본값 장부(오류 없이). */
export async function loadSplitRateBook(
  opts: { middleAdminIds?: Iterable<string>; sellerIds?: Iterable<string | null | undefined>; orderItemIds?: Iterable<string | null | undefined> } = {},
  db: Db = prisma,
): Promise<SplitRateBook> {
  const partners = new Map<string, PartnerRow>();
  const sellerRates = new Map<string, { middleAdminId: string; partnerRate: number }>();
  const sellerPartner = new Map<string, string | null>();
  const snaps = new Map<string, Snap>();
  const channelPartner = new Map<string, string>();
  const clean = (it?: Iterable<string | null | undefined>) => [...new Set([...(it ?? [])].filter((x): x is string => !!x))];
  const sids = clean(opts.sellerIds);
  const oids = clean(opts.orderItemIds);
  if (!PARTNER_SPLIT_ENABLED) return new SplitRateBook(partners, sellerRates, sellerPartner, snaps, { bonusRate: DEFAULT_BONUS_RATE, bonusBase: DEFAULT_BONUS_BASE }, false, 0);
  // 셀러 소속(기존 표) — 표가 없어도 배분 판정은 한다
  if (sids.length) {
    const rows = await db.sellerProfile.findMany({ where: { id: { in: sids } }, select: { id: true, middleAdminId: true } });
    for (const r of rows) sellerPartner.set(r.id, r.middleAdminId ?? null);
    // 채널 표가 없는 설치(P2021)에서는 방송실이 없다. 그 밖의 오류는 정산이 틀어지지 않게 그대로 올린다.
    const slots = await db.kliveboxLiveChannelSlot?.findMany({ where: { sellerId: { in: sids }, hostType: "PARTNER" }, select: { sellerId: true, hostId: true } })
      .catch((e: any) => { if (e?.code === "P2021") return []; throw e; });
    for (const r of slots ?? []) channelPartner.set(r.sellerId, r.hostId);
  }
  const bonusDefault = await getBonusDefaults(db);
  const ready = await partnerSplitReady();
  const lockedAt = ready ? await getPartnerSplitLockedAt(db) : null;
  if (ready) {
    const mids = clean([...(opts.middleAdminIds ?? []), ...[...sellerPartner.values()].filter((x): x is string => !!x)]);
    const [pRows, sRows, oRows] = await Promise.all([
      mids.length ? db.kliveboxPartnerSplit.findMany({ where: { middleAdminId: { in: mids } } }) : [],
      sids.length ? db.kliveboxPartnerSellerSplit.findMany({ where: { sellerId: { in: sids } } }) : [],
      lockedAt && oids.length ? db.kliveboxOrderItemSplit.findMany({ where: { orderItemId: { in: oids } } }) : [],
    ]);
    for (const r of pRows as any[]) partners.set(r.middleAdminId, { partnerRate: Number(r.partnerRate), bonusRate: r.bonusRate == null ? null : Number(r.bonusRate), bonusBase: toBase(r.bonusBase) });
    for (const r of sRows as any[]) sellerRates.set(r.sellerId, { middleAdminId: r.middleAdminId, partnerRate: Number(r.partnerRate) });
    for (const r of oRows as any[])
      snaps.set(r.orderItemId, {
        middleAdminId: r.middleAdminId,
        kind: r.kind === "SOURCED" ? "SOURCED" : "SUPPLIED",
        partnerRate: Number(r.partnerRate),
        bonusRate: Number(r.bonusRate),
        bonusBase: toBase(r.bonusBase) ?? DEFAULT_BONUS_BASE,
      });
  }
  return new SplitRateBook(partners, sellerRates, sellerPartner, snaps, bonusDefault, !!lockedAt, DEFAULT_HQ_FEE_RATE, channelPartner);
}

// ───── 주문 하나 계산 (할인을 상품 금액 비율로 나눠 결제 금액을 만든다) ─────
export type CalcOrderInput = {
  sellerId: string | null;
  totalAmount?: unknown; // 상품 금액 합계(할인·배송비 전)
  discountAmount?: unknown; // 총 할인(장바구니 + 쿠폰 등)
  // 2026-11-28 부분취소: 환불한 비율만큼 모든 몫(셀러·파트너·공급가·수수료)을 같이 줄인다
  finalAmount?: unknown;
  shippingFee?: unknown;
  partialCancelAmount?: unknown;
  items: CalcItemInput[];
};

/** 부분취소 뒤 남은 비율(0~1). 결제한 상품 금액(배송비 제외) 기준. 정보가 없으면 1 */
export function keepRatio(o: { finalAmount?: unknown; shippingFee?: unknown; partialCancelAmount?: unknown }): number {
  const pc = Math.max(0, Number(o.partialCancelAmount) || 0);
  if (pc <= 0 || o.finalAmount == null) return 1;
  const productPaid = (Number(o.finalAmount) || 0) - (Number(o.shippingFee) || 0);
  // 앞서 낸 배송비를 뺀 주문(배송비 음수)은 결제액을 모두 돌려줬으면 남은 몫이 없다
  if (productPaid <= 0 || pc >= Number(o.finalAmount)) return 0;
  return Math.max(0, Math.min(1, (productPaid - pc) / productPaid));
}

/** 결제한 상품 금액 / 상품 금액 비율 (0~1). 할인 정보가 없으면 1 */
export function paidRatio(o: { totalAmount?: unknown; discountAmount?: unknown }): number {
  const total = Number(o.totalAmount) || 0;
  const disc = Math.max(0, Number(o.discountAmount) || 0);
  if (!FEE_ON_PAID || total <= 0) return 1;
  return Math.max(0, Math.min(1, (total - disc) / total));
}

export function calcOrderItems(
  o: CalcOrderInput,
  productOf: (productId: string) => CalcProduct,
  fallbackFeeRate: number,
  book: SplitRateBook | null,
  hqRateOf?: (productId: string) => number, // 본사 → K 라이브 박스 수수료율(카테고리별). 없으면 기본 3%
): (ItemCalc | null)[] {
  const ratio = paidRatio(o);
  // 부분취소는 K 라이브 박스 계산(장부가 있을 때)에서만 비율로 반영한다. K 라이브 박스는 기존 방식(정산에서 환불액 차감) 그대로
  const keep = book ? keepRatio(o) : 1;
  return o.items.map((it) => {
    const live = productOf(it.productId);
    const b0 = itemBasics(it, live, o.sellerId, fallbackFeeRate);
    if (!b0) return null;
    const b = keep === 1 ? b0 : { ...b0, sale: b0.sale * keep, supply: b0.supply * keep, pool: b0.pool * keep };
    // K 라이브 박스: 결제 금액 기준 수수료. (K 라이브 박스 방식이면 셀러 몫 기준)
    const payBase = FEE_ON_PAID ? b.sale * ratio : b.pool;
    const sourced = sourcedPartnerOf(it, live);
    const r = book ? book.resolve({ orderItemId: it.id, sellerId: o.sellerId, sourcedPartnerId: sourced, type: b.type }) : null;
    return calcItem({ type: b.type, sale: b.sale, payBase, supply: b.supply, pool: b.pool, feeRate: b.feeRate, partnerId: r?.partnerId, kind: r?.kind, rates: r?.rates, hq: !!book && !sourced, hqRate: book ? (hqRateOf ? hqRateOf(it.productId) : book.hqRate) : 0 });
  });
}

// ───── 주문 시점 기록 (고정 이후 새 주문) ─────
async function snapRowsForOrder(order: any, book: SplitRateBook, productOf: (id: string) => CalcProduct) {
  const out: any[] = [];
  for (const it of order.items) {
    const live = productOf(it.productId);
    const b = itemBasics(it, live, order.sellerId, 5);
    if (!b) continue;
    const channel = b.type === "direct" ? book.channelPartnerOf(order.sellerId) : null;
    if (channel) {
      const { partnerRate, bonusRate, bonusBase } = book.channelRates();
      out.push({ orderItemId: it.id, orderId: order.id, middleAdminId: channel, kind: "SUPPLIED", partnerRate, bonusRate, bonusBase });
    }
    if (b.type === "direct") continue;
    // 고정 기록을 만들 때는 '지금 설정'으로 판정한다(기존 기록 무시)
    const sourced = sourcedPartnerOf(it, live);
    let partnerId: string | null = null;
    let kind: PartnerKind | null = null;
    const sp = book.sellerPartnerOf(order.sellerId);
    if (sourced) {
      if (!sp || sp === sourced) {
        partnerId = sourced;
        kind = "SOURCED";
      }
    } else if (sp) {
      partnerId = sp;
      kind = "SUPPLIED";
    }
    if (!partnerId || !kind) continue;
    const r = book.current(partnerId, order.sellerId);
    out.push({ orderItemId: it.id, orderId: order.id, middleAdminId: partnerId, kind, partnerRate: r.partnerRate, bonusRate: r.bonusRate, bonusBase: r.bonusBase });
  }
  return out;
}

const ORDER_SNAP_SELECT = {
  id: true,
  sellerId: true,
  items: { select: { id: true, productId: true, quantity: true, totalPrice: true, supplyPriceSnap: true, priceModelSnap: true, productCommissionRateSnap: true, sellerFeeRateSnap: true, isSellerProductSnap: true, recipientRole: true, recipientId: true } },
};

/** 주문 생성 트랜잭션에서 호출한다. 고정 기록을 저장하지 못하면 주문과 함께 롤백한다. */
export async function recordOrderSplits(orderId: string, db: Db = prisma): Promise<void> {
  if (!PARTNER_SPLIT_ENABLED) return;
  const state = await db.$queryRaw`SELECT value FROM settings WHERE \`key\` = ${PARTNER_SPLIT_LOCK_KEY} LOCK IN SHARE MODE`;
  if (!state[0]?.value) return;
  await requireReady();
  const order = await db.order.findUnique({ where: { id: orderId }, select: ORDER_SNAP_SELECT });
  if (!order?.items?.length) return;
  const products = await db.product.findMany({ where: { id: { in: order.items.map((i: any) => i.productId) } }, select: { id: true, supplyPrice: true, priceModel: true, commissionRate: true, sellerId: true, middleAdminId: true } });
  const pm = new Map(products.map((p: any) => [p.id, p]));
  const book = await loadSplitRateBook({ sellerIds: [order.sellerId] }, db);
  for (const row of await snapRowsForOrder(order, book, (id) => pm.get(id) as any)) {
    await db.kliveboxOrderItemSplit.upsert({ where: { orderItemId: row.orderItemId }, create: row, update: {} });
  }
}

// ───── 설정 읽기·저장 ─────
export class PartnerSplitError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
async function requireReady() {
  if (!(await partnerSplitReady())) throw new PartnerSplitError("DB 에 배분 설정 표가 아직 없어요. 배포 안내의 추가 SQL(hq_partner_split_20261128.sql)을 먼저 실행해 주세요.", 503);
}

export type PartnerSplitSettings = {
  middleAdminId: string;
  partnerRate: number;
  bonusRate: number;
  bonusBase: BonusBase;
  sellers: { sellerId: string; shopName: string; slug: string | null; partnerRate: number | null; appliedRate: number }[];
  products: { name: string; sale: number; supply: number }[]; // 비율 저장 경고용(파트너 직접 소싱 상품)
  ready: boolean;
  lockedAt: string | null;
};

export async function getPartnerSplitSettings(middleAdminId: string, db: Db = prisma): Promise<PartnerSplitSettings> {
  const ready = await partnerSplitReady();
  // 2026-12-08 파트너 채널 방송실(배분율 100% 고정)은 셀러별 비율 목록에 넣지 않는다
  const slotIds = await import("@/lib/liveChannel").then((m) => m.channelSlotIds()).catch(() => [] as string[]);
  const sellers = await db.sellerProfile.findMany({ where: { middleAdminId, ...(slotIds.length ? { id: { notIn: slotIds } } : {}) }, select: { id: true, shopName: true, slug: true }, orderBy: { createdAt: "asc" } });
  const book = await loadSplitRateBook({ middleAdminIds: [middleAdminId], sellerIds: sellers.map((s: any) => s.id) }, db);
  const base = book.current(middleAdminId, null);
  const lockedAt = await getPartnerSplitLockedAt(db);
  const products = await db.product
    .findMany({ where: { middleAdminId, sellerId: null, isActive: true, supplyPrice: { not: null } }, select: { name: true, basePrice: true, supplyPrice: true }, take: 300, orderBy: { createdAt: "desc" } })
    .catch(() => []);
  return {
    middleAdminId,
    products: products.map((p: any) => ({ name: p.name, sale: Number(p.basePrice), supply: Number(p.supplyPrice) })),
    partnerRate: base.partnerRate,
    bonusRate: base.bonusRate,
    bonusBase: base.bonusBase,
    sellers: sellers.map((s: any) => {
      const r = book.current(middleAdminId, s.id);
      return { sellerId: s.id, shopName: s.shopName, slug: s.slug ?? null, partnerRate: r.source === "SELLER" ? r.partnerRate : null, appliedRate: r.partnerRate };
    }),
    ready,
    lockedAt: lockedAt ? lockedAt.toISOString() : null,
  };
}

/** 파트너 본인: 기본 파트너 몫 % + 소속 셀러별 % (빈 값 = 기본값 사용). 추가 수수료는 못 바꾼다. */
export async function savePartnerRates(middleAdminId: string, raw: { partnerRate?: unknown; sellers?: { sellerId?: unknown; partnerRate?: unknown }[] }, updatedBy: string | null, db: Db = prisma) {
  await requireReady();
  await db.$transaction(async (tx: Db) => {
    if (raw.partnerRate !== undefined) {
      const v = parseRate(raw.partnerRate);
      if (v === null) throw new PartnerSplitError("파트너 몫은 0~100 사이 숫자로 넣어 주세요.");
      await tx.kliveboxPartnerSplit.upsert({ where: { middleAdminId }, create: { middleAdminId, partnerRate: v, updatedBy }, update: { partnerRate: v, updatedBy } });
    }
    if (Array.isArray(raw.sellers)) {
      const ids = raw.sellers.map((s) => (typeof s?.sellerId === "string" ? s.sellerId : "")).filter(Boolean);
      // 2026-12-08 채널 방송실은 소속 셀러로 보지 않는다(배분율 100% 고정)
      const slotIds = await import("@/lib/liveChannel").then((m) => m.channelSlotIds()).catch(() => [] as string[]);
      const mine = new Set((await tx.sellerProfile.findMany({ where: { id: { in: ids }, middleAdminId, ...(slotIds.length ? { NOT: { id: { in: slotIds } } } : {}) }, select: { id: true } })).map((s: any) => s.id));
      for (const s of raw.sellers) {
        const sellerId = typeof s?.sellerId === "string" ? s.sellerId : "";
        if (!sellerId) continue;
        if (!mine.has(sellerId)) throw new PartnerSplitError("우리 소속이 아닌 셀러가 들어 있어요. 새로 고친 뒤 다시 저장해 주세요.");
        if (s.partnerRate === null || s.partnerRate === undefined || s.partnerRate === "") {
          await tx.kliveboxPartnerSellerSplit.deleteMany({ where: { sellerId } });
          continue;
        }
        const v = parseRate(s.partnerRate);
        if (v === null) throw new PartnerSplitError("셀러별 파트너 몫은 0~100 사이 숫자로 넣어 주세요.");
        await tx.kliveboxPartnerSellerSplit.upsert({ where: { sellerId }, create: { sellerId, middleAdminId, partnerRate: v }, update: { middleAdminId, partnerRate: v } });
      }
    }
  });
}

/** 최고관리자: 추가 수수료 공통값 */
export async function saveBonusDefaults(raw: { bonusRate?: unknown; bonusBase?: unknown }, db: Db = prisma) {
  const rate = parseRate(raw.bonusRate);
  if (rate === null) throw new PartnerSplitError("추가 수수료는 0~100 사이 숫자로 넣어 주세요. (없으면 0)");
  const base = toBase(raw.bonusBase);
  if (!base) throw new PartnerSplitError("기준(판매가 / 공급가)을 골라 주세요.");
  await db.$transaction(async (tx: Db) => {
    for (const [key, value] of [[BONUS_RATE_KEY, String(rate)], [BONUS_BASE_KEY, base]]) {
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
  });
}

/** 최고관리자: 파트너별 추가 수수료(비우면 공통값 사용) */
export async function savePartnerBonus(middleAdminId: string, raw: { bonusRate?: unknown; bonusBase?: unknown }, updatedBy: string | null, db: Db = prisma) {
  await requireReady();
  const exists = await db.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { id: true } });
  if (!exists) throw new PartnerSplitError("파트너를 찾을 수 없어요.", 404);
  const useCommon = raw.bonusRate === null || raw.bonusRate === undefined || raw.bonusRate === "";
  const rate = useCommon ? null : parseRate(raw.bonusRate);
  if (!useCommon && rate === null) throw new PartnerSplitError("추가 수수료는 0~100 사이 숫자로 넣어 주세요. (공통값을 쓰려면 비워 두세요)");
  const base = raw.bonusBase === null || raw.bonusBase === undefined || raw.bonusBase === "" ? null : toBase(raw.bonusBase);
  if (raw.bonusBase && !base) throw new PartnerSplitError("기준(판매가 / 공급가)을 골라 주세요.");
  await db.kliveboxPartnerSplit.upsert({
    where: { middleAdminId },
    create: { middleAdminId, partnerRate: DEFAULT_PARTNER_RATE, bonusRate: rate, bonusBase: base, updatedBy },
    update: { bonusRate: rate, bonusBase: base, updatedBy },
  });
}

/** 최고관리자 목록: 파트너별 추가 수수료·기본 몫·셀러별 지정 수 */
export async function listPartnerSplits(db: Db = prisma) {
  const partners = await db.middleAdminProfile.findMany({
    select: { id: true, name: true, companyName: true, isActive: true, _count: { select: { sellers: true } } },
    orderBy: { createdAt: "asc" },
  });
  const ids = partners.map((p: any) => p.id);
  const book = await loadSplitRateBook({ middleAdminIds: ids }, db);
  const ready = await partnerSplitReady();
  let own = new Map<string, any>();
  let custom = new Map<string, number>();
  if (ready) {
    try {
      const [rows, g] = await Promise.all([
        db.kliveboxPartnerSplit.findMany({ where: { middleAdminId: { in: ids } } }),
        db.kliveboxPartnerSellerSplit.groupBy({ by: ["middleAdminId"], _count: { _all: true }, where: { middleAdminId: { in: ids } } }),
      ]);
      own = new Map(rows.map((r: any) => [r.middleAdminId, r]));
      custom = new Map(g.map((r: any) => [r.middleAdminId, r._count._all]));
    } catch {
      /* 표시만 기본 */
    }
  }
  return partners.map((p: any) => {
    const r = book.current(p.id, null);
    const o = own.get(p.id);
    return {
      middleAdminId: p.id,
      name: p.companyName || p.name,
      isActive: p.isActive,
      sellerCount: p._count?.sellers ?? 0,
      partnerRate: r.partnerRate,
      bonusRate: r.bonusRate,
      bonusBase: r.bonusBase,
      ownBonusRate: o?.bonusRate == null ? null : Number(o.bonusRate), // null = 공통값 사용
      ownBonusBase: toBase(o?.bonusBase),
      customSellerCount: custom.get(p.id) ?? 0,
    };
  });
}

/**
 * 최고관리자 '오픈하고 고정하기': 지금까지의 파트너 관련 주문을 지금 설정으로 기록하고, 이후 주문은 주문 시점 값으로 고정한다.
 * 이미 고정돼 있으면 아무것도 하지 않는다.
 */
export async function lockPartnerSplit(updatedBy: string | null, db: Db = prisma): Promise<{ lockedAt: string; recorded: number; already: boolean }> {
  await requireReady();
  return db.$transaction(async (tx: Db) => {
    await tx.$executeRaw`INSERT INTO settings (\`key\`, value, updatedAt) VALUES (${PARTNER_SPLIT_LOCK_KEY}, '', NOW(3)) ON DUPLICATE KEY UPDATE \`key\` = VALUES(\`key\`)`;
    const existing = await getPartnerSplitLockedAt(tx);
    if (existing) return { lockedAt: existing.toISOString(), recorded: 0, already: true };
    // 파트너 소속 셀러의 주문 + 파트너 직접 소싱 상품이 든 주문
    const partnerSellers = await tx.sellerProfile.findMany({ where: { middleAdminId: { not: null } }, select: { id: true } });
    const orders = await tx.order.findMany({
      where: {
        OR: [
          ...(partnerSellers.length ? [{ sellerId: { in: partnerSellers.map((s: any) => s.id) } }] : []),
          { items: { some: { recipientRole: "MIDDLE_ADMIN" } } },
        ],
      },
      select: ORDER_SNAP_SELECT,
    });
    const productIds = [...new Set(orders.flatMap((o: any) => o.items.map((i: any) => i.productId)))];
    const products = productIds.length
      ? await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, supplyPrice: true, priceModel: true, commissionRate: true, sellerId: true, middleAdminId: true } })
      : [];
    const pm = new Map(products.map((p: any) => [p.id, p]));
    const book = await loadSplitRateBook({ sellerIds: orders.map((o: any) => o.sellerId) }, tx);
    let recorded = 0;
    for (const o of orders) {
      for (const row of await snapRowsForOrder(o, book, (id) => pm.get(id) as any)) {
        await tx.kliveboxOrderItemSplit.upsert({ where: { orderItemId: row.orderItemId }, create: row, update: row });
        recorded++;
      }
    }
    const lockedAt = new Date().toISOString();
    await tx.setting.upsert({ where: { key: PARTNER_SPLIT_LOCK_KEY }, create: { key: PARTNER_SPLIT_LOCK_KEY, value: lockedAt }, update: { value: lockedAt } });
    return { lockedAt, recorded, already: false };
  }, { timeout: 120_000 });
}
