import type { CreateNotificationInput } from "@/lib/notifications";
import { buyerOrderLink } from "@/lib/buyerOrderNotify";

export function refundNotices(input: {
  id: string;
  reference: string;
  buyerId?: string | null;
  sellerId?: string | null;
  form?: boolean;
  partial?: boolean;
  amount?: number;
  status: "completed" | "rejected" | "failed" | "pending";
  reason?: string;
  eventKey: string;
}): CreateNotificationInput[] {
  const kind = input.partial ? "부분 환불" : "환불";
  const status = { completed: "완료", rejected: "요청 반려", failed: "처리 보류", pending: "처리 중" }[input.status];
  const amount = input.amount ? ` (${input.amount.toLocaleString("ko-KR")}원)` : "";
  const detail = {
    completed: "결제수단에서 환불 내역을 확인해 주세요.",
    rejected: input.reason ? `사유: ${input.reason}` : "주문 내역에서 확인해 주세요.",
    failed: "해외결제사의 환불 완료를 확인하지 못했습니다. 처리 결과를 다시 안내드릴게요.",
    pending: "해외결제사에서 처리 중입니다. 환불이 확인되면 알려드릴게요.",
  }[input.status];
  const payload = {
    title: `${kind} ${status}`,
    message: `${input.reference} ${kind}${amount} ${status}. ${detail}`,
    type: input.partial ? "partial_cancel_request" : "cancel_request",
    eventKey: input.eventKey,
  } as const;
  const notices: CreateNotificationInput[] = [];
  if (input.buyerId) notices.push({
    ...payload, userId: input.buyerId,
    linkUrl: input.form ? buyerOrderLink(input.id) : `/my/orders/${encodeURIComponent(input.id)}`,
  });
  if (input.sellerId && input.sellerId !== input.buyerId) notices.push({
    ...payload, userId: input.sellerId, linkUrl: "/seller/orders",
    message: input.status === "completed"
      ? `${input.reference} ${kind}${amount} 완료. 취소 금액은 정산 내역에 반영됩니다.`
      : payload.message,
  });
  return notices;
}
