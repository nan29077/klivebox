import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { requestCancel } from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { syncCommissionsForCancelSafe } from "@/lib/commissionRules";
import { cancelPaidOrderAndRestockInTx } from "@/lib/orderStock";
import { ARON_PROVIDER } from "@/lib/aron";
import { startAronOrderRefund } from "@/lib/aronOrderRefund";
import { sendNotifications } from "@/lib/notifications";
import { refundNotices } from "@/lib/refundNotifications";
import {
  explainSeedpayCancelFailure,
  installmentMonthsFromAuthData,
  isPgSettledMessage,
} from "@/lib/seedpayCancelHint";

export const dynamic = "force-dynamic";

// 결제 취소 (전체/부분). 관리자 또는 본인 주문 한정.
export async function POST(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const body = await request.json();
  const { orderId, reason, partialAmount, requestId } = body as {
    orderId: string;
    reason?: string;
    partialAmount?: number;
    // 셀러 부분취소 요청(PartialCancelRequest) 승인 처리 시 해당 요청 id
    requestId?: string;
  };

  if (!orderId) {
    return NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 });
  }

  // 2026-12-03 카드 취소(PG 환불)는 최고관리자만 실행한다.
  // 예전에는 주문한 구매자 본인도 이 주소를 직접 부르면 배송 상태·승인 절차 없이 바로 환불할 수 있었다.
  // 구매자·셀러의 취소는 '취소 요청' → 최고관리자 승인(cancel-approve / 부분취소 요청 승인) 흐름을 탄다.
  const role = session.user.role;
  const isAdmin = role === "SUPER_ADMIN";
  if (!isAdmin) {
    return NextResponse.json({ error: "결제 취소는 최고관리자만 처리할 수 있습니다." }, { status: 403 });
  }

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) {
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }

  const skipPgCancel = (body as any)?.skipPgCancel === true;
  if (order.cancelStatus === "APPROVED") {
    return NextResponse.json({ error: "이미 환불 처리 중입니다. 결과를 확인해 주세요." }, { status: 409 });
  }

  if (order.paymentStatus !== "COMPLETED" || !order.pgTid) {
    return NextResponse.json({ error: "취소 가능한 결제가 아닙니다." }, { status: 400 });
  }

  const finalAmount = Math.round(Number(order.finalAmount));
  const prevPartialCancel = Math.round(Number((order as any).partialCancelAmount ?? 0));
  // 부분취소 누적분을 제외한 잔여 결제액. 전체취소도 잔여액 기준으로 요청한다.
  const remainAmount = finalAmount - prevPartialCancel;
  if (remainAmount <= 0) {
    return NextResponse.json({ error: "이미 전액이 취소된 결제입니다." }, { status: 400 });
  }
  if (partialAmount !== undefined && (typeof partialAmount !== "number" || !Number.isFinite(partialAmount) || Math.round(partialAmount) <= 0)) {
    return NextResponse.json({ error: "환불 금액을 확인해 주세요." }, { status: 400 });
  }
  const ccAmt = partialAmount === undefined ? remainAmount : Math.round(partialAmount);
  if (ccAmt > remainAmount) {
    return NextResponse.json(
      { error: `취소 가능 잔액(${remainAmount.toLocaleString()}원)을 초과했습니다.` },
      { status: 400 },
    );
  }
  const partCanFlg = ccAmt < remainAmount || prevPartialCancel > 0 ? "1" : "0";
  // 이번 취소로 누적 취소액이 결제액 전체에 도달하면 주문 자체를 취소 상태로 전환한다.
  const fullyCancelled = prevPartialCancel + ccAmt >= finalAmount;
  // 취소 결과 저장 — 전액 취소면 CANCELLED 로 바꾸며 재고를 되돌리고(2026-12-03), 부분취소면 상태는 그대로 둔다.
  const saveCancel = async (data: Record<string, unknown>) => {
    await prisma.$transaction(async (tx) => {
      if (fullyCancelled) await cancelPaidOrderAndRestockInTx(tx, order.id, { ...data, cancelStatus: "COMPLETED", deliveryStatus: "CANCEL_COMPLETED" });
      else await tx.order.update({ where: { id: order.id }, data });
      if (pending) await tx.partialCancelRequest.updateMany({
        where: { id: pending.id, status: "PROCESSING" },
        data: { status: "APPROVED", processedBy: session.user.id, processedAt: new Date() },
      });
    });
  };

  const pending = requestId ? await prisma.partialCancelRequest.findUnique({ where: { id: requestId } }) : null;
  if (requestId && (!pending || pending.orderId !== order.id || pending.status !== "REQUESTED")) {
    return NextResponse.json({ error: "부분취소 신청을 찾을 수 없거나 이미 처리되었습니다." }, { status: 409 });
  }
  const recordRefundResult = async () => {
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: order.sellerId }, select: { userId: true },
    }).catch((error) => { console.error("[seedpay/cancel] 환불 알림 수신자 조회 실패:", error); return null; });
    await sendNotifications(refundNotices({
      id: order.id, reference: `주문 ${order.orderNumber}`, buyerId: order.userId,
      sellerId: pending?.requestedBy ?? order.cancelRequestedBy ?? seller?.userId,
      partial: !fullyCancelled || Boolean(pending), amount: ccAmt, status: "completed",
      eventKey: pending ? `partial-refund:${pending.id}:completed` : `order-refund:${order.id}:${fullyCancelled ? "full" : prevPartialCancel + ccAmt}`,
    }));
  };

  if (order.pgProvider !== ARON_PROVIDER || skipPgCancel) {
    const locked = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id} FOR UPDATE`;
      const current = await tx.order.findUnique({
        where: { id: order.id }, select: { pgAuthData: true, paymentStatus: true, cancelStatus: true },
      });
      if (!current || safeParse(current.pgAuthData ?? "").refundProcessing || current.paymentStatus !== "COMPLETED" || current.pgAuthData !== order.pgAuthData || current.cancelStatus) return false;
      if (pending) {
        const claimed = await tx.partialCancelRequest.updateMany({ where: { id: pending.id, status: "REQUESTED" }, data: { status: "PROCESSING" } });
        if (claimed.count !== 1) return false;
      } else if (await tx.partialCancelRequest.findFirst({ where: { orderId, status: { in: ["REQUESTED", "PROCESSING"] } }, select: { id: true } })) return false;
      await tx.order.update({ where: { id: order.id }, data: { pgAuthData: JSON.stringify({ ...safeParse(order.pgAuthData ?? ""), refundProcessing: true }) } });
      return true;
    });
    if (!locked) return NextResponse.json({ error: "다른 환불이 진행 중이거나 주문 상태가 바뀌었습니다." }, { status: 409 });
  }
  let refundConfirmed = false;
  const releaseClaim = () => prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id: order.id }, data: { pgAuthData: order.pgAuthData } });
    if (pending) await tx.partialCancelRequest.updateMany({ where: { id: pending.id, status: "PROCESSING" }, data: { status: "REQUESTED" } });
  });

  try {
    // skipPgCancel: 관리자가 시드페이 관리자 화면에서 이미 직접 처리한 경우, PG 호출 없이 DB만 업데이트
    if (skipPgCancel) {
      refundConfirmed = true;
      await saveCancel({
          paymentStatus: fullyCancelled ? "REFUNDED" : order.paymentStatus,
          cancelledAt: fullyCancelled ? new Date() : (order as any).cancelledAt,
          refundedAt: new Date(),
          partialCancelAmount: prevPartialCancel + ccAmt,
          partialCancelledAt: fullyCancelled ? (order as any).partialCancelledAt : new Date(),
          pgAuthData: JSON.stringify({
            ...(order.pgAuthData ? safeParse(order.pgAuthData) : {}),
            cancels: [
              ...(safeParse(order.pgAuthData ?? "")?.cancels ?? []),
              { at: new Date().toISOString(), ccAmt, partCanFlg, skippedPg: true },
            ],
          }),
      });

      // 커미션(레퍼럴·파트너·멘토·총판)을 남은 결제액 비율에 맞춘다
      await syncCommissionsForCancelSafe(prisma, {
        orderId: order.id,
        finalAmount,
        prevCancelled: prevPartialCancel,
        newCancelled: prevPartialCancel + ccAmt,
      });

      await logPayment({
        orderId: order.id,
        provider: "seedpay",
        stage: "cancel",
        status: "success",
        message: `취소 완료 (PG 호출 없음, 수동 처리) ccAmt=${ccAmt} part=${partCanFlg}`,
        pgTid: order.pgTid,
        payload: { ccAmt, partCanFlg, reason: reason || "고객요청", skippedPg: true },
      });

      await recordRefundResult();

      return NextResponse.json({ ok: true, skippedPg: true });
    }

    if (order.pgProvider === ARON_PROVIDER) {
      if (partCanFlg === "1") {
        return NextResponse.json({ error: "알리·유니온 결제는 전액 취소만 가능합니다." }, { status: 400 });
      }
      const result = await startAronOrderRefund(order.id, reason || "고객요청", false);
      if ("error" in result && result.error) return NextResponse.json({ error: result.error, pgCancelFailed: true }, { status: 400 });
      if ("pending" in result && result.pending) return NextResponse.json({ ok: true, pending: true });
      return NextResponse.json({ ok: true, cancelled: true });
    }

    const result = await requestCancel({
      tid: order.pgTid,
      ccAmt,
      ccMsg: reason || "고객요청",
      partCanFlg,
    });

    if (result.resultCd !== "0000") {
      await releaseClaim();
      // 할부 건은 카드사가 부분취소를 거절해 9999(미지정 오류)로 내려오는 경우가 많다.
      const installmentMonths = installmentMonthsFromAuthData(order.pgAuthData);
      await logPayment({
        orderId: order.id,
        provider: "seedpay",
        stage: "cancel",
        status: "fail",
        message: `취소 실패 [${result.resultCd}] ${result.resultMsg}`,
        pgTid: order.pgTid,
        payload: { ccAmt, partCanFlg, reason: reason || "고객요청", installmentMonths, result },
      });
      return NextResponse.json(
        {
          error: explainSeedpayCancelFailure({
            resultCd: result.resultCd,
            resultMsg: result.resultMsg,
            partial: partCanFlg === "1",
            installmentMonths,
            tid: order.pgTid,
          }),
          resultCd: result.resultCd,
          installmentMonths,
          pgCancelFailed: true,
          ...(isPgSettledMessage(result.resultMsg) ? { pgSettledCannotCancel: true } : {}),
        },
        { status: 400 },
      );
    }

    refundConfirmed = true;

    // 누적 취소액이 결제액 전체에 도달하면 전체취소로 전환 → 정산 집계에서 주문째 제외 + 재고 되돌리기.
    // 부분취소면 status 는 유지하고 partialCancelAmount 누적분만큼 정산에서 차감된다(재고는 그대로).
    await saveCancel({
        paymentStatus: fullyCancelled ? "REFUNDED" : order.paymentStatus,
        cancelledAt: fullyCancelled ? new Date() : order.cancelledAt,
        refundedAt: new Date(),
        partialCancelAmount: prevPartialCancel + ccAmt,
        partialCancelledAt: fullyCancelled ? (order as any).partialCancelledAt : new Date(),
        pgAuthData: JSON.stringify({
          ...(order.pgAuthData ? safeParse(order.pgAuthData) : {}),
          // 부분취소가 여러 번일 수 있으므로 이력 배열로 누적 저장
          cancels: [
            ...(safeParse(order.pgAuthData ?? "")?.cancels ?? []),
            { at: new Date().toISOString(), ccAmt, partCanFlg, result },
          ],
        }),
    });

    // 커미션(레퍼럴·파트너·멘토·총판)을 남은 결제액 비율에 맞춘다
    await syncCommissionsForCancelSafe(prisma, {
      orderId: order.id,
      finalAmount,
      prevCancelled: prevPartialCancel,
      newCancelled: prevPartialCancel + ccAmt,
    });

    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "cancel",
      status: "success",
      message: `취소 완료 ccAmt=${ccAmt} part=${partCanFlg}`,
      pgTid: order.pgTid,
      payload: result,
    });

    await recordRefundResult();

    return NextResponse.json({ ok: true, result });
  } catch (e: any) {
    if ((order.pgProvider !== ARON_PROVIDER || skipPgCancel) && !refundConfirmed) {
      await releaseClaim().catch((error) => console.error("[seedpay/cancel] 환불 잠금 해제 실패:", error));
    }
    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "cancel",
      status: "fail",
      message: `취소 요청 예외: ${e?.message ?? "unknown"}`,
      pgTid: order.pgTid,
    });
    return NextResponse.json(
      { error: `취소 요청 실패: ${e?.message ?? "unknown"}` },
      { status: 500 },
    );
  }
}

function safeParse(s: string) {
  try {
    return JSON.parse(s) ?? {};
  } catch {
    return {};
  }
}
