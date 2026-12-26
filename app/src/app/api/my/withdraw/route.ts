import { releaseBuyerMembership, withdrawnEmail } from "@/lib/buyerWithdrawal";
// 구매회원 탈퇴 (2026-12-08)
//
// 개인정보 보호법·전자상거래법: 회원이 직접 탈퇴할 수 있어야 하고, 주문·결제 기록은 법정 기간(5년) 보관해야 한다.
// 그래서 계정 행은 지우지 않고 개인정보를 지운 뒤(이름·연락처·주소·계좌·프로필 사진·로그인 수단) 로그인을 막는다.
// 주문 기록은 '탈퇴회원' 이름으로 남는다(배송지 등 주문 당시 정보는 주문서에 그대로 보관 — 법정 보관 의무).
//  - 진행 중인 주문(결제 완료 후 배송 완료 전, 취소 진행 중)이 있으면 탈퇴를 막고 안내한다.
//  - 셀러·파트너·관리자·에이전시 계정은 여기서 탈퇴할 수 없다(고객센터).
import { NextResponse } from "next/server";
import { forgetAccountState } from "@/lib/sessionGuard";
import bcrypt from "bcryptjs";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";

export const dynamic = "force-dynamic";

const CONFIRM_TEXT = "탈퇴합니다";
const DONE_DELIVERY = new Set(["DELIVERED", "CANCEL_COMPLETED"]);

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  if (session.user.role !== "BUYER") {
    return NextResponse.json({ error: "셀러·파트너·관리자 계정은 고객센터로 탈퇴를 요청해 주세요." }, { status: 403 });
  }
  const userId = session.user.id;
  const body = (await request.json().catch(() => ({}))) as { password?: unknown; confirm?: unknown };
  if (String(body.confirm ?? "").trim() !== CONFIRM_TEXT) {
    return NextResponse.json({ error: `확인을 위해 '${CONFIRM_TEXT}'라고 입력해 주세요.` }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, password: true, isActive: true } });
  if (!user || !user.isActive) return NextResponse.json({ error: "이미 탈퇴했거나 찾을 수 없는 계정이에요." }, { status: 404 });
  if (user.role !== "BUYER") return NextResponse.json({ error: "구매회원만 여기서 탈퇴할 수 있어요." }, { status: 403 });
  if (user.password) {
    const ok = await bcrypt.compare(String(body.password ?? ""), user.password);
    if (!ok) return NextResponse.json({ error: "비밀번호가 맞지 않아요." }, { status: 400 });
  }

  const blocked = await transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true, password: true } });
    if (!current?.isActive || current.role !== "BUYER" || current.password !== user.password)
      return NextResponse.json({ error: "계정 상태가 바뀌었습니다. 다시 로그인해 주세요." }, { status: 409 });
    const agency = await tx.kliveboxAgencyAccount.findUnique({ where: { userId }, select: { agencyId: true } });
    if (agency) return NextResponse.json({ error: "에이전시 계정은 정산 정리를 위해 고객센터로 탈퇴를 요청해 주세요." }, { status: 403 });

    const pendingClaim = { some: { status: { in: ["REQUESTED", "PROCESSING"] } } };
    const openOrders = await tx.order.findMany({
      where: { userId, paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED"] }, OR: [
        { cancelStatus: { in: ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED", "PROCESSING"] } },
        { partialCancelRequests: pendingClaim }, { status: "REFUND_REQUESTED" },
        { status: { not: "DELIVERED" }, OR: [{ deliveryStatus: null }, { deliveryStatus: { notIn: [...DONE_DELIVERY] } }] },
      ] },
      select: { orderNumber: true },
    });
    const openSocial = await tx.socialOrder.count({
      where: { buyerUserId: userId, OR: [
        { cancelStatus: { in: ["REQUESTED", "PROCESSING"] } }, { partialCancelRequests: pendingClaim },
        { AND: [
          { OR: [{ paymentStatus: "PAID" }, { status: "CONFIRMED", OR: [{ paymentStatus: null }, { paymentStatus: "PENDING" }] }] },
          { OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }] },
          { OR: [{ status: null }, { status: { notIn: ["DELIVERED", "COMPLETED", "CANCELLED"] } }] },
          { OR: [{ shippingStatus: null }, { shippingStatus: { not: "DELIVERED" } }] },
        ] },
      ] },
    });
    const openMall = await tx.mallOrder.count({ where: { userId, status: { in: ["PENDING", "PAID", "PREPARING", "SHIPPING"] } } });
    const openClaims = await tx.mallCsRequest.count({ where: { userId, type: { in: ["CANCEL", "RETURN", "EXCHANGE"] }, status: { in: ["RECEIVED", "REQUESTED"] } } });
    if (openOrders.length || openSocial || openMall || openClaims) {
      return NextResponse.json({
        error: "처리 중인 주문 또는 취소·반품·교환 요청이 있어요. 처리가 끝난 뒤 탈퇴해 주세요.",
        openOrders: openOrders.slice(0, 5).map((o) => o.orderNumber),
      }, { status: 409 });
    }

    const buyer = await tx.buyerProfile.findUnique({ where: { userId }, select: { id: true, follows: { select: { sellerId: true } } } });
    const application = await tx.sellerProfile.findFirst({
      where: { userId, isApproved: false },
      select: { id: true, _count: { select: { orders: true, shopProducts: true } } },
    });
    if (application && !application._count.orders && !application._count.shopProducts) {
      await tx.mallSellerTag.deleteMany({ where: { userId } });
      await tx.sellerProfile.delete({ where: { id: application.id } });
    }
    await releaseBuyerMembership(tx, userId);
    await tx.mallCartItem.deleteMany({ where: { userId } });
    // 공동구매 몰 회원·장바구니도 정리한다(셀러 회원 목록에 '탈퇴회원'으로 남지 않게, 2026-12-17 재점검)
    await tx.groupCartItem.deleteMany({ where: { userId } });
    await tx.groupMember.deleteMany({ where: { userId } });
    // 구독 끊기(셀러 구독자 수도 맞춘다)
    if (buyer) {
      for (const f of buyer.follows) {
        await tx.sellerProfile.updateMany({ where: { id: f.sellerId, totalFans: { gt: 0 } }, data: { totalFans: { decrement: 1 } } });
      }
      await tx.sellerFollower.deleteMany({ where: { buyerId: buyer.id } });
      await tx.buyerProfile.update({
        where: { id: buyer.id },
        data: { primarySellerId: null, referredBySellerId: null, liveAlimtalkOptIn: false, notifyOrder: false } as any,
      });
    }
    await tx.verificationToken.deleteMany({ where: { identifier: { in: [`mall-phone:${userId}`, `mall-phone-ok:${userId}`] } } });
    await tx.cartItem.deleteMany({ where: { userId } });
    await tx.address.deleteMany({ where: { userId } });
    await tx.wishlist.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.account.deleteMany({ where: { userId } }); // 카카오·네이버·구글 연결
    await tx.session.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: {
        email: withdrawnEmail(userId),
        name: "탈퇴회원",
        password: null,
        phone: null,
        avatar: null,
        image: null,
        gender: null,
        birthday: null,
        zipCode: null,
        address1: null,
        address2: null,
        bankName: null,
        bankAccount: null,
        bankHolder: null,
        totpSecret: null,
        emailVerified: null,
        mustResetPassword: false,
        isActive: false,
      },
    });
    return null;
  }, "Serializable");
  if (blocked) return blocked;
  forgetAccountState(userId);
  return NextResponse.json({ ok: true });
}
