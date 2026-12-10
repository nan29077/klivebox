/**
 * 결제망(PG) 구분.
 *
 * 결제를 받는 곳이 여러 곳이 되면, 취소를 어디로 보낼지 알아야 한다.
 * 주문서 하나에 어느 PG 로 결제됐는지를 남겨 두는 것이 이 값의 목적이다.
 *
 * ★ 주문서 '유형'(orderType: ACCOUNT | CARD)과는 다른 축이다.
 *   유형은 돈이 셀러 통장으로 갔는지 K 라이브 박스로 왔는지를 가르고(정산 판정),
 *   PG 구분은 K 라이브 박스로 온 돈이 어느 회사를 거쳤는지를 가른다(취소 경로).
 *   그래서 간편결제가 붙어도 orderType 은 CARD 그대로 두면 정산 로직을
 *   건드릴 필요가 없다.
 */

export const PG_PROVIDER = {
  /** 기존 카드 결제창 */
  SEEDPAY: "SEEDPAY",
  /** 헥토파이낸셜 내통장결제 */
  HECTO: "HECTO",
  /** 코엠페이먼츠 빌링키 */
  COMPAY: "COMPAY",
} as const;

export type PgProvider = (typeof PG_PROVIDER)[keyof typeof PG_PROVIDER];

export const PG_PROVIDER_VALUES: string[] = Object.values(PG_PROVIDER);

const LABELS: Record<string, string> = {
  [PG_PROVIDER.SEEDPAY]: "카드 결제창",
  [PG_PROVIDER.HECTO]: "내통장결제",
  [PG_PROVIDER.COMPAY]: "간편결제(카드)",
};

/**
 * 저장된 값을 안전한 PG 구분으로 바꾼다.
 * 값이 없는 옛 주문서는 시드페이로 본다 — 그때는 결제망이 하나뿐이었다.
 */
export function normalizePgProvider(v: unknown): PgProvider {
  const s = String(v ?? "").trim().toUpperCase();
  return (PG_PROVIDER_VALUES.includes(s) ? s : PG_PROVIDER.SEEDPAY) as PgProvider;
}

/** 화면에 보여줄 이름 */
export function pgProviderLabel(v: unknown): string {
  return LABELS[normalizePgProvider(v)] ?? "카드 결제창";
}
