import { prisma } from "@/lib/prisma";
import { writeNotifications } from "@/lib/notifications";

/** 승인 권한을 확인한 두 API가 같은 결과 알림과 상태 전이를 사용한다. */
export async function saveSellerProductReview(id: string, approved: boolean, rawReason: unknown) {
  const reason = approved ? null : (typeof rawReason === "string" ? rawReason.trim().slice(0, 500) : "") || "사유 미입력";
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM seller_shop_products WHERE id = ${id} FOR UPDATE`;
    const request = await tx.sellerShopProduct.findUnique({
      where: { id },
      include: { seller: { select: { userId: true } }, product: { select: { name: true } } },
    });
    if (!request) return false;
    if (request.isApproved === approved && request.isActive === approved && request.rejectionReason === reason) return true;
    await tx.sellerShopProduct.update({
      where: { id },
      data: { isApproved: approved, isActive: approved, rejectionReason: reason },
    });
    await writeNotifications(tx, [{
      userId: request.seller.userId, type: "system", title: approved ? "상품 판매 신청 승인" : "상품 판매 신청 반려",
      message: approved ? `「${request.product.name}」 판매가 승인됐어요.` : `「${request.product.name}」 판매 신청이 반려됐어요. 사유: ${reason}`,
      linkUrl: "/seller/products",
    }]);
    return true;
  });
}
