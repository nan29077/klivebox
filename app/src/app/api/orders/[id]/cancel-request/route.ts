import { transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { writeAdminNotifications } from "@/lib/notifications";
import { getSellerSettlementSummary, getPlatformFees } from "@/lib/settlement";
import { settlementHeadroom } from "@/lib/cancelSettlementImpact";

export const dynamic = "force-dynamic";

/** 한국 시간(UTC+9) 기준 날짜 문자열(YYYY-MM-DD) 반환 */
function toKSTDateString(d: Date): string {
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

/** paidAt 기준 당일 취소 여부 판단 (한국 시간 기준 같은 날짜면 SAME_DAY) */
function resolveCancelType(paidAt: Date): "SAME_DAY" | "POST_DAY" {
  const paidKST = toKSTDateString(paidAt);
  const nowKST = toKSTDateString(new Date());
  return paidKST === nowKST ? "SAME_DAY" : "POST_DAY";
}

// POST: 셀러가 결제취소 요청
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    const role = (session.user as any).role as string;
    if (role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 결제취소 요청을 할 수 있습니다." }, { status: 403 });
    }

    const resolvedParams = await Promise.resolve(params);
    const orderId = resolvedParams.id;

    // 셀러 프로필 조회
    const sellerProfile = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!sellerProfile) {
      return NextResponse.json({ error: "셀러 프로필을 찾을 수 없습니다." }, { status: 404 });
    }

    // 주문 조회
    const order = await (prisma.order.findUnique as any)({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        sellerId: true,
        paymentStatus: true,
        finalAmount: true,
        paidAt: true,
        cancelStatus: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }

    // 본인 주문인지 확인
    if (order.sellerId !== sellerProfile.id) {
      return NextResponse.json({ error: "본인 샵의 주문만 취소 요청할 수 있습니다." }, { status: 403 });
    }

    // 결제 완료 상태인지 확인
    if (order.paymentStatus !== "COMPLETED") {
      return NextResponse.json({ error: "결제 완료 상태의 주문만 취소 요청할 수 있습니다." }, { status: 400 });
    }

    // 이미 취소 요청이 있는지 확인
    if (order.cancelStatus) {
      return NextResponse.json({ error: "이미 결제취소 요청이 존재합니다." }, { status: 400 });
    }

    if (!order.paidAt) {
      return NextResponse.json({ error: "결제 시각 정보가 없습니다." }, { status: 400 });
    }

    const cancelType = resolveCancelType(new Date(order.paidAt));
    const cancelAmount = Number(order.finalAmount);
    const now = new Date();

    // POST_DAY: 셀러 정산금에서 차감 가능한지 확인
    let cancelFromSettlement = false;
    let cancelStatus = "REQUESTED";

    if (cancelType === "POST_DAY") {
      // 셀러의 미지급 정산 잔액으로 취소 금액을 감당할 수 있는지 판단한다.
      // (기존에는 seed 에서만 생성되는 Settlement 테이블을 조회해 운영에서 항상 0이었음
      //  — docs/SETTLEMENT_ISSUES.md #4)
      // 미지급 잔액 = 출금 가능(진행중 출금 차감 후) + 정산 예정 - 이 주문 자신의 정산액.
      // 취소가 확정되면 이 주문의 정산액은 사라지므로 감당 재원에서 제외한다.
      // 다른 취소 진행 중 주문(cancelPendingTotal)도 곧 사라질 돈이라 재원에 넣지 않는다.
      const fees = await getPlatformFees();
      const summary = await getSellerSettlementSummary(sellerProfile.id, fees);
      const thisOrder = summary.orders.find((o) => o.orderId === orderId);
      // ★ withdrawableAmount 는 0 에서 잘린 값이라, 이미 부족분(출금 신청·지급액 > 정산 가능액)이
      //   있는 셀러는 감당 재원이 부족분만큼 부풀려졌다. 부호를 유지한 여유분을 쓴다. (2026-11-16)
      const availableSettlement =
        settlementHeadroom(summary) +
        summary.scheduledTotal -
        (thisOrder && !thisOrder.cancelPending ? thisOrder.settlementAmount : 0);
      if (availableSettlement >= cancelAmount) {
        cancelFromSettlement = true;
        cancelStatus = "DEPOSIT_CONFIRMED";
      }
    }

    const changed = await transactionWithRetry(prisma, async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.order.findUnique({ where: { id: orderId }, select: { paymentStatus: true, cancelStatus: true, deliveryStatus: true, pgAuthData: true } });
      if (!current || current.paymentStatus !== "COMPLETED" || current.cancelStatus) return false;
      if (await tx.partialCancelRequest.findFirst({ where: { orderId, status: { in: ["REQUESTED", "PROCESSING"] } }, select: { id: true } })) return false;
      let paymentData = {};
      try { paymentData = JSON.parse(current.pgAuthData ?? "{}") ?? {}; } catch {}
      if ((paymentData as { refundProcessing?: boolean }).refundProcessing) return false;
      await tx.order.update({
        where: { id: orderId },
        data: {
          cancelRequestedAt: now, cancelRequestedBy: session.user!.id, cancelType,
          cancelStatus, cancelAmount, cancelFromSettlement, deliveryStatus: "CANCEL_REQUESTED",
          pgAuthData: JSON.stringify({ ...paymentData, cancelPreviousDeliveryStatus: current.deliveryStatus }),
        },
      });
      await writeAdminNotifications(tx, {
        title: "주문 결제취소 요청",
        message: `${sellerProfile.shopName} 셀러가 주문 ${order.orderNumber}의 결제취소(${cancelAmount.toLocaleString("ko-KR")}원)를 요청했습니다.`,
        type: "cancel_request", linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`,
      });
      return true;
    });
    if (!changed) return NextResponse.json({ error: "다른 환불 요청이 진행 중이거나 주문 상태가 바뀌었습니다." }, { status: 409 });

    return NextResponse.json({
      cancelType,
      cancelStatus,
      cancelFromSettlement,
      cancelAmount,
    });
  } catch (e: any) {
    console.error("[cancel-request POST]", e?.message || e);
    return NextResponse.json({ error: "결제취소 요청에 실패했습니다." }, { status: 500 });
  }
}
