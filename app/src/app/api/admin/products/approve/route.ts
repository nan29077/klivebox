import { saveSellerProductReview } from "@/lib/sellerProductReview";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { approveLinkedMall } from "@/lib/mall/linkedProduct";

// POST: Admin approves/rejects seller product request AND can approve product itself
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "관리자 권한이 필요합니다" }, { status: 403 });
    }

    const { action, shopProductId, productId, brandId, productIds, rejectionReason, adminMargin } = await req.json();

    if (action === "bulk_approve_products" && Array.isArray(productIds) && productIds.length > 0) {
      const res = await prisma.product.updateMany({
        where: { id: { in: productIds } },
        data: { isApproved: true },
      });
      await approveLinkedMall(productIds.map(String)); // 폐쇄몰에도 올리기로 만들어 둔 상품 진열(2026-12-03)
      return NextResponse.json({ success: true, count: res.count, message: `${res.count}개 상품 승인됨` });
    }

    if ((action === "approve_shop_product" || action === "reject_shop_product") && shopProductId) {
      const approved = action === "approve_shop_product";
      if (!(await saveSellerProductReview(shopProductId, approved, rejectionReason))) {
        return NextResponse.json({ error: "신청을 찾을 수 없습니다" }, { status: 404 });
      }
      return NextResponse.json({ success: true, message: approved ? "라이브 셀러 상품 승인됨" : "라이브 셀러 상품 반려됨" });
    }

    if (action === "approve_product" && productId) {
      // Approve a product and optionally set brand / adminMargin
      const updateData: any = { isApproved: true };
      if (brandId) updateData.brandId = brandId;
      if (typeof adminMargin === "number" && adminMargin >= 0) {
        updateData.adminMargin = Math.floor(adminMargin);
      }

      await (prisma as any).product.update({
        where: { id: productId },
        data: updateData,
      });
      await approveLinkedMall([String(productId)]); // 폐쇄몰에도 올리기로 만들어 둔 상품 진열(2026-12-03)
      return NextResponse.json({ success: true, message: "상품 승인됨" });
    }

    if (action === "reject_product" && productId) {
      // 반려는 "미승인 상품을 카탈로그에서 지우는" 동작이라 하드 삭제를 한다.
      // 이미 승인됐거나 주문 이력이 있는 상품까지 지우면 주문/리뷰 기록이 함께 사라지므로 막는다.
      const target = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, isApproved: true },
      });
      if (!target) {
        return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
      }
      if (target.isApproved) {
        return NextResponse.json(
          { error: "이미 승인된 상품은 반려할 수 없습니다. 판매중지 후 처리해주세요." },
          { status: 400 },
        );
      }
      // 파트너가 승인된 상품의 가격을 바꾸면 다시 승인 대기가 된다(2026-11-27) — 이런 상품을 반려(삭제)하면
      // 셀러 판매 신청·라이브·후기까지 지워지므로, 판매에 쓰인 적이 있는 상품은 반려를 막는다.
      const [shopCount, liveCount, reviewCount] = await Promise.all([
        prisma.sellerShopProduct.count({ where: { productId } }),
        prisma.liveStreamProduct.count({ where: { productId } }),
        prisma.review.count({ where: { productId } }),
      ]);
      if (shopCount + liveCount + reviewCount > 0) {
        return NextResponse.json(
          {
            error:
              "셀러 판매 신청·라이브·후기 이력이 있는 상품은 반려(삭제)할 수 없습니다. 가격 변경으로 다시 승인 대기가 된 상품이면 승인하거나, 파트너에게 수정을 요청하거나, 판매중지해 주세요.",
          },
          { status: 400 },
        );
      }
      const orderedCount = await prisma.orderItem.count({ where: { productId } });
      if (orderedCount > 0) {
        return NextResponse.json(
          { error: `주문 이력이 있는 상품(${orderedCount}건)은 반려할 수 없습니다.` },
          { status: 400 },
        );
      }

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
      return NextResponse.json({ success: true, message: "상품이 반려되었습니다" });
    }

    if (action === "link_brand" && productId && brandId) {
      await prisma.product.update({
        where: { id: productId },
        data: { brandId },
      });
      return NextResponse.json({ success: true, message: "브랜드 연결됨" });
    }

    return NextResponse.json({ error: "알 수 없는 action" }, { status: 400 });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
