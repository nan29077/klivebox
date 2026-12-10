// K 라이브 박스 폐쇄몰 — 비율 설정(순수 모듈, 서버·클라이언트 공용)
// 모든 비율은 최고관리자가 Setting 테이블의 mall.* 키로 바꾼다. 값이 없으면 아래 기본값을 쓴다.

// 단계별 비율(2026-11-20 확정)
//  - 셀러 단계: 셀러가 데려온 회원(A)의 할인율 / 셀러가 받는 적립률  → 셀러별 지정값이 있으면 그 값이 우선
//  - 크루 단계(회원이 회원을 데려옴): 2026-11-21 철회 — 키는 예전 설정 호환용으로만 남김(계산에 쓰지 않음)
//  - 셀러 본인 구매 할인율 → 셀러별 지정값이 있으면 그 값이 우선
export const MALL_SETTING_KEYS = {
  captainDiscountRate: "mall.captainDiscountRate",
  captainCommissionRate: "mall.captainCommissionRate",
  crewDiscountRate: "mall.crewDiscountRate",
  crewPointRate: "mall.crewPointRate",
  sellerSelfDiscountRate: "mall.sellerSelfDiscountRate",
  pointExpiryDays: "mall.pointExpiryDays",
  defaultShippingFee: "mall.defaultShippingFee",
  freeShippingThreshold: "mall.freeShippingThreshold",
  minMarginRate: "mall.minMarginRate",
  // 2026-11-22 회의 결정
  crewRewardEnabled: "mall.crewRewardEnabled", // 구매자→구매자 2차 적립 스위치(기본 0 = 끔)
  influencerCommissionRate: "mall.influencerCommissionRate", // 인플루언서 기본 수익률(개인별 값 우선)
} as const;

export type MallRates = {
  /** 셀러 단계 할인율(%) — 셀러 코드·쿠폰으로 가입한 회원(A) (셀러별 지정값 우선) */
  captainDiscountRate: number;
  /** 셀러 단계 적립률(%) — 셀러가 직속 회원 구매에서 받는 수익 (셀러별 지정값 우선) */
  captainCommissionRate: number;
  /** 크루 단계 할인율(%) — 회원 초대 코드로 가입한 회원(B·C) */
  crewDiscountRate: number;
  /** 크루 단계 적립률(%) — 초대한 회원이 받는 포인트 */
  crewPointRate: number;
  /** 셀러 본인 구매 할인율(%) (셀러별 지정값 우선) */
  sellerSelfDiscountRate: number;
  /** 포인트 유효기간(일). 0 = 소멸 없음 */
  pointExpiryDays: number;
  /** 기본 배송비(원) */
  defaultShippingFee: number;
  /** 무료배송 기준 상품금액(원). 0 = 무료배송 없음 */
  freeShippingThreshold: number;
  /** 본사 최소 마진율(%) — 상품 마진이 이보다 낮으면 관리자에게 경고 */
  minMarginRate: number;
  /** 2차 추천 적립(회원이 회원을 데려옴) 사용 여부 — 0 끔(기본), 1 켬 */
  crewRewardEnabled: number;
  /** 인플루언서 기본 수익률(%) — 자기 고객 구매액 기준. 개인별 값 우선 */
  influencerCommissionRate: number;
};

export const MALL_RATE_DEFAULTS: MallRates = {
  captainDiscountRate: 10,
  captainCommissionRate: 10,
  crewDiscountRate: 10,
  crewPointRate: 5,
  sellerSelfDiscountRate: 10,
  pointExpiryDays: 0,
  defaultShippingFee: 3000,
  freeShippingThreshold: 50000,
  minMarginRate: 0,
  crewRewardEnabled: 0,
  influencerCommissionRate: 10,
};

const RATE_LIMITS: Record<keyof MallRates, [number, number]> = {
  captainDiscountRate: [0, 90],
  captainCommissionRate: [0, 90],
  crewDiscountRate: [0, 90],
  crewPointRate: [0, 90],
  sellerSelfDiscountRate: [0, 90],
  pointExpiryDays: [0, 3650],
  defaultShippingFee: [0, 1_000_000],
  freeShippingThreshold: [0, 100_000_000],
  minMarginRate: [0, 90],
  crewRewardEnabled: [0, 1],
  influencerCommissionRate: [0, 90],
};

const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return NaN;
  return Number(v);
};

/** Setting 맵에서 비율을 읽는다. 잘못된 값은 기본값으로 대체한다. */
export function parseMallRates(map: Record<string, string | undefined>): MallRates {
  const out = { ...MALL_RATE_DEFAULTS };
  for (const key of Object.keys(MALL_SETTING_KEYS) as (keyof MallRates)[]) {
    const v = num(map[MALL_SETTING_KEYS[key]]);
    const [lo, hi] = RATE_LIMITS[key];
    if (Number.isFinite(v) && v >= lo && v <= hi) out[key] = v;
  }
  return out;
}

const NEW_KEYS_2026_11_22: Partial<Record<keyof MallRates, true>> = {
  crewRewardEnabled: true,
  influencerCommissionRate: true,
};

/** 관리자 입력 검증. 문제 있으면 오류 문장 배열을 돌려준다. */
export function validateMallRates(input: Partial<Record<keyof MallRates, unknown>>): {
  rates: MallRates;
  errors: string[];
} {
  const errors: string[] = [];
  const rates = { ...MALL_RATE_DEFAULTS };
  const labels: Record<keyof MallRates, string> = {
    captainDiscountRate: "셀러 단계 할인율",
    captainCommissionRate: "셀러 단계 적립률",
    crewDiscountRate: "크루 단계 할인율",
    crewPointRate: "크루 단계 적립률",
    sellerSelfDiscountRate: "셀러 본인 구매 할인율",
    pointExpiryDays: "포인트 유효기간",
    defaultShippingFee: "기본 배송비",
    freeShippingThreshold: "무료배송 기준",
    minMarginRate: "최소 마진율",
    crewRewardEnabled: "2차 추천 적립 사용",
    influencerCommissionRate: "인플루언서 기본 수익률",
  };
  for (const key of Object.keys(MALL_SETTING_KEYS) as (keyof MallRates)[]) {
    // 예전 화면이 새 항목을 보내지 않으면 기본값을 쓴다(저장이 막히지 않게)
    if (input[key] === undefined && key in NEW_KEYS_2026_11_22) continue;
    const v = num(input[key]);
    const [lo, hi] = RATE_LIMITS[key];
    if (!Number.isFinite(v) || v < lo || v > hi) errors.push(`${labels[key]}은(는) ${lo}~${hi} 사이로 입력해 주세요.`);
    else rates[key] = Math.round(v * 100) / 100;
  }
  return { rates, errors };
}

export function ratesToSettingEntries(rates: MallRates): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(MALL_SETTING_KEYS) as (keyof MallRates)[])
    out[MALL_SETTING_KEYS[key]] = String(rates[key]);
  return out;
}

// ── 셀러별 지정 비율 ──────────────────────────
/** 셀러별로 최고관리자가 지정한 값(빈 값 = 공통값 사용) */
export type MallSellerRateOverride = {
  discountRate: number | null;
  commissionRate: number | null;
  selfDiscountRate: number | null;
  /** 몰 계정 유형(INFLUENCER) — 개인별 적립률이 없을 때 유형별 기본 수익률을 쓴다 */
  accountType?: string | null;
};

/** 계정 유형별 기본 수익률(개인별 값이 없을 때) */
export function typeDefaultCommission(rates: MallRates, accountType?: string | null): number {
  if (accountType === "INFLUENCER") return rates.influencerCommissionRate;
  return rates.captainCommissionRate;
}

/** 셀러별 지정값이 공통값보다 우선 */
export function resolveSellerRates(rates: MallRates, o?: Partial<MallSellerRateOverride> | null) {
  const pick = (v: number | null | undefined, d: number) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));
  return {
    discountRate: pick(o?.discountRate, rates.captainDiscountRate),
    commissionRate: pick(o?.commissionRate, typeDefaultCommission(rates, o?.accountType)),
    selfDiscountRate: pick(o?.selfDiscountRate, rates.sellerSelfDiscountRate),
  };
}

/** 셀러별 지정값 입력 검증: 빈 칸은 null(공통값), 숫자는 0~90 */
export function validateSellerOverride(input: Record<string, unknown>): { value: MallSellerRateOverride; errors: string[] } {
  const errors: string[] = [];
  const read = (k: keyof MallSellerRateOverride, label: string) => {
    const v = input[k];
    if (v === null || v === undefined || v === "") return null;
    const x = Number(v);
    if (!Number.isFinite(x) || x < 0 || x > 90) {
      errors.push(`${label}은(는) 0~90 사이로 입력하거나 비워 두세요.`);
      return null;
    }
    return Math.round(x * 100) / 100;
  };
  return {
    value: {
      discountRate: read("discountRate", "할인율"),
      commissionRate: read("commissionRate", "적립률"),
      selfDiscountRate: read("selfDiscountRate", "셀러 본인 구매 할인율"),
    },
    errors,
  };
}
