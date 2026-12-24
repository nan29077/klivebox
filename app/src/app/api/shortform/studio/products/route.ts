// 숏폼에 연결할 수 있는 상품 찾기 — 셀러: 내 셀러샵 승인 상품·내 상품·일반상품·몰 상품 / 관리자: 몰 상품
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shortformDemo, shortformErrorResponse } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

const firstImage = (s: string | null) => {
  try {
    const v = s ? JSON.parse(s) : [];
    return Array.isArray(v) && typeof v[0] === "string" ? v[0] : null;
  } catch {
    return null;
  }
};

export async function GET(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const sp = new URL(req.url).searchParams;
    const q = (sp.get("q") ?? "").trim().slice(0, 40);
    const tab = sp.get("tab") ?? (owner.admin ? "MALL" : "SHOP");
    const nameFilter = q ? { name: { contains: q } } : {};
    let items: { kind: string; productId: string; name: string; thumbnail: string | null; price: number; note: string | null }[] = [];
    if (tab === "MALL") {
      const rows = await prisma.mallProduct
        .findMany({ where: { isActive: true, ...nameFilter }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, name: true, thumbnail: true, listPrice: true, brandName: true } })
        .catch(() => []);
      items = rows.map((r) => ({ kind: "MALL", productId: r.id, name: r.name, thumbnail: r.thumbnail, price: Number(r.listPrice), note: r.brandName }));
    } else if (owner.sellerId && tab === "DIRECT") {
      const rows = await prisma.directProduct.findMany({ where: { sellerId: owner.sellerId, isActive: true, ...nameFilter }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, name: true, images: true, price: true } });
      items = rows.map((r) => ({ kind: "DIRECT", productId: r.id, name: r.name, thumbnail: firstImage(r.images), price: Number(r.price), note: "일반상품" }));
    } else if (owner.sellerId) {
      const [shop, own] = await Promise.all([
        prisma.sellerShopProduct.findMany({
          where: { sellerId: owner.sellerId, isApproved: true, isActive: true, product: { isActive: true, isLiveOnly: false, ...nameFilter } },
          orderBy: { displayOrder: "asc" },
          take: 40,
          select: { product: { select: { id: true, name: true, thumbnail: true, basePrice: true, priceModel: true } } },
        }),
        prisma.product.findMany({ where: { sellerId: owner.sellerId, isActive: true, isLiveOnly: false, ...nameFilter }, take: 20, select: { id: true, name: true, thumbnail: true, basePrice: true, priceModel: true } }),
      ]);
      const seen = new Set<string>();
      for (const p of [...shop.map((s) => s.product), ...own]) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        items.push({ kind: "PRODUCT", productId: p.id, name: p.name, thumbnail: p.thumbnail, price: Number(p.basePrice), note: String(p.priceModel) === "COMMISSION" ? "수수료 상품" : null });
      }
    }
    return NextResponse.json({ items });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
