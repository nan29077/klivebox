import { NextRequest, NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { liveProductProblemList } from "@/lib/productAccess";
import { lockLiveProducts } from "@/lib/live/productLock";
import { notifyLiveProducts } from "@/lib/live/productEvents";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

// GET: 라이브커머스용 상품 목록 (브랜드/관리자/셀러)
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const role = session.user?.role;
  
  let products: any[] = [];

  if (role === "SELLER") {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

    // 셀러가 상품관리에서 자기 샵에 추가한 상품만 노출
    // - 셀러가 직접 등록한 상품(브랜드 없음) → 내 상품 탭
    // - 브랜드/관리자 상품을 샵에 추가한 것(브랜드 있음) → K 라이브 박스 상품 탭
    const shopProducts = await prisma.sellerShopProduct.findMany({
      where: { sellerId: seller.id, isActive: true, product: { saleChannel: "LIVE" } },
      include: { product: { include: { brand: true, category: true } } },
      orderBy: { createdAt: "desc" },
    });

    const excluded = new Set((await liveProductProblemList(seller.id, shopProducts.map(sp => sp.productId))).map(p => p.id));
    products = shopProducts.filter(sp => !excluded.has(sp.productId)).map(sp => ({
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
      isOwn: sp.product.sellerId === seller.id,
    }));
  } else if (role === "BRAND_ADMIN") {
    const brand = await prisma.brandProfile.findUnique({ where: { userId: session.user!.id } });
    if (!brand) return NextResponse.json({ error: "브랜드 프로필 없음" }, { status: 404 });

    const brandProducts = await prisma.product.findMany({
      where: { brandId: brand.id, isActive: true, saleChannel: "LIVE" },
      include: { category: true },
      orderBy: { createdAt: "desc" },
    });

    products = brandProducts.map(p => ({
      id: p.id,
      name: p.name,
      thumbnail: p.thumbnail,
      basePrice: Number(p.basePrice),
      comparePrice: p.comparePrice ? Number(p.comparePrice) : null,
      brandName: brand.brandName,
      categoryName: p.category?.name || null,
      badges: p.badges,
      allowLiveCommerce: (p as any).allowLiveCommerce ?? false,
      isOwn: true,
    }));
  } else if (role === "SUPER_ADMIN") {
    const allProducts = await prisma.product.findMany({
      where: { isActive: true, saleChannel: "LIVE" },
      include: { brand: true, category: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    products = allProducts.map(p => ({
      id: p.id,
      name: p.name,
      thumbnail: p.thumbnail,
      basePrice: Number(p.basePrice),
      comparePrice: p.comparePrice ? Number(p.comparePrice) : null,
      brandName: p.brand?.brandName || null,
      categoryName: p.category?.name || null,
      badges: p.badges,
      allowLiveCommerce: (p as any).allowLiveCommerce ?? false,
      isOwn: true,
    }));
  }

  return NextResponse.json({ products });
}

// POST: 라이브커머스 상품 관리 (활성/비활성 토글)
export async function POST(req: NextRequest) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const role = session.user?.role;
  if (!["BRAND_ADMIN", "SUPER_ADMIN"].includes(role)) {
    return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  }

  const body = await req.json();
  const { action, productId } = body;

  // 라이브커머스 허용 표시는 브랜드는 자기 상품만 바꿀 수 있다 (2026-11-26)
  if (role === "BRAND_ADMIN" && (action === "toggle_live" || action === "enable_live" || action === "disable_live")) {
    const [brand, p] = await Promise.all([
      prisma.brandProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } }),
      productId ? prisma.product.findUnique({ where: { id: String(productId) }, select: { brandId: true } }) : null,
    ]);
    if (!brand || !p || p.brandId !== brand.id) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  }

  if (["enable_live", "toggle_live"].includes(action) && !(await prisma.product.count({where:{id:productId,saleChannel:"LIVE"}}))) return NextResponse.json({ error: "라이브 채널 상품만 선택할 수 있어요." }, { status: 400 });
  if (action === "toggle_live") {
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) return NextResponse.json({ error: "상품 없음" }, { status: 404 });

    // 라이브커머스 허용 토글 (allowLiveCommerce 필드 사용)
    await prisma.product.update({
      where: { id: productId },
      data: { allowLiveCommerce: !(product as any).allowLiveCommerce },
    });

    return NextResponse.json({ success: true, allowLiveCommerce: !(product as any).allowLiveCommerce });
  }

  if (action === "enable_live") {
    await prisma.product.update({
      where: { id: productId },
      data: { allowLiveCommerce: true },
    });
    return NextResponse.json({ success: true });
  }

  if (action === "disable_live") {
    await prisma.product.update({
      where: { id: productId },
      data: { allowLiveCommerce: false },
    });
    return NextResponse.json({ success: true });
  }

  // 라이브 방송에서 상품 표시/숨기기 (라이브 스트림 상품 isActive 토글)
  if (action === "toggle_display") {
    const { liveProductId } = body;
    if (!liveProductId) return NextResponse.json({ error: "liveProductId 필요" }, { status: 400 });
    
    const liveProduct = await prisma.liveStreamProduct.findUnique({ where: { id: liveProductId } });
    if (!liveProduct) return NextResponse.json({ error: "라이브 상품 없음" }, { status: 404 });
    // 브랜드는 자기 상품만 (2026-11-26)
    if (role === "BRAND_ADMIN") {
      const [brand, p] = await Promise.all([
        prisma.brandProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } }),
        prisma.product.findUnique({ where: { id: liveProduct.productId }, select: { brandId: true } }),
      ]);
      if (!brand || !p || p.brandId !== brand.id) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const liveId = liveProduct.liveStreamId;
    const result = await prisma.$transaction(async tx => {
      const live = await tx.liveStream.findUnique({ where: { id: liveId }, select: { sellerId: true } });
      if (!live || await lockLiveProducts(tx, liveId, live.sellerId) !== "LIVE") return null;
      const row = await tx.liveStreamProduct.findUnique({ where: { id: liveProductId } });
      if (!row?.isVisible) return null;
      if (!row.isActive) await tx.liveStreamProduct.updateMany({ where: { liveStreamId: liveId, isActive: true }, data: { isActive: false } });
      return tx.liveStreamProduct.update({ where: { id: liveProductId }, data: { isActive: !row.isActive } });
    }, { isolationLevel: "ReadCommitted" });
    if (!result) return NextResponse.json({ error: "진행 중인 방송의 노출 상품만 소개할 수 있어요." }, { status: 409 });
    notifyLiveProducts(liveId);
    return NextResponse.json({ success: true, isActive: result.isActive });
  }

  return NextResponse.json({ error: "알 수 없는 액션" }, { status: 400 });
}
