// 주문 직렬화(서버 → 화면)
const n = (v: unknown) => Number(v ?? 0);

export const MALL_ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING: "결제 대기",
  PAID: "결제 완료",
  PREPARING: "상품 준비중",
  SHIPPING: "배송중",
  DELIVERED: "배송 완료",
  CONFIRMED: "구매 확정",
  CANCELLED: "취소",
  RETURNED: "반품",
};

export const MALL_CS_TYPE_LABEL: Record<string, string> = { INQUIRY: "문의", CANCEL: "취소", RETURN: "반품", EXCHANGE: "교환" };
export const MALL_CS_STATUS_LABEL: Record<string, string> = { RECEIVED: "접수", REQUESTED: "본사 요청", DONE: "처리 완료", REJECTED: "반려" };
export const GROUP_ORDER_LABEL = "공동구매";
export const MALL_ENTRY_LABEL: Record<string, string> = { SELLER: "셀러 크루", CREW: "초대 크루(철회)", SELF: "셀러 본인", NONE: "일반" };

type OrderLike = {
  id: string; orderNumber: string; status: string; userId: string;
  listAmount: unknown; discountRate: unknown; discountAmount: unknown; itemAmount: unknown;
  pointUsed: unknown; shippingFee: unknown; finalAmount: unknown; entryType: string;
  pgTid?: string | null; payMethod: string | null; paidAt: Date | null; receiverName: string | null; receiverPhone: string | null;
  zipCode: string | null; address1: string | null; address2: string | null; memo: string | null;
  externalOrderNo: string | null; courier: string | null; trackingNo: string | null; groupSellerId?: string | null;
  createdAt: Date; confirmedAt: Date | null; cancelledAt: Date | null; deliveredAt: Date | null;
  items?: { id: string; productId: string; productName: string; optionLabel: string | null; quantity: number; unitListPrice: unknown; unitPrice: unknown; lineAmount: unknown }[];
};

export function serializeOrder(o: OrderLike) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    ...(o.status === "PENDING" && o.pgTid ? { approvalPending: true } : {}),
    statusLabel: o.status === "PENDING" && o.pgTid ? "결제 승인 확인 중" : MALL_ORDER_STATUS_LABEL[o.status] ?? o.status,
    listAmount: n(o.listAmount),
    discountRate: n(o.discountRate),
    discountAmount: n(o.discountAmount),
    itemAmount: n(o.itemAmount),
    pointUsed: n(o.pointUsed),
    shippingFee: n(o.shippingFee),
    finalAmount: n(o.finalAmount),
    entryType: o.entryType,
    /** 공동구매 몰 주문이면 true(셀러 크루 표시 대신 '공동구매'로 보여 준다) */
    isGroup: !!o.groupSellerId,
    payMethod: o.payMethod,
    paidAt: o.paidAt?.toISOString() ?? null,
    receiverName: o.receiverName,
    receiverPhone: o.receiverPhone,
    zipCode: o.zipCode,
    address1: o.address1,
    address2: o.address2,
    memo: o.memo,
    externalOrderNo: o.externalOrderNo,
    courier: o.courier,
    trackingNo: o.trackingNo,
    createdAt: o.createdAt.toISOString(),
    confirmedAt: o.confirmedAt?.toISOString() ?? null,
    cancelledAt: o.cancelledAt?.toISOString() ?? null,
    deliveredAt: o.deliveredAt?.toISOString() ?? null,
    items: (o.items ?? []).map((i) => ({
      id: i.id, productId: i.productId, productName: i.productName, optionLabel: i.optionLabel, quantity: i.quantity,
      unitListPrice: n(i.unitListPrice), unitPrice: n(i.unitPrice), lineAmount: n(i.lineAmount),
    })),
  };
}
export type MallOrderView = ReturnType<typeof serializeOrder>;
