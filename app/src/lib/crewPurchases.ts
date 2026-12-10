// 크루(K 라이브 박스는 '팬')의 구매 합계 — 라이브 구매 / 폐쇄몰 구매 / 합계 (2026-11-23)
// - 라이브 구매: 이 셀러의 라이브·셀러샵 주문(orders) + 셀러샵 주문서 결제 완료분(social_orders)
// - 폐쇄몰 구매: 이 셀러가 캡틴이었던 동안의 폐쇄몰 주문(mall_orders.captainSellerId 가 주문 때 기록됨)
//   → 구독을 다른 셀러로 옮기면 그 뒤 주문은 새 셀러 쪽으로만 잡힌다(지난 주문은 그대로).
import type { PrismaClient } from "@/generated/prisma";

export const LIVE_PAID_STATUSES = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;
export const MALL_PAID_STATUSES = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"] as const;

export type CrewPurchase = { live: number; liveCount: number; mall: number; mallCount: number; total: number; totalCount: number };
const empty = (): CrewPurchase => ({ live: 0, liveCount: 0, mall: 0, mallCount: 0, total: 0, totalCount: 0 });

/** userIds 별 구매 합계. sellerId 를 주면 그 셀러 기준(셀러 화면), 없으면 전체(관리자) */
export async function crewPurchaseTotals(db: PrismaClient, userIds: string[], sellerId?: string | null): Promise<Map<string, CrewPurchase>> {
  const out = new Map<string, CrewPurchase>(userIds.map((u) => [u, empty()]));
  if (!userIds.length) return out;
  const [orders, forms, mall] = await Promise.all([
    db.order
      .groupBy({
        by: ["userId"],
        where: { userId: { in: userIds }, status: { in: [...LIVE_PAID_STATUSES] }, ...(sellerId ? { sellerId } : {}) },
        _sum: { finalAmount: true },
        _count: { _all: true },
      })
      .catch(() => []),
    db.socialOrder
      .groupBy({
        by: ["buyerUserId"],
        where: {
          buyerUserId: { in: userIds },
          paymentStatus: "PAID",
          OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }],
          ...(sellerId ? { sellerId } : {}),
        },
        _sum: { amount: true },
        _count: { _all: true },
      })
      .catch(() => []),
    db.mallOrder
      .groupBy({
        by: ["userId"],
        where: { userId: { in: userIds }, status: { in: [...MALL_PAID_STATUSES] }, ...(sellerId ? { captainSellerId: sellerId } : {}) },
        _sum: { finalAmount: true },
        _count: { _all: true },
      })
      .catch(() => []),
  ]);
  for (const r of orders) {
    const p = r.userId ? out.get(r.userId) : undefined;
    if (!p) continue;
    p.live += Number(r._sum.finalAmount ?? 0);
    p.liveCount += r._count._all;
  }
  for (const r of forms) {
    const p = r.buyerUserId ? out.get(r.buyerUserId) : undefined;
    if (!p) continue;
    p.live += Number(r._sum.amount ?? 0);
    p.liveCount += r._count._all;
  }
  for (const r of mall) {
    const p = out.get(r.userId);
    if (!p) continue;
    p.mall += Number(r._sum.finalAmount ?? 0);
    p.mallCount += r._count._all;
  }
  for (const p of out.values()) {
    p.live = Math.round(p.live);
    p.mall = Math.round(p.mall);
    p.total = p.live + p.mall;
    p.totalCount = p.liveCount + p.mallCount;
  }
  return out;
}
