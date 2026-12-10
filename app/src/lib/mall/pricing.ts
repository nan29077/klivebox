// K 라이브 박스 폐쇄몰 — 금액·수익 계산(순수 함수, DB 없이 테스트 가능)
// 계산 순서: 정상가 → 할인 → 포인트 → 결제
// 수익(캡틴 수익·크루 포인트)은 할인 후 상품금액 기준. 배송비 제외, 포인트 사용과 무관.
// 수익은 1단계만: 셀러 코드 회원 → 캡틴. 본인 구매는 수익 없음.
// 크루(회원이 회원을 데려오는) 초대 혜택은 2026-11-21 철회 — CREW 회원은 할인·적립 모두 없음(예전 데이터 호환용으로만 남김).
import { resolveSellerRates, type MallRates, type MallSellerRateOverride } from "./rates";

export type MallEntry = "SELLER" | "CREW" | "SELF" | "NONE";

export type MallLineInput = {
  productId: string;
  name: string;
  optionLabel?: string | null;
  quantity: number;
  unitListPrice: number; // 정상가(옵션 추가금 포함)
  unitSupply: number; // 공급가
  shippingFee?: number; // 상품별 배송비(0 = 기본 배송비 적용)
};

export type MallLine = MallLineInput & {
  unitPrice: number; // 할인 적용 단가
  lineListAmount: number;
  lineAmount: number; // 할인 후 금액
};

export type MallOrderCalc = {
  lines: MallLine[];
  discountRate: number;
  listAmount: number;
  discountAmount: number;
  itemAmount: number;
  shippingFee: number;
  pointUsed: number;
  finalAmount: number;
};

const won = (n: number) => Math.floor(n + 1e-9);

/**
 * 회원에게 실제로 적용할 할인율(주문할 때마다 현재 설정으로 계산).
 *  - SELLER(셀러가 데려온 회원): 셀러별 지정 할인율 → 없으면 셀러 단계 공통값
 *  - CREW(회원이 데려온 회원): 크루 단계 공통값
 *  - SELF(셀러 본인): 셀러별 지정 본인 구매 할인율 → 없으면 공통값
 */
export function effectiveDiscountRate(
  member: { entryType: MallEntry; benefitRevokedAt?: Date | string | null } | null | undefined,
  rates: MallRates,
  sellerOverride?: Partial<MallSellerRateOverride> | null,
): number {
  if (!member) return 0;
  // 셀러·관리자가 회원가를 해제한 회원은 정상가
  if (member.benefitRevokedAt) return 0;
  const r = resolveSellerRates(rates, sellerOverride);
  const v =
    member.entryType === "SELLER" ? r.discountRate
      : member.entryType === "SELF" ? r.selfDiscountRate
        // 2차 추천(회원이 데려온 회원) — 스위치가 켜져 있을 때만 할인
        : member.entryType === "CREW" && rates.crewRewardEnabled === 1 ? rates.crewDiscountRate
          : 0;
  return Math.max(0, Math.min(90, v));
}

/** 할인 단가: 원 단위 미만 할인은 버림(고객에게 불리하지 않게 할인액만 버림 → 단가는 올림 효과 없음) */
export function discountedUnitPrice(unitListPrice: number, rate: number): number {
  const list = won(unitListPrice);
  return list - won((list * rate) / 100);
}

export function computeShipping(lines: MallLineInput[], itemAmount: number, rates: MallRates): number {
  if (lines.length === 0) return 0;
  if (rates.freeShippingThreshold > 0 && itemAmount >= rates.freeShippingThreshold) return 0;
  const productMax = Math.max(0, ...lines.map((l) => won(l.shippingFee ?? 0)));
  return Math.max(rates.defaultShippingFee, productMax);
}

export function computeOrder(input: {
  lines: MallLineInput[];
  discountRate: number;
  pointBalance: number;
  pointRequested: number;
  rates: MallRates;
}): MallOrderCalc {
  const rate = Math.max(0, Math.min(input.discountRate, 90));
  const lines: MallLine[] = input.lines.map((l) => {
    const qty = Math.max(1, Math.floor(l.quantity));
    const unitPrice = discountedUnitPrice(l.unitListPrice, rate);
    return {
      ...l,
      quantity: qty,
      unitListPrice: won(l.unitListPrice),
      unitSupply: won(l.unitSupply),
      unitPrice,
      lineListAmount: won(l.unitListPrice) * qty,
      lineAmount: unitPrice * qty,
    };
  });
  const listAmount = lines.reduce((s, l) => s + l.lineListAmount, 0);
  const itemAmount = lines.reduce((s, l) => s + l.lineAmount, 0);
  const shippingFee = computeShipping(lines, itemAmount, input.rates);
  const payable = itemAmount + shippingFee;
  const pointUsed = Math.max(
    0,
    Math.min(won(input.pointRequested || 0), won(input.pointBalance || 0), payable),
  );
  return {
    lines,
    discountRate: rate,
    listAmount,
    discountAmount: listAmount - itemAmount,
    itemAmount,
    shippingFee,
    pointUsed,
    finalAmount: payable - pointUsed,
  };
}

export type MallRewardCalc = {
  type: "CAPTAIN_COMMISSION" | "CREW_POINT";
  beneficiaryUserId: string;
  sellerId: string | null;
  baseAmount: number;
  rate: number;
  amount: number;
};

/** 주문 1건의 수익(최대 1건). 1단계만 지급하고, 본인 구매에는 지급하지 않는다. */
export function computeRewards(input: {
  buyerUserId: string;
  entryType: MallEntry;
  captainSellerId?: string | null;
  captainUserId?: string | null;
  inviterUserId?: string | null;
  itemAmount: number;
  rates: MallRates;
  /** 주문 때 정해 둔 적립률(셀러 단계면 셀러별 지정값 반영). 없으면 현재 공통값 */
  rate?: number | null;
}): MallRewardCalc[] {
  const base = Math.max(0, won(input.itemAmount));
  if (base <= 0) return [];
  if (input.entryType === "SELLER" && input.captainUserId && input.captainUserId !== input.buyerUserId) {
    const rate = input.rate ?? input.rates.captainCommissionRate;
    const amount = won((base * rate) / 100);
    return amount > 0
      ? [{ type: "CAPTAIN_COMMISSION", beneficiaryUserId: input.captainUserId, sellerId: input.captainSellerId ?? null, baseAmount: base, rate, amount }]
      : [];
  }
  // 2차 추천 적립 — 스위치가 켜져 있고 주문 때 적립률이 정해진 경우에만(기본 꺼짐)
  if (
    input.entryType === "CREW" &&
    input.rates.crewRewardEnabled === 1 &&
    input.rate != null &&
    input.inviterUserId &&
    input.inviterUserId !== input.buyerUserId
  ) {
    const amount = won((base * input.rate) / 100);
    return amount > 0
      ? [{ type: "CREW_POINT", beneficiaryUserId: input.inviterUserId, sellerId: null, baseAmount: base, rate: input.rate, amount }]
      : [];
  }
  return [];
}

/**
 * 폐쇄몰에서 팔릴 수 있는 가장 낮은 회원가(단가). 셀러별 지정 할인율·셀러 본인 구매·2차 추천(켜져 있을 때) 중
 * 가장 큰 할인율을 정상가에 적용한다. 라이브 특가 검사에 쓴다.
 */
export function lowestMemberUnitPrice(
  listPrice: number,
  rates: MallRates,
  extremes?: { maxDiscount?: number; maxSelfDiscount?: number },
): { price: number; rate: number } {
  const rate = Math.min(
    90,
    Math.max(
      rates.captainDiscountRate,
      rates.sellerSelfDiscountRate,
      extremes?.maxDiscount ?? 0,
      extremes?.maxSelfDiscount ?? 0,
      rates.crewRewardEnabled === 1 ? rates.crewDiscountRate : 0,
    ),
  );
  return { price: discountedUnitPrice(listPrice, rate), rate };
}

/**
 * 폐쇄몰가 < 라이브 특가 검사(2026-11-22 결정: 폐쇄몰가가 라이브 특가보다 낮으면 저장을 막는다).
 * 문제가 없으면 null, 있으면 사용자에게 보여 줄 문장.
 */
export function livePriceProblem(
  name: string,
  listPrice: number,
  livePrice: number | null | undefined,
  rates: MallRates,
  extremes?: { maxDiscount?: number; maxSelfDiscount?: number },
): string | null {
  if (livePrice == null || !(Number(livePrice) > 0)) return null;
  const low = lowestMemberUnitPrice(listPrice, rates, extremes);
  if (low.price > won(livePrice)) return null;
  return `'${name}' 폐쇄몰 회원가(최대 할인 ${low.rate}% 적용 시 ${low.price.toLocaleString("ko-KR")}원)가 라이브 특가 ${won(livePrice).toLocaleString("ko-KR")}원 이하여서 판매할 수 없어요. 라이브 특가 < 폐쇄몰가 < 외부 판매가가 되도록 정상가·할인율·라이브 특가를 고쳐 주세요.`;
}

/**
 * 상품별 최악의 경우 본사 마진(원). 할인과 수익을 모두 본사가 부담하므로
 * 정상가 - 최대할인 - 최대수익 - 공급가 가 음수면 팔수록 손해다.
 * extremes: 셀러별 지정값 중 가장 큰 할인율·적립률·본인구매 할인율(없으면 공통값)
 */
export function worstCaseMargin(
  listPrice: number,
  supplyPrice: number,
  rates: MallRates,
  extremes?: { maxDiscount?: number; maxCommission?: number; maxSelfDiscount?: number },
) {
  const list = won(listPrice);
  const supply = won(supplyPrice);
  const dMax = Math.max(rates.captainDiscountRate, extremes?.maxDiscount ?? 0);
  const cMax = Math.max(rates.captainCommissionRate, extremes?.maxCommission ?? 0);
  const sMax = Math.max(rates.sellerSelfDiscountRate, extremes?.maxSelfDiscount ?? 0);
  const seller = discountedUnitPrice(list, dMax);
  const sellerCase = seller - won((seller * cMax) / 100) - supply;
  const selfCase = discountedUnitPrice(list, sMax) - supply;
  const margin = Math.min(sellerCase, selfCase, list - supply);
  const marginRate = list > 0 ? Math.round((margin / list) * 10000) / 100 : 0;
  return { margin, marginRate, warn: margin < 0 || marginRate < rates.minMarginRate };
}
