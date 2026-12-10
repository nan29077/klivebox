import type { Prisma } from "@/generated/prisma";
import { discountedUnitPrice } from "@/lib/mall/pricing";

type Db = Pick<Prisma.TransactionClient, "mallLivePrice" | "mallProductMarketPrice" | "product">;
type Item = { id: string; linkedProductId?: string | null };
export type ChannelPrices = { regular: number; live: number };

export async function channelPrices(db: Db, products: Item[]) {
  const ids = products.map(p => p.id);
  const linked = products.flatMap(p => p.linkedProductId ? [p.linkedProductId] : []);
  const [marketRows, liveRows, sourceRows] = await Promise.all([
    db.mallProductMarketPrice.findMany({ where: { productId: { in: [...ids, ...linked] } } }),
    db.mallLivePrice.findMany({ where: { productId: { in: ids } } }),
    db.product.findMany({ where: { id: { in: linked }, isActive: true, isApproved: true }, select: { id: true, basePrice: true, coupangLowestPrice: true, naverLowestPrice: true } })
  ]);
  const markets = new Map(marketRows.map(r => [r.productId, r]));
  const live = new Map(liveRows.map(r => [r.productId, Number(r.livePrice)]));
  const source = new Map(sourceRows.map(r => [r.id, r]));
  const result = new Map<string, ChannelPrices>();
  for (const p of products) {
    const linkedProduct = source.get(p.linkedProductId || "");
    if (p.linkedProductId && !linkedProduct) continue;
    const market = markets.get(p.id) ?? markets.get(p.linkedProductId || "");
    const candidates = [
      market?.coupangSource?.startsWith("PENDING_") ? 0 : Number(market?.coupangPrice ?? linkedProduct?.coupangLowestPrice),
      market?.naverSource?.startsWith("PENDING_") ? 0 : Number(market?.naverPrice ?? linkedProduct?.naverLowestPrice)
    ].filter(n => Number.isSafeInteger(n) && n > 0);
    const livePrice = live.get(p.id) ?? Number(linkedProduct?.basePrice);
    if (candidates.length && livePrice > 0) result.set(p.id, { regular: Math.min(...candidates), live: livePrice });
  }
  return result;
}

export function channelUnitPrice(tiers: ChannelPrices | undefined, rate: number, invited: boolean, extra = 0) {
  if (!tiers) return null;
  const regular = tiers.regular + extra;
  const member = discountedUnitPrice(regular, rate);
  if (tiers.live + extra >= member || member >= regular) return null;
  return invited ? member : regular;
}
