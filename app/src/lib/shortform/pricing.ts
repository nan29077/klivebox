// 숏폼 전용 할인 — 셀러가 정하되, 셀러 마진을 넘지 않게 상한을 계산한다.
// 정산 규칙(settlement.ts)과 같은 기준:
//   · 공급가 상품(SUPPLY, 브랜드 상품): 셀러 몫 = (판매가 − 공급가) × 수수료 차감 → 할인은 (판매가 − 공급가) 안에서만
//   · 셀러 직접 상품(일반상품·셀러 등록 상품): 셀러 몫 = 판매가 × 수수료 차감 → 셀러가 입력한 원가 아래로는 못 내림
//   · 수수료 상품(COMMISSION): 판매가가 줄면 공급자 몫도 줄어들어 셀러 마진만으로 할인할 수 없다 → 숏폼 할인 불가
export type ShortformPriceBasis =
  | { model: "SUPPLY"; price: number; supplyPrice: number }
  | { model: "SELLER_OWN"; price: number; costPrice: number | null; feeRate: number }
  | { model: "COMMISSION"; price: number }
  | { model: "MALL"; price: number };

/** 수수료 차감 배율 — settlement.ts 의 feeMultiplier 와 같은 식(부가세 포함 1.1배). */
export const feeMultiplier = (feeRate: number) => Math.max(0, 1 - (feeRate * 1.1) / 100);

/** 할인 후 판매가 — 원 단위 내림으로 셀러에게 불리하지 않게(할인액을 내림). */
export const discountedPrice = (price: number, rate: number) =>
  price - Math.floor((Math.floor(price) * Math.max(0, rate)) / 100 + 1e-9);

/**
 * 정할 수 있는 최대 할인율(%, 소수 첫째 자리 내림).
 * reason 이 있으면 할인을 아예 정할 수 없는 경우다.
 */
export function maxShortformDiscount(b: ShortformPriceBasis): { max: number; reason: string | null } {
  if (b.price <= 0) return { max: 0, reason: "판매가가 없어 할인을 정할 수 없어요." };
  const floor1 = (v: number) => Math.max(0, Math.floor(v * 10) / 10);
  switch (b.model) {
    case "SUPPLY": {
      const margin = b.price - b.supplyPrice;
      if (margin <= 0) return { max: 0, reason: "공급가와 판매가가 같아 할인할 마진이 없어요." };
      return { max: Math.min(90, floor1((margin / b.price) * 100)), reason: null };
    }
    case "SELLER_OWN": {
      if (b.costPrice == null || b.costPrice < 0) return { max: 0, reason: "원가를 입력하면 그 범위 안에서 할인할 수 있어요." };
      // 할인 후 가격 × 수수료 차감 ≥ 원가
      const mul = feeMultiplier(b.feeRate);
      if (mul <= 0) return { max: 0, reason: "수수료 설정 때문에 할인할 수 없어요." };
      const minPrice = b.costPrice / mul;
      if (minPrice >= b.price) return { max: 0, reason: "원가와 수수료를 빼면 할인할 마진이 없어요." };
      return { max: Math.min(90, floor1(((b.price - minPrice) / b.price) * 100)), reason: null };
    }
    case "COMMISSION":
      return { max: 0, reason: "수수료 상품은 판매가가 고정이라 숏폼 할인을 정할 수 없어요." };
    case "MALL":
      return { max: 0, reason: "몰 상품은 몰 회원가가 적용돼요." };
  }
}

/** 셀러가 입력한 할인율을 상한 안으로 맞춘다(소수 첫째 자리). */
export function clampShortformDiscount(rate: unknown, basis: ShortformPriceBasis): number {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const { max } = maxShortformDiscount(basis);
  return Math.min(Math.floor(n * 10) / 10, max);
}
