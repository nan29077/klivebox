import type { Prisma } from "@/generated/prisma";
import { orderNetAmount } from "@/lib/shopOrderSettlement";

export const paidProductOrders = {
  paymentStatus: "COMPLETED",
  status: { notIn: ["CANCELLED", "REFUNDED"] },
} satisfies Prisma.OrderWhereInput;

export function productSupplyAmount(quantity: number, snapshot: unknown, current: unknown) {
  return quantity * Number(snapshot ?? current ?? 0);
}

// 할인·부분취소는 주문 단위로만 기록된다. 배송비 몫을 분리하고 품목 금액 비례로 원 단위 배분한다.
// 호출부의 고정된 품목 순서에서 누적액 차이를 써서 반올림한 품목의 합도 일치시킨다.
export function netItemAmounts(order: {
  finalAmount: unknown; partialCancelAmount: unknown; shippingFee: unknown;
  items: { id: string; totalPrice: unknown }[];
}) {
  const gross = order.items.reduce((sum, i) => sum + Number(i.totalPrice), 0);
  const paid = Number(order.finalAmount);
  const goods = Math.min(gross, Math.max(0, paid - Number(order.shippingFee)));
  const net = paid > 0 ? Math.round(goods * orderNetAmount(order) / paid) : 0;
  const amounts = new Map<string, number>();
  let weight = 0, allocated = 0;
  for (const item of order.items) {
    weight += Number(item.totalPrice);
    const cumulative = gross > 0 ? Math.round(net * weight / gross) : 0;
    amounts.set(item.id, cumulative - allocated);
    allocated = cumulative;
  }
  return amounts;
}
