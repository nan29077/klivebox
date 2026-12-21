import { buyerCancelRequestFrom, readOrderPaymentData } from "@/lib/orderCancelData";
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { sendNotifications, writeNotifications } from "@/lib/notifications";
import { refundNotices } from "@/lib/refundNotifications";
import { requestCancel } from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { syncCommissionsForCancelSafe } from "@/lib/commissionRules";
import { cancelPaidOrderAndRestock } from "@/lib/orderStock";
import { ARON_PROVIDER } from "@/lib/aron";
import { startAronOrderRefund } from "@/lib/aronOrderRefund";
import { explainSeedpayCancelFailure, installmentMonthsFromAuthData } from "@/lib/seedpayCancelHint";

export const dynamic = "force-dynamic";

// POST: 최고관리자가 결제취소 승인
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
    if (role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "최고관리자만 결제취소를 승인할 수 있습니다." }, { status: 403 });
    }

    const resolvedParams = await Promise.resolve(params);
    const orderId = resolvedParams.id;

    // skipPgCancel: 이미 시드페이 콘솔에서 직접 환불한 건을 PG 호출 없이 승인만 처리할 때 사용
    const body = await request.json().catch(() => ({}));
    const skipPgCancel = (body as any)?.skipPgCancel === true;

    // 주문 조회
    const order = await (prisma.order.findUnique as any)({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        userId: true,
        paymentStatus: true,
        cancelRequestedBy: true,
        cancelRequestedAt: true,
        seller: { select: { userId: true } },
        cancelStatus: true,
        cancelType: true,
        cancelReason: true,
        pgTid: true,
        pgProvider: true,
        pgAuthData: true,
        finalAmount: true,
        partialCancelAmount: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }

    if (order.pgProvider === ARON_PROVIDER && !skipPgCancel) {
      const result = await startAronOrderRefund(orderId, order.cancelReason || "취소요청 승인", true);
      if ("error" in result && result.error) return NextResponse.json({ error: result.error, pgCancelFailed: true }, { status: 400 });
      if ("pending" in result && result.pending) return NextResponse.json({ pending: true, cancelStatus: "APPROVED", message: "해외결제사가 환불을 처리 중입니다." });
      return NextResponse.json({ cancelStatus: "COMPLETED", message: "결제취소가 완료되었습니다." });
    }

    // 승인 가능한 상태인지 확인
    if (!["REQUESTED", "DEPOSIT_CONFIRMED"].includes(order.cancelStatus)) {
      return NextResponse.json(
        { error: "결제취소 요청 또는 입금완료 상태의 주문만 승인할 수 있습니다." },
        { status: 400 }
      );
    }

    const now = new Date();
    const finalCancelStatus = "COMPLETED";

    // ── PG(시드페이) 환불 자동 호출 (SAME_DAY/POST_DAY 공통) ──
    // POST_DAY 는 셀러 입금(또는 정산금 차감) 확인 후 승인되므로, 승인 시점에
    // 구매자 카드 환불을 실행한다. 부분취소 이력이 있으면 잔여 결제액만 환불한다.
    // 환불 실패 시 승인을 중단하고 사유를 반환한다 — 이미 시드페이 콘솔에서 직접
    // 환불한 건은 클라이언트가 skipPgCancel=true 로 재요청해 승인만 처리한다.
    const finalAmount = Math.round(Number(order.finalAmount));
    const prevPartialCancel = Math.round(Number(order.partialCancelAmount ?? 0));
    const remainAmount = finalAmount - prevPartialCancel;
    let pgCancelEntry: Record<string, unknown> | null = null;
    const allowedPayment = order.paymentStatus === "COMPLETED" || (skipPgCancel && order.paymentStatus === "REFUNDED");
    if (!allowedPayment) return NextResponse.json({ error: "결제 상태를 확인해 주세요." }, { status: 409 });
    const claimed = await prisma.order.updateMany({
      where: { id: orderId, cancelStatus: order.cancelStatus, cancelRequestedAt: order.cancelRequestedAt, paymentStatus: order.paymentStatus },
      data: { cancelStatus: "APPROVED" },
    });
    if (claimed.count !== 1) return NextResponse.json({ error: "다른 관리자가 처리 중이거나 주문 상태가 바뀌었습니다." }, { status: 409 });
    const releaseClaim = () => prisma.order.updateMany({
      where: { id: orderId, cancelStatus: "APPROVED", paymentStatus: "COMPLETED" },
      data: { cancelStatus: order.cancelStatus },
    });

    if (order.pgTid && !skipPgCancel && remainAmount > 0) {
      try {
        const partCanFlg = prevPartialCancel > 0 ? "1" : "0";
        const result = await requestCancel({
          tid: order.pgTid,
          ccAmt: remainAmount,
          ccMsg: order.cancelReason || "취소요청 승인",
          partCanFlg,
        });
        if (result.resultCd !== "0000") {
          await releaseClaim();
          await logPayment({
            orderId: order.id,
            provider: "seedpay",
            stage: "cancel",
            status: "fail",
            message: `승인 연동 환불 실패 [${result.resultCd}] ${result.resultMsg}`,
            pgTid: order.pgTid,
            payload: { ccAmt: remainAmount, partCanFlg, result },
          });
          return NextResponse.json(
            {
              error: explainSeedpayCancelFailure({
                resultCd: result.resultCd,
                resultMsg: result.resultMsg,
                partial: partCanFlg === "1",
                installmentMonths: installmentMonthsFromAuthData(order.pgAuthData),
                tid: order.pgTid,
              }),
              resultCd: result.resultCd,
              pgCancelFailed: true,
            },
            { status: 400 },
          );
        }
        pgCancelEntry = {
          at: now.toISOString(),
          ccAmt: remainAmount,
          partCanFlg,
          result,
          via: "cancel-approve",
        };
        await logPayment({
          orderId: order.id,
          provider: "seedpay",
          stage: "cancel",
          status: "success",
          message: `승인 연동 환불 완료 ccAmt=${remainAmount} part=${partCanFlg}`,
          pgTid: order.pgTid,
          payload: result,
        });
      } catch (e: any) {
        await releaseClaim();
        await logPayment({
          orderId: order.id,
          provider: "seedpay",
          stage: "cancel",
          status: "fail",
          message: `승인 연동 환불 예외: ${e?.message ?? "unknown"}`,
          pgTid: order.pgTid,
        });
        return NextResponse.json(
          { error: `시드페이 환불 요청 오류: ${e?.message ?? "unknown"}`, pgCancelFailed: true },
          { status: 502 },
        );
      }
    }

    // 주문 최종 업데이트 + 재고 되돌리기(2026-12-03, 전액 취소 때만 — lib/orderStock.ts cancelPaidOrderAndRestock).
    // 커미션은 바로 아래에서 남은 결제액(0원) 기준으로 맞춘다.
    await cancelPaidOrderAndRestock(orderId, {
      cancelApprovedAt: now,
      cancelStatus: finalCancelStatus,
      paymentStatus: "REFUNDED",
      deliveryStatus: "CANCEL_COMPLETED",
      cancelledAt: now,
      refundedAt: now,
      // PG 환불이 실행됐으면 취소 이력을 pgAuthData.cancels 에 누적 저장
      ...(pgCancelEntry
        ? {
            pgAuthData: JSON.stringify({
              ...safeParse(order.pgAuthData ?? ""),
              cancels: [...(safeParse(order.pgAuthData ?? "")?.cancels ?? []), pgCancelEntry],
            }),
          }
        : {}),
    } as any);

    // 커미션(레퍼럴·파트너·멘토·총판) 전액취소 반영 (lib/commissionRules.ts)
    // 미정산분은 취소, 이미 정산·지급된 분은 차감 커미션으로 다음 정산에서 회수한다.
    await syncCommissionsForCancelSafe(prisma, {
      orderId,
      finalAmount,
      prevCancelled: prevPartialCancel,
      newCancelled: finalAmount,
    });

    await sendNotifications(refundNotices({
      id: orderId, reference: `주문 ${order.orderNumber}`,
      buyerId: order.userId, sellerId: order.cancelRequestedBy || order.seller?.userId,
      amount: remainAmount, status: "completed",
      eventKey: `order-refund:${orderId}:full`,
    }));

    return NextResponse.json({ cancelStatus: finalCancelStatus, message: "결제취소가 완료되었습니다." });
  } catch (e: any) {
    console.error("[cancel-approve POST]", e?.message || e);
    return NextResponse.json({ error: "결제취소 승인에 실패했습니다." }, { status: 500 });
  }
}

// 전액 취소 요청 반려. 결제·재고는 유지하고, 원래 배송 단계로 돌린다.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") return NextResponse.json({ error: "최고관리자만 반려할 수 있습니다." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const reason = typeof body?.rejectReason === "string" ? body.rejectReason.trim().slice(0, 500) : "";
  if (!reason) return NextResponse.json({ error: "반려 사유를 입력해 주세요." }, { status: 400 });

  try {
    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${params.id} FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id: params.id }, include: { seller: { select: { userId: true } } } });
      if (!order || order.paymentStatus !== "COMPLETED") return false;
      const pg = readOrderPaymentData(order.pgAuthData);
      const buyerRequest = buyerCancelRequestFrom(pg);
      const sellerRequested = ["REQUESTED", "DEPOSIT_CONFIRMED"].includes(order.cancelStatus ?? "");
      if (!sellerRequested && (order.cancelStatus || pg.refundProcessing || buyerRequest?.status !== "REQUESTED")) return false;
      const requestKey = sellerRequested ? order.cancelRequestedAt?.toISOString() : buyerRequest?.requestedAt;
      if (buyerRequest?.status === "REQUESTED") pg.buyerCancelRequest = { ...buyerRequest, status: "REJECTED" };
      const previousDelivery = pg.cancelPreviousDeliveryStatus;
      const deliveryStatus = typeof previousDelivery === "string" || previousDelivery === null
        ? previousDelivery
        : order.deliveredAt ? "DELIVERED" : order.shippedAt ? "SHIPPED" : order.deliveryTracking ? "PREPARING" : "PAYMENT_COMPLETED";
      const update = await tx.order.updateMany({
        where: { id: order.id, paymentStatus: "COMPLETED", cancelStatus: order.cancelStatus, cancelRequestedAt: order.cancelRequestedAt },
        data: {
          pgAuthData: JSON.stringify(pg),
          ...(sellerRequested ? {
            cancelStatus: null, cancelType: null, cancelRequestedAt: null,
            cancelRequestedBy: null, cancelAmount: null, cancelFromSettlement: false,
            cancelDepositConfirmedAt: null, cancelApprovedAt: null, cancelReason: null, deliveryStatus,
          } : {}),
        },
      });
      if (update.count !== 1) return false;
      await writeNotifications(tx, refundNotices({
        id: order.id, reference: `주문 ${order.orderNumber}`, buyerId: order.userId,
        sellerId: order.cancelRequestedBy ?? order.seller.userId, status: "rejected", reason,
        eventKey: `order-refund:${order.id}:${requestKey ?? "legacy"}:rejected`,
      }));
      return true;
    });
    if (!changed) return NextResponse.json({ error: "이미 처리되었거나 대기 중인 전액 취소 요청이 없습니다." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[cancel-approve PATCH]", error);
    return NextResponse.json({ error: "취소 요청을 반려할 수 없습니다. 다시 시도해 주세요." }, { status: 500 });
  }
}

function safeParse(s: string): any {
  try {
    return JSON.parse(s) || {};
  } catch {
    return {};
  }
}
