/** 결제창으로 이동해 나중에 결과 통지를 받는 결제수단(간편계좌·알리페이·유니온페이) */
export const REDIRECT_PROVIDERS = ["ongi", "aron"];

/**
 * 결제창만 열고 아직 결제 통지가 없는 주문인지 — 구매자가 직접 그만둘 수 있다(2026-12-30).
 * 카드는 승인 요청을 시작하면 pgProvider·pgTid 가 함께 저장되므로 해당하지 않는다.
 */
export function canAbandonPayment(order: { pgProvider: string | null; pgTid: string | null; paidAt?: Date | null }) {
  return !order.pgTid && !order.paidAt && (!order.pgProvider || REDIRECT_PROVIDERS.includes(order.pgProvider));
}
