/**
 * 알리·유니온(아론) 해외결제 통화 정의 — 클라이언트에서도 쓰므로 서버 의존성(crypto·prisma) 없이 둔다.
 * 서버 로직은 lib/aron.ts
 */

export type AronCurrency = "CNY" | "USD";
export const ARON_CURRENCIES: AronCurrency[] = ["CNY", "USD"];

/** 관리자 설정: 1 단위 당 원화 */
export const ARON_RATE_KEYS: Record<AronCurrency, string> = {
  CNY: "aron.krwPerCny",
  USD: "aron.krwPerUsd",
};

/** 환율 입력 허용 범위(원) — 단위 착오를 막는다. */
export const ARON_RATE_RANGE: Record<AronCurrency, [number, number]> = {
  CNY: [50, 1000],
  USD: [500, 3000],
};

export const ARON_CURRENCY_SYMBOL: Record<AronCurrency, string> = { CNY: "¥", USD: "$" };
export const ARON_CURRENCY_LABEL: Record<AronCurrency, string> = { CNY: "위안화", USD: "달러" };

export type AronRates = Partial<Record<AronCurrency, number>>;

/** 원화 → 외화 문자열 (소수 둘째 자리 반올림) */
export function krwToForeign(krw: number, krwPerUnit: number): string {
  return (Math.round((krw / krwPerUnit) * 100) / 100).toFixed(2);
}
