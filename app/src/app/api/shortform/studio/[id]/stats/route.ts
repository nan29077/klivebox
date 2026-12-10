// 숏폼 성과 — 최근 30일 일별, 상품별 클릭, 숏폼 구매
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { kstDate, loadOwnedShortForm, shortformDemo, shortformErrorResponse } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const sf = await loadOwnedShortForm(params.id, owner);
    const since = kstDate(new Date(Date.now() - 29 * 86400_000));
    const [daily, orders] = await Promise.all([
      prisma.shortFormStatDaily.findMany({ where: { shortFormId: sf.id, date: { gte: since } }, orderBy: { date: "asc" } }),
      prisma.shortFormOrder.findMany({ where: { shortFormId: sf.id }, select: { salePrice: true, quantity: true, discountRate: true, createdAt: true } }),
    ]);
    const revenue = orders.reduce((s, o) => s + Number(o.salePrice) * o.quantity, 0);
    return NextResponse.json({
      totals: {
        views: sf.viewCount, completes: sf.completeCount, watchSeconds: sf.watchSeconds, likes: sf.likeCount, clicks: sf.clickCount, orders: sf.orderCount,
        completionRate: sf.viewCount ? Math.round((sf.completeCount / sf.viewCount) * 1000) / 10 : 0,
        avgWatchSec: sf.viewCount ? Math.round((sf.watchSeconds / sf.viewCount) * 10) / 10 : 0,
        clickRate: sf.viewCount ? Math.round((sf.clickCount / sf.viewCount) * 1000) / 10 : 0,
        revenue,
      },
      daily,
      products: sf.products.map((p) => ({ itemId: p.id, kind: p.kind, productId: p.productId, clicks: p.clickCount })),
    });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
