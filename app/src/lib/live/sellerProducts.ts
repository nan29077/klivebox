import { prisma } from "@/lib/prisma";
import { liveProductProblemList } from "@/lib/productAccess";

export async function sellerLiveProducts(sellerId: string) {
  // 셀러가 상품관리에서 자기 샵에 추가한 상품만 노출
  // - 셀러가 직접 등록한 상품(브랜드 없음) → 내 상품 탭
  // - 브랜드/관리자 상품을 샵에 추가한 것(브랜드 있음) → K 라이브 박스 상품 탭
  const shopProducts = await prisma.sellerShopProduct.findMany({
    where: { sellerId: sellerId, isActive: true, product: { saleChannel: "LIVE" } },
    include: { product: { include: { brand: true, category: true } } },
    orderBy: { createdAt: "desc" },
  });

  const excluded = new Set((await liveProductProblemList(sellerId, shopProducts.map(sp => sp.productId))).map(p => p.id));
  return shopProducts.filter(sp => !excluded.has(sp.productId)).map(sp => ({
    id: sp.product.id,
    name: sp.product.name,
    thumbnail: sp.product.thumbnail,
    basePrice: Number(sp.product.basePrice),
    comparePrice: sp.product.comparePrice ? Number(sp.product.comparePrice) : null,
    brandName: sp.product.brand?.brandName || null,
    categoryName: sp.product.category?.name || null,
    badges: sp.product.badges,
    allowLiveCommerce: (sp.product as any).allowLiveCommerce ?? false,
    // 내 상품 탭 = 내가 직접 등록한 상품(2026-12-03 — 예전에는 브랜드 없는 관리자·파트너 상품도 섞였다)
    isOwn: sp.product.sellerId === sellerId,
    // 빠른 등록·말로 등록한 방송 전용 상품
    isLiveOnly: sp.product.isLiveOnly,
  }));
}
