// 날짜별 매출 — 서버용 조회. 집계 규칙은 lib/dailySales.ts(순수 함수)에 있다.
// prisma 를 쓰므로 route handler / 서버 컴포넌트에서만 사용한다.

import { prisma } from "@/lib/prisma";
import {
  aggregateMonth,
  kstMonthRange,
  productSaleRecord,
  shopOrderSaleRecord,
  type MonthSales,
} from "@/lib/dailySales";

/**
 * 한 달(한국시간) 매출을 일별로 집계한다.
 * @param month    "YYYY-MM"
 * @param sellerId 셀러 한 명만 볼 때 (SellerProfile.id). 없으면 전체.
 */
export async function getMonthSales(month: string, sellerId?: string | null): Promise<MonthSales> {
  const { start, end } = kstMonthRange(month);
  const range = { gte: start, lt: end };
  // 판매 기준 시각 = 결제 시각, 없으면 생성 시각.
  // Prisma 5 + MySQL: top-level OR 를 다른 조건과 섞지 않도록 AND 안에 감싼다(기존 코드와 같은 패턴).
  const saleTimeInRange = { OR: [{ paidAt: range }, { paidAt: null, createdAt: range }] };
  const sellerFilter = sellerId ? { sellerId } : {};

  const [orders, shopOrders] = await Promise.all([
    prisma.order.findMany({
      where: { ...sellerFilter, AND: [saleTimeInRange] },
      select: {
        status: true,
        paymentStatus: true,
        finalAmount: true,
        partialCancelAmount: true,
        paymentMethod: true,
        pgProvider: true,
        pgTid: true,
        paidAt: true,
        createdAt: true,
      },
    }),
    prisma.socialOrder
      .findMany({
        where: { ...sellerFilter, AND: [saleTimeInRange] },
        select: {
          orderType: true,
          amount: true,
          partialCancelledAmount: true,
          paymentStatus: true,
          cancelStatus: true,
          pgProvider: true,
          paidAt: true,
          createdAt: true,
        } as any,
      })
      .catch((e: unknown) => {
        console.error("[dailySales] 주문서 조회 오류:", (e as Error)?.message ?? String(e));
        return [] as any[];
      }),
  ]);

  return aggregateMonth(
    [
      ...orders.map((o) => productSaleRecord(o)),
      ...(shopOrders as any[]).map((o) => shopOrderSaleRecord(o)),
    ],
    month,
  );
}

export async function getGroupMonthSales(month: string, sellerId: string): Promise<MonthSales> {
  const { start, end } = kstMonthRange(month);
  const orders = await prisma.mallOrder.findMany({
    where: { groupSellerId:sellerId, paidAt:{gte:start,lt:end} },
    select: { status:true,finalAmount:true,payMethod:true,pgProvider:true,pgTid:true,paidAt:true,createdAt:true }
  });
  return aggregateMonth(orders.map(order=>productSaleRecord({
    ...order,
    status:order.status==="RETURNED" ? "REFUNDED" : order.status,
    paymentStatus:order.status==="PENDING" ? null : "COMPLETED",
    paymentMethod:order.payMethod,
  })),month);
}
