import type { Prisma } from "@/generated/prisma";

type Db = Pick<Prisma.TransactionClient, "product" | "orderItem" | "brandSettlement">;
export type BrandSupply = { totalSales: number; orderCount: number; totalSupply: number };

/** 파트너 소속 브랜드의 누적 판매. 공급가는 주문할 때 적어 둔 값을 쓴다(나중에 공급가를 바꿔도 지난 정산이 변하지 않게) */
export async function brandSupplyTotals(db: Db, middleAdminId: string, brandIds: string[]): Promise<Map<string, BrandSupply>> {
  const totals = new Map<string, BrandSupply>();
  if (!brandIds.length) return totals;
  const products = await db.product.findMany({ where: { brandId: { in: brandIds }, middleAdminId }, select: { id: true, brandId: true, supplyPrice: true } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const items = await db.orderItem.findMany({
    where: {
      productId: { in: products.map((p) => p.id) },
      order: { paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] } },
    },
    select: { productId: true, quantity: true, price: true, supplyPriceSnap: true },
  });
  for (const item of items) {
    const product = byId.get(item.productId);
    const brandId = product?.brandId;
    if (!brandId) continue;
    const cur = totals.get(brandId) ?? { totalSales: 0, orderCount: 0, totalSupply: 0 };
    cur.totalSales += Number(item.price) * item.quantity;
    cur.totalSupply += Number(item.supplyPriceSnap ?? product.supplyPrice ?? 0) * item.quantity;
    cur.orderCount += item.quantity;
    totals.set(brandId, cur);
  }
  return totals;
}

/** 이미 만든 정산(지급 전 포함, 본사가 만든 것 포함)의 공급가 합계 */
export async function settledSupplyTotals(db: Db, brandIds: string[]): Promise<Map<string, number>> {
  if (!brandIds.length) return new Map();
  const rows = await db.brandSettlement.groupBy({ by: ["brandId"], where: { brandId: { in: brandIds } }, _sum: { totalSupply: true } });
  return new Map(rows.map((r) => [r.brandId, Number(r._sum.totalSupply ?? 0)]));
}
