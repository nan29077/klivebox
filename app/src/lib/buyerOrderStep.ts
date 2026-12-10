// 구매자 화면의 주문 단계 (2026-11-28) — 마이페이지 주문 현황·구매 상품 관리·배송 정보가 같은 기준을 쓴다.
// 상품 주문은 발송·배송을 Order.status 가 아니라 deliveryStatus 에 기록한다(status 는 PAID 로 남는 경우가 많다).
// 그래서 두 값을 함께 보고 단계를 정한다.
export type BuyerOrderStep = "paid" | "preparing" | "shipping" | "delivered" | "cancel" | "pending";
export const BUYER_ORDER_STEPS: { key: Exclude<BuyerOrderStep, "pending">; label: string }[] = [
  { key: "paid", label: "결제 완료" },
  { key: "preparing", label: "상품 준비" },
  { key: "shipping", label: "배송 중" },
  { key: "delivered", label: "배송 완료" },
  { key: "cancel", label: "취소·반품" },
];

export function buyerOrderStep(o: { status: string; paymentStatus?: string | null; deliveryStatus?: string | null }): BuyerOrderStep {
  const ds = o.deliveryStatus ?? null;
  if (["CANCELLED", "REFUND_REQUESTED", "REFUNDED"].includes(o.status) || ds === "CANCEL_REQUESTED" || ds === "CANCEL_COMPLETED" || ds === "CANCELLED") return "cancel";
  if (o.status === "PENDING" || (o.paymentStatus != null && o.paymentStatus !== "COMPLETED")) return "pending";
  if (o.status === "DELIVERED" || ds === "DELIVERED") return "delivered";
  if (o.status === "SHIPPING" || ds === "SHIPPED" || ds === "DELIVERING") return "shipping";
  if (o.status === "CONFIRMED" || ds === "PREPARING") return "preparing";
  return "paid";
}
