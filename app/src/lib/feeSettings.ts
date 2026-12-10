// 수수료 설정 (2026-11-24 회의 반영) — 본사(최고관리자)가 정한다
//  K 라이브 박스(본 사이트, 라이브 판매)
//   - 셀러 → K 라이브 박스 플랫폼 수수료: 기존 '권한 설정 > 플랫폼 수수료'(5% + 부가세 = 5.5%, 부가세 포함) 그대로
//   - 본사 → K 라이브 박스 공급 수수료: 본사가 공급한 상품이 K 라이브 박스에서 팔리면 판매 금액의 몇 %(부가세 포함)를 K 라이브 박스에 준다.
//     카테고리별로 다르다. 뷰티(코스메틱)는 3%, 다른 카테고리는 관리자가 정한다(정하지 않으면 '미설정'으로 따로 보여 준다).
//  K 브랜드몰(몰): 매출을 따로 잡고, 본사 → K 라이브 박스 플랫폼 수수료(%)를 따로 정한다(본사 시뮬레이션 뒤 입력).
//  지급은 시스템 밖에서 하고, 여기서는 설정과 월별 금액 확인만 한다(셀러 정산 계산은 바꾸지 않는다).
// 서버 전용.
import { prisma } from "@/lib/prisma";
import { getSettingsMap, setSettings } from "@/lib/settings";
import { getPlatformFees } from "@/lib/settlement";
import { monthRange, testOrderIds } from "@/lib/agency";
import { PARTNER_ENABLED } from "@/lib/accountLabels";
import { DEFAULT_CARD_RATE, DEFAULT_PARTNER_MALL_RATE, type RewardPayer } from "@/lib/cardFee";
import { brandMallSplit, type BrandMallSplit } from "@/lib/mall/brandSplit";

/** 본사 → K 라이브 박스 수수료율 찾기(카테고리별 값 → 기본 3%). 몰은 몰 값 → 기본 3% (2026-11-28) */
export async function izbeauRateResolver(db: Db = prisma): Promise<{ rateOfCategory: (categoryId: string | null | undefined) => number; mallRate: number }> {
  try {
    const cfg = await getFeeConfig();
    const cats = await categoryFees(db, cfg);
    const m = new Map(cats.map((c) => [c.id, c.rate ?? IZBEAU_DEFAULT_RATE]));
    const other = cfg.otherRate ?? IZBEAU_DEFAULT_RATE;
    return { rateOfCategory: (id) => (id && m.has(id) ? m.get(id)! : other), mallRate: cfg.mallPlatformRate ?? IZBEAU_DEFAULT_RATE };
  } catch {
    return { rateOfCategory: () => IZBEAU_DEFAULT_RATE, mallRate: IZBEAU_DEFAULT_RATE };
  }
}

type Db = any;
const n = (v: unknown) => (v == null ? 0 : Number(v) || 0);

export class FeeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const FEE_KEYS = {
  izbeauCategoryRates: "fee.izbeau.categoryRates", // JSON { [categoryId]: % }
  izbeauOtherRate: "fee.izbeau.otherRate", // 카테고리 값이 없을 때 쓸 값(비우면 미설정)
  mallPlatformRate: "fee.mall.platformRate", // 몰 매출 × % (비우면 미정)
  // 2026-11-30 카드 결제 수수료율(K 라이브 박스·K 브랜드몰 공통), K 브랜드몰 셀러 적립금 부담, 파트너 K 브랜드몰 수수료 기본값
  cardRate: "fee.cardRate",
  mallRewardPayer: "fee.mall.rewardPayer", // IZBEAU | SELLERDA
  partnerMallRate: "fee.partner.mallRate",
} as const;
export { DEFAULT_CARD_RATE, DEFAULT_PARTNER_MALL_RATE, cardFeeOf, mallNetBase } from "@/lib/cardFee";
export type { RewardPayer } from "@/lib/cardFee";
export const BEAUTY_RATE = 3;
// 2026-11-28 본사는 K 라이브 박스를 통해 팔린 모든 판매금액의 3%를 K 라이브 박스에 낸다(기본값). 카테고리·몰 값을 따로 넣으면 그 값이 우선
export const IZBEAU_DEFAULT_RATE = 3;
/** 이름으로 뷰티(코스메틱) 카테고리를 알아본다 — 값을 따로 정하지 않았으면 3% */
export const isBeautyName = (name: string) => /뷰티|화장|코스메틱|스킨|메이크업|색조|기초|클렌징|선케어|헤어|바디|향수|네일|beauty|cosmetic|skin|makeup/i.test(name);

const rate = (v: unknown): number | null => {
  if (v === "" || v == null) return null;
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 && x <= 50 ? Math.round(x * 100) / 100 : null;
};

export type FeeConfig = {
  sellerFeeRate: number; // 셀러 플랫폼 수수료(부가세 별도 %)
  sellerFeeRateVat: number; // 부가세 포함 %
  categoryRates: Record<string, number>;
  otherRate: number | null;
  mallPlatformRate: number | null;
  cardRate: number; // 카드 결제 수수료율 %
  cardRateSet: boolean; // 직접 정한 값인지(아니면 기본값 2.86)
  mallRewardPayer: RewardPayer; // K 브랜드몰 셀러 적립금을 누가 내는지
  partnerMallRate: number; // 파트너 K 브랜드몰 수수료 기본값 %
};

export async function getFeeConfig(): Promise<FeeConfig> {
  const [m, fees] = await Promise.all([getSettingsMap().catch(() => ({}) as Record<string, string>), getPlatformFees()]);
  let categoryRates: Record<string, number> = {};
  try {
    const raw = JSON.parse(m[FEE_KEYS.izbeauCategoryRates] || "{}");
    for (const [k, v] of Object.entries(raw)) {
      const r = rate(v);
      if (r != null) categoryRates[k] = r;
    }
  } catch {
    categoryRates = {};
  }
  return {
    sellerFeeRate: fees.sellerFeeRate,
    sellerFeeRateVat: Math.round(fees.sellerFeeRate * 1.1 * 100) / 100,
    categoryRates,
    otherRate: rate(m[FEE_KEYS.izbeauOtherRate]),
    mallPlatformRate: rate(m[FEE_KEYS.mallPlatformRate]),
    cardRate: rate(m[FEE_KEYS.cardRate]) ?? DEFAULT_CARD_RATE,
    cardRateSet: rate(m[FEE_KEYS.cardRate]) != null,
    mallRewardPayer: m[FEE_KEYS.mallRewardPayer] === "SELLERDA" ? "SELLERDA" : "IZBEAU",
    partnerMallRate: rate(m[FEE_KEYS.partnerMallRate]) ?? DEFAULT_PARTNER_MALL_RATE,
  };
}

/** 카드 결제 수수료율만 빠르게 읽기(설정이 없거나 읽지 못하면 2.86) */
export async function getCardRate(): Promise<number> {
  try {
    const m = await getSettingsMap();
    return rate(m[FEE_KEYS.cardRate]) ?? DEFAULT_CARD_RATE;
  } catch {
    return DEFAULT_CARD_RATE;
  }
}

export async function saveFeeConfig(raw: { categoryRates?: Record<string, unknown>; otherRate?: unknown; mallPlatformRate?: unknown; cardRate?: unknown; mallRewardPayer?: unknown; partnerMallRate?: unknown }) {
  const out: Record<string, string> = {};
  const bad = (label: string) => {
    throw new FeeError(`${label}는 0~50% 사이 숫자로 입력해 주세요. (비우면 미설정)`);
  };
  if (raw.categoryRates) {
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.categoryRates)) {
      if (v === "" || v == null) continue;
      const r = rate(v);
      if (r == null) bad("카테고리 수수료");
      clean[String(k).slice(0, 40)] = r!;
    }
    out[FEE_KEYS.izbeauCategoryRates] = JSON.stringify(clean);
  }
  if (raw.otherRate !== undefined) {
    if (raw.otherRate !== "" && raw.otherRate != null && rate(raw.otherRate) == null) bad("기타 카테고리 수수료");
    out[FEE_KEYS.izbeauOtherRate] = raw.otherRate === "" || raw.otherRate == null ? "" : String(rate(raw.otherRate));
  }
  if (raw.mallPlatformRate !== undefined) {
    if (raw.mallPlatformRate !== "" && raw.mallPlatformRate != null && rate(raw.mallPlatformRate) == null) bad("몰 플랫폼 수수료");
    out[FEE_KEYS.mallPlatformRate] = raw.mallPlatformRate === "" || raw.mallPlatformRate == null ? "" : String(rate(raw.mallPlatformRate));
  }
  // 카드 결제 수수료율: 0~10%, 비우면 기본값(2.86%)
  if (raw.cardRate !== undefined) {
    if (raw.cardRate === "" || raw.cardRate == null) out[FEE_KEYS.cardRate] = "";
    else {
      const r = rate(raw.cardRate);
      if (r == null || r > 10) throw new FeeError("카드 결제 수수료율은 0~10% 사이 숫자로 입력해 주세요. (비우면 2.86%)");
      out[FEE_KEYS.cardRate] = String(r);
    }
  }
  if (raw.mallRewardPayer !== undefined) {
    if (raw.mallRewardPayer !== "IZBEAU" && raw.mallRewardPayer !== "SELLERDA") throw new FeeError("셀러 적립금 부담은 본사 또는 K 라이브 박스 중에서 골라 주세요.");
    out[FEE_KEYS.mallRewardPayer] = String(raw.mallRewardPayer);
  }
  if (raw.partnerMallRate !== undefined) {
    if (raw.partnerMallRate === "" || raw.partnerMallRate == null) out[FEE_KEYS.partnerMallRate] = "";
    else {
      const r = rate(raw.partnerMallRate);
      if (r == null || r > 30) throw new FeeError("파트너 K 브랜드몰 수수료는 0~30% 사이 숫자로 입력해 주세요. (비우면 2%)");
      out[FEE_KEYS.partnerMallRate] = String(r);
    }
  }
  if (Object.keys(out).length) await setSettings(out);
  return getFeeConfig();
}

export type CategoryFee = { id: string; name: string; parentId: string | null; rate: number | null; source: "SET" | "PARENT" | "BEAUTY" | "OTHER" | "DEFAULT" | "NONE" };

/** 카테고리별 적용 수수료: 직접 정한 값 → 위 카테고리 값 → (뷰티 이름이면 3%) → 기타 값 → 미설정 */
export async function categoryFees(db: Db = prisma, cfg?: FeeConfig): Promise<CategoryFee[]> {
  const c = cfg ?? (await getFeeConfig());
  const cats: { id: string; name: string; parentId: string | null }[] = await db.category.findMany({ select: { id: true, name: true, parentId: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const byId = new Map(cats.map((x) => [x.id, x]));
  const resolve = (id: string, depth = 0): { rate: number | null; source: CategoryFee["source"] } => {
    const cat = byId.get(id);
    if (!cat) return c.otherRate != null ? { rate: c.otherRate, source: "OTHER" } : { rate: IZBEAU_DEFAULT_RATE, source: "DEFAULT" };
    if (c.categoryRates[id] != null) return { rate: c.categoryRates[id], source: depth ? "PARENT" : "SET" };
    if (cat.parentId && depth < 5) {
      const up = resolve(cat.parentId, depth + 1);
      if (up.source === "SET" || up.source === "PARENT" || up.source === "BEAUTY") return { rate: up.rate, source: up.source === "BEAUTY" ? "BEAUTY" : "PARENT" };
    }
    if (isBeautyName(cat.name)) return { rate: BEAUTY_RATE, source: "BEAUTY" };
    return c.otherRate != null ? { rate: c.otherRate, source: "OTHER" } : { rate: IZBEAU_DEFAULT_RATE, source: "DEFAULT" };
  };
  return cats.map((x) => ({ ...x, ...resolve(x.id) }));
}

/**
 * 월별 본사 → K 라이브 박스 수수료(참고용).
 *  K 라이브 박스: 결제 완료 주문(취소·환불 제외)의 본사 공급 상품(셀러가 직접 올린 상품·일반상품 제외) 판매 금액 × 카테고리 수수료.
 *          부분취소·배송비는 주문 안 상품 금액 비율로 나눠 뺀다.
 *  몰: 결제된 몰 주문(취소·반품 제외)의 할인 후 상품 금액 × 몰 플랫폼 수수료.
 */
export async function feeReport(db: Db, month: string, opts: { withMain: boolean }) {
  const { from, to } = monthRange(month);
  const cfg = await getFeeConfig();
  const cats = await categoryFees(db, cfg);
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const byCat = new Map<string, { categoryId: string | null; name: string; rate: number | null; source: string; sales: number; fee: number }>();
  let mainSales = 0;
  let mainFee = 0;
  let unsetSales = 0;
  if (opts.withMain) {
    const orders = await db.order.findMany({
      where: { paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] }, paidAt: { gte: from, lt: to } },
      select: { finalAmount: true, shippingFee: true, partialCancelAmount: true, items: { select: { itemType: true, productId: true, totalPrice: true } } },
    });
    const pids = [...new Set(orders.flatMap((o: any) => o.items.filter((i: any) => i.itemType !== "DIRECT").map((i: any) => i.productId)))];
    const prods = pids.length ? await db.product.findMany({ where: { id: { in: pids } }, select: { id: true, sellerId: true, categoryId: true, middleAdminId: true } }) : [];
    const pm = new Map<string, any>(prods.map((p: any) => [p.id, p]));
    for (const o of orders) {
      const itemsTotal = o.items.reduce((a: number, i: any) => a + n(i.totalPrice), 0);
      const net = Math.max(0, n(o.finalAmount) - n(o.shippingFee) - n(o.partialCancelAmount));
      const ratio = itemsTotal > 0 ? Math.min(1, net / itemsTotal) : 0;
      for (const it of o.items) {
        if (it.itemType === "DIRECT") continue; // 셀러 일반상품
        const p = pm.get(it.productId);
        if (!p || p.sellerId) continue; // 셀러가 직접 올린 상품은 본사 공급이 아님
        if (PARTNER_ENABLED && p.middleAdminId) continue; // 파트너 직접 소싱 상품도 본사 공급이 아님(2026-11-28)
        const amt = n(it.totalPrice) * ratio;
        const cat = p.categoryId ? catMap.get(p.categoryId) : null;
        const key = cat?.id ?? "_none";
        const r = cat ? cat.rate : cfg.otherRate ?? IZBEAU_DEFAULT_RATE;
        const row = byCat.get(key) ?? { categoryId: cat?.id ?? null, name: cat?.name ?? "카테고리 없음", rate: r, source: cat?.source ?? (cfg.otherRate != null ? "OTHER" : "DEFAULT"), sales: 0, fee: 0 };
        row.sales += amt;
        if (r != null) row.fee += (amt * r) / 100;
        else unsetSales += amt;
        byCat.set(key, row);
        mainSales += amt;
      }
    }
    for (const r of byCat.values()) {
      r.sales = Math.round(r.sales);
      r.fee = Math.round(r.fee);
      mainFee += r.fee;
    }
  }
  // K 브랜드몰: 카드 결제 수수료를 뺀 금액 기준으로 나눈다(2026-11-30). 주문 당시 남긴 율 우선, 옛 주문은 판매금액 × 현재 율
  const mallRateApplied = cfg.mallPlatformRate ?? IZBEAU_DEFAULT_RATE;
  let split: BrandMallSplit | null = null;
  try {
    split = await brandMallSplit(db, { gte: from, lt: to }, { fallbackIzbeauRate: mallRateApplied });
  } catch {
    split = null;
  }
  const mallSales = split?.sales ?? 0;
  const mallFee = split?.izbeauFee ?? 0;
  return {
    month,
    config: cfg,
    main: opts.withMain ? { sales: Math.round(mainSales), fee: mainFee, unsetSales: Math.round(unsetSales), byCategory: [...byCat.values()].sort((a, b) => b.sales - a.sales) } : null,
    mall: { sales: mallSales, rate: mallRateApplied, fee: mallFee, cardFee: split?.cardFeeItem ?? 0, netBase: split?.netBase ?? 0 },
  };
}
