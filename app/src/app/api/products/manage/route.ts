import { followProductVisibility } from "@/lib/mall/linkedProduct";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

// POST: Manage product actions (hide, show, delete)
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });

    const role = session.user.role;
    if (!["SUPER_ADMIN", "BRAND_ADMIN", "SELLER"].includes(role)) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const { productId, action, shopProductId } = await req.json();
    if (!productId || !action) {
      return NextResponse.json({ error: "productId와 action은 필수입니다" }, { status: 400 });
    }

    // 판매 시작/중지/일시중지 (셀러 샵 상품 단위)
    // 2026-11-26: 남의 샵 상품·남의 브랜드 상품을 바꾸거나, 셀러가 승인 전·반려된 신청을 스스로
    //             '판매 시작'(=승인)하던 문제를 막는다. 승인은 브랜드·관리자(또는 승인 주체) 몫이다.
    if (action === "startSale" || action === "stopSale" || action === "pauseSale") {
      const newActive = action === "startSale";
      const me =
        role === "SELLER"
          ? await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } })
          : null;
      const myBrand =
        role === "BRAND_ADMIN"
          ? await prisma.brandProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } })
          : null;
      if (role === "SELLER" && !me) {
        return NextResponse.json({ error: "라이브 셀러 프로필이 없습니다" }, { status: 403 });
      }
      if (role === "BRAND_ADMIN" && !myBrand) {
        return NextResponse.json({ error: "브랜드 정보가 없습니다" }, { status: 403 });
      }
      const notApprovedMsg = "아직 승인되지 않았거나 반려된 신청이라 판매를 시작할 수 없어요.";
      if (shopProductId) {
        const sp = await prisma.sellerShopProduct.findUnique({
          where: { id: String(shopProductId) },
          select: { id: true, sellerId: true, productId: true, isApproved: true, product: { select: { sellerId: true, brandId: true } } },
        });
        if (!sp || sp.productId !== productId) {
          return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
        }
        if (role === "SELLER" && sp.sellerId !== me!.id) {
          return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
        }
        if (role === "BRAND_ADMIN" && sp.product.brandId !== myBrand!.id) {
          return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
        }
        const updateData: any = { isActive: newActive };
        if (action === "startSale") {
          if (role === "SELLER") {
            const own = sp.product.sellerId === me!.id;
            if (!sp.isApproved && !own) return NextResponse.json({ error: notApprovedMsg }, { status: 400 });
            if (own) updateData.isApproved = true; // 셀러 본인 등록 상품은 승인 없이 판매
          } else if (role === "SUPER_ADMIN") {
            updateData.isApproved = true; // 최고관리자가 판매 시작 = 승인
          } else if (!sp.isApproved) {
            // 브랜드의 승인은 승인 주체 확인이 있는 '상품 신청 관리'(seller-products/review)에서 한다
            return NextResponse.json({ error: "승인 대기 신청은 상품 신청 관리에서 승인해 주세요." }, { status: 400 });
          }
        }
        await prisma.sellerShopProduct.update({
          where: { id: sp.id },
          data: updateData,
        });
      } else {
        if (role === "SELLER") {
          const rows = await prisma.sellerShopProduct.findMany({
            where: { sellerId: me!.id, productId },
            select: { id: true, isApproved: true, product: { select: { sellerId: true } } },
          });
          const targets =
            action === "startSale" ? rows.filter((r) => r.isApproved || r.product.sellerId === me!.id) : rows;
          if (rows.length > 0 && targets.length === 0) {
            return NextResponse.json({ error: notApprovedMsg }, { status: 400 });
          }
          if (targets.length > 0) {
            await prisma.sellerShopProduct.updateMany({
              where: { id: { in: targets.map((r) => r.id) } },
              data: action === "startSale" ? { isActive: true, isApproved: true } : { isActive: newActive },
            });
          }
        } else {
          if (role === "BRAND_ADMIN") {
            const p = await prisma.product.findUnique({ where: { id: productId }, select: { brandId: true } });
            if (!p || p.brandId !== myBrand!.id) {
              return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
            }
          }
          await prisma.product.update({
            where: { id: productId },
            data: { isActive: newActive },
          });
          await followProductVisibility(productId, newActive);
        }
      }
      const msgs: Record<string, string> = {
        startSale: "판매가 재시작되었습니다",
        stopSale: "판매가 중지되었습니다",
        pauseSale: "판매가 일시중지되었습니다",
      };
      return NextResponse.json({ success: true, message: msgs[action] || "처리되었습니다" });
    }

    // Verify the product exists
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { brand: true },
    });
    if (!product) {
      return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
    }

    // Check permissions
    if (role === "BRAND_ADMIN") {
      const brand = await prisma.brandProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!brand || product.brandId !== brand.id) {
        return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
      }
    }

    if (role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!seller) {
        return NextResponse.json({ error: "라이브 셀러 프로필이 없습니다" }, { status: 403 });
      }
      // For seller, check if the product is in their shop
      const shopProduct = await prisma.sellerShopProduct.findFirst({
        where: { sellerId: seller.id, productId },
      });
      if (!shopProduct) {
        return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
      }
      // 2026-11-26: 남(브랜드·관리자)이 등록한 상품은 상품 자체를 숨기거나 지우지 않는다.
      //   '삭제'는 내 샵에서만 빼고, 숨김·공개는 본인 등록 상품만 할 수 있다.
      //   (예전에는 셀러가 브랜드 상품을 삭제하면 상품과 다른 셀러 주문 내역까지 지워졌다)
      if (product.sellerId !== seller.id) {
        if (action === "delete") {
          await prisma.sellerShopProduct.deleteMany({ where: { sellerId: seller.id, productId } });
          return NextResponse.json({ success: true, message: "내 샵에서 상품을 뺐습니다" });
        }
        return NextResponse.json({ error: "본인이 등록한 상품만 바꿀 수 있어요" }, { status: 403 });
      }
    }

    switch (action) {
      case "hide":
        await prisma.product.update({
          where: { id: productId },
          data: { isActive: false },
        });
        await followProductVisibility(productId, false);
        return NextResponse.json({ success: true, message: "상품이 숨겨졌습니다" });

      case "show":
        await prisma.product.update({
          where: { id: productId },
          data: { isActive: true },
        });
        await followProductVisibility(productId, true);
        return NextResponse.json({ success: true, message: "상품이 공개되었습니다" });

      case "enableLiveCommerce":
        if (!["SUPER_ADMIN", "BRAND_ADMIN"].includes(role)) {
          return NextResponse.json({ error: "관리자/브랜드만 설정 가능합니다" }, { status: 403 });
        }
        await prisma.product.update({
          where: { id: productId },
          data: { allowLiveCommerce: true },
        });
        return NextResponse.json({ success: true, message: "라이브커머스 상품으로 등록되었습니다" });

      case "disableLiveCommerce":
        if (!["SUPER_ADMIN", "BRAND_ADMIN"].includes(role)) {
          return NextResponse.json({ error: "관리자/브랜드만 설정 가능합니다" }, { status: 403 });
        }
        await prisma.product.update({
          where: { id: productId },
          data: { allowLiveCommerce: false },
        });
        return NextResponse.json({ success: true, message: "라이브커머스 상품에서 제외되었습니다" });

      case "delete": {
        // 2026-11-26: 주문 내역이 있는 상품은 지우지 않고 판매 중지한다(주문·정산 기록 보호).
        const orderedCount = await prisma.orderItem.count({ where: { productId } });
        if (orderedCount > 0) {
          await prisma.$transaction([
            prisma.product.update({ where: { id: productId }, data: { isActive: false } }),
            prisma.sellerShopProduct.updateMany({ where: { productId }, data: { isActive: false } }),
          ]);
          await followProductVisibility(productId, false);
          return NextResponse.json({
            success: true,
            softDeleted: true,
            notice: "주문 내역이 있는 상품이라 삭제하지 않고 판매를 중지했어요. (주문·정산 기록 보호)",
          });
        }
      }
        // Delete related records first
        await prisma.$transaction([
          prisma.shoppingTag.deleteMany({ where: { productId } }),
          prisma.cartItem.deleteMany({ where: { productId } }),
          prisma.wishlist.deleteMany({ where: { productId } }),
          prisma.productImage.deleteMany({ where: { productId } }),
          prisma.productVariant.deleteMany({ where: { productId } }),
          prisma.sellerShopProduct.deleteMany({ where: { productId } }),
          prisma.review.deleteMany({ where: { productId } }),
          prisma.orderItem.deleteMany({ where: { productId } }),
          prisma.product.delete({ where: { id: productId } }),
        ]);
        await followProductVisibility(productId, false);
        return NextResponse.json({ success: true, message: "상품이 삭제되었습니다" });

      default:
        return NextResponse.json({ error: "잘못된 action입니다" }, { status: 400 });
    }
  } catch (error) {
    console.error("Product manage error:", error);
    return NextResponse.json({ error: "작업 실패" }, { status: 500 });
  }
}
