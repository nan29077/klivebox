import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { netItemAmounts, paidProductOrders, productSupplyAmount } from "@/lib/productSales";

export const dynamic = "force-dynamic";

// GET: Fetch seller-by-seller sales details for a product
export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });

    const role = session.user.role;
    if (!["SUPER_ADMIN", "BRAND_ADMIN", "MIDDLE_ADMIN"].includes(role)) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const productId = searchParams.get("productId");
    if (!productId) {
      return NextResponse.json({ error: "productId는 필수입니다" }, { status: 400 });
    }

    const isBrand = role === "BRAND_ADMIN";

    // 상품 정보 조회 (판매가/공급가 — 매출 산정 기준에 사용)
    const productInfo = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, name: true, thumbnail: true, basePrice: true, supplyPrice: true, soldCount: true, brandId: true, middleAdminId: true, sellerId: true, brand: { select: { middleAdminId: true } } },
    });
    if (!productInfo) {
      return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
    }

    // Verify product ownership for brand admin
    if (isBrand) {
      const brand = await prisma.brandProfile.findUnique({ where: { userId: session.user!.id } });
      if (!brand) return NextResponse.json({ error: "브랜드 정보 없음" }, { status: 403 });
      if (productInfo.brandId !== brand.id) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    if (role === "MIDDLE_ADMIN") {
      const middle = await prisma.middleAdminProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
      const owned = middle && (productInfo.brand?.middleAdminId === middle.id ||
        (!productInfo.brandId && !productInfo.sellerId && productInfo.middleAdminId === middle.id));
      if (!owned) return NextResponse.json({ error: "소속 상품만 조회할 수 있습니다." }, { status: 403 });
    }

    // Get all sellers who sell this product (via SellerShopProduct)
    const sellerProducts = await prisma.sellerShopProduct.findMany({
      where: { productId },
      include: {
        seller: {
          select: { id: true, shopName: true, shopLogo: true, slug: true, category: true },
        },
      },
    });

    // Get orders for this product grouped by seller
    const orders = await prisma.order.findMany({
      where: {
        ...paidProductOrders,
        items: { some: { itemType: "PRODUCT", productId } },
      },
      select: {
        sellerId: true, finalAmount: true, partialCancelAmount: true, shippingFee: true,
        seller: {
          select: { id: true, shopName: true, shopLogo: true, slug: true },
        },
        items: {
          orderBy: { id: "asc" },
          select: { id: true, itemType: true, productId: true, quantity: true, totalPrice: true, supplyPriceSnap: true },
        },
      },
    });

    // Aggregate by seller
    const sellerSalesMap: Record<string, {
      sellerId: string;
      shopName: string;
      shopLogo: string | null;
      slug: string;
      totalOrders: number;
      totalQuantity: number;
      totalRevenue: number;
      isShopProduct: boolean;
    }> = {};

    // Initialize with seller products
    for (const sp of sellerProducts) {
      sellerSalesMap[sp.seller.id] = {
        sellerId: sp.seller.id,
        shopName: sp.seller.shopName,
        shopLogo: sp.seller.shopLogo,
        slug: sp.seller.slug,
        totalOrders: 0,
        totalQuantity: 0,
        totalRevenue: 0,
        isShopProduct: true,
      };
    }

    // Aggregate orders
    for (const order of orders) {
      const sellerId = order.sellerId;
      if (!sellerSalesMap[sellerId]) {
        sellerSalesMap[sellerId] = {
          sellerId,
          shopName: order.seller.shopName,
          shopLogo: order.seller.shopLogo,
          slug: order.seller.slug,
          totalOrders: 0,
          totalQuantity: 0,
          totalRevenue: 0,
          isShopProduct: false,
        };
      }
      sellerSalesMap[sellerId].totalOrders += 1;
      const net = netItemAmounts(order);
      for (const item of order.items) {
        if (item.itemType !== "PRODUCT" || item.productId !== productId) continue;
        sellerSalesMap[sellerId].totalQuantity += item.quantity;
        // 브랜드: 공급가 기준 매출 / 그 외(관리자): 실제 판매 금액
        sellerSalesMap[sellerId].totalRevenue += isBrand
          ? productSupplyAmount(item.quantity, item.supplyPriceSnap, productInfo.supplyPrice)
          : net.get(item.id)!;
      }
    }

    const sellerSales = Object.values(sellerSalesMap).sort(
      (a, b) => b.totalRevenue - a.totalRevenue
    );

    // 응답 상품 정보 — 판매가 비노출: 브랜드에는 basePrice를 내려보내지 않음
    const product = {
      id: productInfo.id,
      name: productInfo.name,
      thumbnail: productInfo.thumbnail,
      soldCount: productInfo.soldCount,
      basePrice: isBrand ? null : Number(productInfo.basePrice),
      supplyPrice: productInfo.supplyPrice != null ? Number(productInfo.supplyPrice) : null,
    };

    return NextResponse.json({
      product,
      sellerSales,
      totalSellers: sellerSales.length,
      totalOrders: sellerSales.reduce((s, x) => s + x.totalOrders, 0),
      totalRevenue: sellerSales.reduce((s, x) => s + x.totalRevenue, 0),
    });
  } catch (error) {
    console.error("Product sales fetch error:", error);
    return NextResponse.json({ error: "판매내역 조회 실패" }, { status: 500 });
  }
}
