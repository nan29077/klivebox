import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requestCancel } from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { CANCEL_STATUS, canAdminProcessCancel } from "@/lib/socialOrderCancel";
import { explainSeedpayCancelFailure, isPgSettledMessage } from "@/lib/seedpayCancelHint";
import { resolveSocialOrderInstallmentMonths } from "@/lib/socialOrderInstallment";
import { parseQuickProductItems } from "@/lib/quickProduct";
import { releaseQuickStockInTx, toQuickStockOps } from "@/lib/quickProductStock";
import { notifyWaitingBuyers } from "@/lib/quickProductWaiting";
import { sendNotifications, writeNotifications } from "@/lib/notifications";
import { refundNotices } from "@/lib/refundNotifications";

export const dynamic = "force-dynamic";

/**
 * 관리자의 카드 결제 주문서 취소 처리.
 *
 *  action = "approve"          전액취소 승인 → 시드페이 취소 API 호출 → 성공 시에만 COMPLETED
 *  action = "reject"           전액취소 반려 → REJECTED (결제는 그대로 유지)
 *  action = "partial-approve"  부분취소 승인 → 시드페이 부분취소 API(partCanFlg:"1") 호출 → 성공 시에만 APPROVED
 *  action = "partial-reject"   부분취소 반려 → REJECTED
 *
 * ★ 기존 주문 취소(cancel-approve)와 동일한 원칙:
 *   시드페이 취소가 실패하면 절대 완료로 기록하지 않는다.
 *   (실제 환불이 안 됐는데 취소로 표시되는 사고 방지)
 *   이미 시드페이 콘솔에서 직접 환불한 건은 skipPgCancel=true 로 승인만 처리한다.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "관리자만 처리할 수 있습니다." }, { status: 403 });
    }

    const { id } = await Promise.resolve(params);
    const order = await prisma.socialOrder.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        orderType: true,
        paymentStatus: true,
        cancelStatus: true,
        cancelReason: true,
        amount: true,
        pgTid: true,
        pgQuotaMon: true,
        sellerId: true,
        cancelRequestedBy: true,
        cancelRequestedAt: true,
        buyerUserId: true,
        quickProductItems: true,
        isWaiting: true,
        partialCancelledAmount: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "");
    const now = new Date();

    // 알림 받을 셀러 계정 — 요청한 사람이 기록돼 있으면 그 사람, 없으면(옛 데이터) 셀러 프로필 주인.
    // ★ SocialOrder 에는 셀러 관계(relation)가 없어 따로 조회한다.
    const sellerUserId: string | null =
      order.cancelRequestedBy ||
      (await prisma.sellerProfile.findUnique({ where: { id: order.sellerId }, select: { userId: true } }))?.userId ||
      null;

    const recipients = { id, reference: `주문서 "${order.title || id}"`, buyerId: order.buyerUserId, form: true };

    // ── 반려 ────────────────────────────────────────────────────────
    if (action === "reject") {
      const check = canAdminProcessCancel(order);
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });
      const rejectReason = String(body?.rejectReason || "").trim().slice(0, 500);
      if (!rejectReason) {
        return NextResponse.json({ error: "반려 사유를 입력해 주세요." }, { status: 400 });
      }
      const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.socialOrder.updateMany({
          where: { id, cancelStatus: CANCEL_STATUS.REQUESTED, cancelRequestedAt: order.cancelRequestedAt },
          data: {
            cancelStatus: CANCEL_STATUS.REJECTED, cancelRejectReason: rejectReason,
            cancelProcessedBy: session.user.id, cancelApprovedAt: null,
          },
        });
        if (result.count !== 1) return null;
        await writeNotifications(tx, refundNotices({
          ...recipients, sellerId: sellerUserId, status: "rejected", reason: rejectReason,
          eventKey: `form-refund:${id}:${order.cancelRequestedAt?.toISOString() ?? "legacy"}:rejected`,
        }));
        return { id, cancelStatus: CANCEL_STATUS.REJECTED, cancelRejectReason: rejectReason };
      });
      if (!updated) return NextResponse.json({ error: "취소 요청이 이미 처리되었거나 상태가 바뀌었습니다." }, { status: 409 });
      return NextResponse.json({ success: true, ...updated });
    }

    // ── 부분취소 반려 ──────────────────────────────────────────────
    if (action === "partial-reject") {
      if (String(order.orderType ?? "").toUpperCase() !== "CARD") {
        return NextResponse.json({ error: "카드 결제 주문서만 부분취소를 반려할 수 있습니다." }, { status: 400 });
      }
      if (order.paymentStatus !== "PAID") {
        return NextResponse.json({ error: "결제 완료 주문서만 부분취소를 반려할 수 있습니다." }, { status: 400 });
      }
      const rejectReason = String(body?.rejectReason || "").trim().slice(0, 500);
      if (!rejectReason) {
        return NextResponse.json({ error: "반려 사유를 입력해 주세요." }, { status: 400 });
      }
      const pending = await prisma.partialCancelRequest.findFirst({
        where: { socialOrderId: id, status: "REQUESTED" },
      });
      if (!pending) {
        return NextResponse.json({ error: "대기 중인 부분취소 요청이 없습니다." }, { status: 404 });
      }
      const changed = await prisma.$transaction(async (tx) => {
        const result = await tx.partialCancelRequest.updateMany({
          where: { id: pending.id, status: "REQUESTED" },
          data: { status: "REJECTED", processedBy: session.user.id, processedAt: now, rejectReason },
        });
        if (result.count !== 1) return false;
        await writeNotifications(tx, refundNotices({
          ...recipients, sellerId: pending.requestedBy, partial: true, status: "rejected",
          amount: Number(pending.amount), reason: rejectReason, eventKey: `form-refund:${pending.id}:rejected`,
        }));
        return true;
      });
      if (!changed) return NextResponse.json({ error: "부분취소 요청이 이미 처리되었거나 상태가 바뀌었습니다." }, { status: 409 });
      return NextResponse.json({ success: true, action: "partial-reject" });
    }

    // ── 부분취소 승인: 시드페이 부분취소 실행 ──────────────────────
    if (action === "partial-approve") {
      if (String(order.orderType ?? "").toUpperCase() !== "CARD") {
        return NextResponse.json({ error: "카드 결제 주문서만 부분취소를 승인할 수 있습니다." }, { status: 400 });
      }
      if (order.paymentStatus !== "PAID") {
        return NextResponse.json({ error: "결제 완료 주문서만 부분취소를 승인할 수 있습니다." }, { status: 400 });
      }
      // ★ 이중 환불 방지 — 승인 처리 중인 요청은 REQUESTED → PROCESSING 으로 선점한다.
      //   승인 버튼 더블클릭·탭 2개 동시 승인 시 두 요청이 모두 REQUESTED 를 읽고
      //   시드페이 부분취소를 2회 호출하던 문제. 조건부 updateMany 로 하나만 통과시킨다.
      //   PROCESSING 상태로 남은 지 5분이 지난 요청(서버 크래시 등)은 다시 선점할 수 있게 한다.
      const PROCESSING_STALE_MS = 5 * 60 * 1000;
      const claimableWhere = {
        OR: [
          { status: "REQUESTED" },
          { status: "PROCESSING", updatedAt: { lt: new Date(now.getTime() - PROCESSING_STALE_MS) } },
        ],
      };
      const pending = await prisma.partialCancelRequest.findFirst({
        where: { socialOrderId: id, ...claimableWhere },
        orderBy: { createdAt: "asc" },
      });
      if (!pending) {
        // 다른 관리자(또는 같은 화면의 중복 클릭)가 처리 중이면 그쪽 결과를 기다리게 한다.
        const inFlight = await prisma.partialCancelRequest.findFirst({
          where: { socialOrderId: id, status: "PROCESSING" },
          select: { id: true },
        });
        if (inFlight) {
          return NextResponse.json(
            { error: "이미 처리 중인 부분취소 요청입니다. 잠시 후 목록을 새로고침해 주세요." },
            { status: 409 },
          );
        }
        return NextResponse.json({ error: "대기 중인 부분취소 요청이 없습니다." }, { status: 404 });
      }

      const partialAmount = Math.round(Number(pending.amount));
      const skipPgCancel = body?.skipPgCancel === true;

      // ★ 잔여액 검증 — 요청 시점 이후 다른 부분취소가 승인됐을 수 있으므로 승인 직전에 다시 확인한다.
      //   skipPgCancel(수동 처리) 경로도 예외 없이 막아야 장부상 누적액이 결제액을 넘지 않는다.
      const orderAmount = Math.round(Number(order.amount ?? 0));
      const alreadyCancelled = Math.round(Number(order.partialCancelledAmount ?? 0));
      const remaining = Math.max(0, orderAmount - alreadyCancelled);
      if (partialAmount > remaining) {
        return NextResponse.json(
          {
            error: `취소 금액(${partialAmount.toLocaleString()}원)이 잔여 결제 금액(${remaining.toLocaleString()}원 = 결제 ${orderAmount.toLocaleString()}원 - 기취소 ${alreadyCancelled.toLocaleString()}원)을 초과합니다. 요청을 반려하고 셀러에게 잔여액 이내로 다시 요청받아 주세요.`,
          },
          { status: 400 },
        );
      }

      if (!skipPgCancel && !order.pgTid) {
        return NextResponse.json(
          { error: "결제 거래번호가 없어 자동 취소할 수 없습니다. 시드페이에서 직접 취소 후 다시 시도해 주세요." },
          { status: 400 },
        );
      }

      const claimed = await prisma.partialCancelRequest.updateMany({
        where: { id: pending.id, ...claimableWhere },
        data: { status: "PROCESSING" },
      });
      if (claimed.count === 0) {
        return NextResponse.json(
          { error: "이미 처리 중인 부분취소 요청입니다. 잠시 후 목록을 새로고침해 주세요." },
          { status: 409 },
        );
      }
      // PG 취소 실패 시 선점을 풀어 다시 승인할 수 있게 한다 (실제 환불이 안 됐으므로 REQUESTED 유지).
      const releaseClaim = () =>
        prisma.partialCancelRequest
          .updateMany({ where: { id: pending.id, status: "PROCESSING" }, data: { status: "REQUESTED" } })
          .catch(() => undefined);

      if (!skipPgCancel) {
        try {
          const result = await requestCancel({
            tid: order.pgTid!,
            ccAmt: partialAmount,
            ccMsg: pending.reason || "주문서 부분취소 요청 승인",
            partCanFlg: "1", // ← 부분취소
          });
          if (result.resultCd !== "0000") {
            await releaseClaim();
            // 할부 건은 카드사가 부분취소를 거절해 9999(미지정 오류)로 내려오는 경우가 많다 —
            // 코드만 보여 주지 말고 원인 후보와 다음 행동을 함께 돌려준다.
            const installmentMonths = await resolveSocialOrderInstallmentMonths(order);
            await logPayment({
              provider: "seedpay",
              stage: "cancel",
              status: "fail",
              message: `[주문서 부분취소] 실패 [${result.resultCd}] ${result.resultMsg} socialOrderId=${id}`,
              pgTid: order.pgTid,
              payload: { ccAmt: partialAmount, partCanFlg: "1", installmentMonths, result },
            });
            return NextResponse.json(
              {
                error: explainSeedpayCancelFailure({
                  resultCd: result.resultCd,
                  resultMsg: result.resultMsg,
                  partial: true,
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
          await logPayment({
            provider: "seedpay",
            stage: "cancel",
            status: "success",
            message: `[주문서 부분취소] 완료 ccAmt=${partialAmount} socialOrderId=${id}`,
            pgTid: order.pgTid,
            payload: result,
          });
        } catch (e: unknown) {
          const message = e instanceof Error ? e.message : "unknown";
          // 네트워크 예외는 시드페이 측에서 실제로 취소됐을 수도 있으므로 관리자가 콘솔 확인 후
          // 재시도하거나 skipPgCancel 로 승인하도록 선점만 풀어 준다.
          await releaseClaim();
          await logPayment({
            provider: "seedpay",
            stage: "cancel",
            status: "fail",
            message: `[주문서 부분취소] 요청 예외: ${message} socialOrderId=${id}`,
            pgTid: order.pgTid,
          });
          return NextResponse.json(
            { error: `시드페이 부분취소 요청 오류: ${message}`, pgCancelFailed: true },
            { status: 502 },
          );
        }
      }

      // 실제 환불 완료 → PartialCancelRequest APPROVED 마감 + 부분취소 누적액 기록(전액취소 시 초과환불 방지용).
      // 둘 중 하나만 반영되면 장부가 어긋나므로(APPROVED 인데 누적액 미반영 등) 한 트랜잭션으로 묶는다.
      await prisma.$transaction([
        prisma.partialCancelRequest.update({
          where: { id: pending.id },
          data: {
            status: "APPROVED",
            processedBy: session.user.id,
            processedAt: now,
          },
        }),
        prisma.socialOrder.update({
          where: { id },
          data: { partialCancelledAmount: { increment: partialAmount } },
        }),
      ]);

      await sendNotifications(refundNotices({
        ...recipients, sellerId: pending.requestedBy, partial: true, amount: partialAmount,
        status: "completed", eventKey: `form-refund:${pending.id}:completed`,
      }));

      return NextResponse.json({ success: true, action: "partial-approve", skipPgCancel });
    }

    if (action !== "approve") {
      return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });
    }

    // ── 승인: 시드페이 취소 실행 ───────────────────────────────────
    const approveCheck = canAdminProcessCancel(order);
    if (!approveCheck.ok) return NextResponse.json({ error: approveCheck.reason }, { status: 400 });

    const skipPgCancel = body?.skipPgCancel === true;
    // 부분취소로 이미 환불된 금액을 전액취소에서 차감한다(초과환불 방지).
    const alreadyCancelled = order.partialCancelledAmount ?? 0;
    const amount = Math.max(0, Math.round(Number(order.amount ?? 0)) - alreadyCancelled);

    if (!skipPgCancel && (!order.pgTid || amount <= 0)) {
      return NextResponse.json({ error: "결제 거래번호 또는 환불 가능 금액을 확인해 주세요." }, { status: 400 });
    }
    const claimed = await prisma.socialOrder.updateMany({
      where: { id, cancelStatus: CANCEL_STATUS.REQUESTED, cancelRequestedAt: order.cancelRequestedAt },
      data: { cancelStatus: CANCEL_STATUS.PROCESSING },
    });
    if (claimed.count !== 1) return NextResponse.json({ error: "이미 처리 중이거나 취소 요청이 변경되었습니다." }, { status: 409 });
    const releaseFullClaim = () => prisma.socialOrder.updateMany({
      where: { id, cancelStatus: CANCEL_STATUS.PROCESSING },
      data: { cancelStatus: CANCEL_STATUS.REQUESTED },
    });
    if (!skipPgCancel) {
      try {
        const result = await requestCancel({
          tid: order.pgTid!,
          ccAmt: amount,
          ccMsg: order.cancelReason || "주문서 취소요청 승인",
          partCanFlg: alreadyCancelled > 0 ? "1" : "0", // 부분취소한 적이 있으면 남은 금액도 부분취소로 요청(일반 주문과 동일)
        });

        if (result.resultCd !== "0000") {
          await releaseFullClaim();
          await logPayment({
            provider: "seedpay",
            stage: "cancel",
            status: "fail",
            message: `[주문서] 취소 실패 [${result.resultCd}] ${result.resultMsg} socialOrderId=${order.id}`,
            pgTid: order.pgTid,
            payload: { ccAmt: amount, result },
          });
          // 실제 환불이 안 됐으므로 상태를 바꾸지 않는다.
          return NextResponse.json(
            {
              error: explainSeedpayCancelFailure({
                resultCd: result.resultCd,
                resultMsg: result.resultMsg,
                partial: alreadyCancelled > 0,
                installmentMonths: await resolveSocialOrderInstallmentMonths(order),
                tid: order.pgTid,
              }),
              resultCd: result.resultCd,
              pgCancelFailed: true,
              ...(isPgSettledMessage(result.resultMsg) ? { pgSettledCannotCancel: true } : {}),
            },
            { status: 400 },
          );
        }

        await logPayment({
          provider: "seedpay",
          stage: "cancel",
          status: "success",
          message: `[주문서] 취소 완료 ccAmt=${amount} socialOrderId=${order.id}`,
          pgTid: order.pgTid,
          payload: result,
        });
      } catch (e: unknown) {
        await releaseFullClaim();
        const message = e instanceof Error ? e.message : "unknown";
        await logPayment({
          provider: "seedpay",
          stage: "cancel",
          status: "fail",
          message: `[주문서] 취소 요청 예외: ${message} socialOrderId=${order.id}`,
          pgTid: order.pgTid,
        });
        return NextResponse.json(
          { error: `시드페이 취소 요청 오류: ${message}`, pgCancelFailed: true },
          { status: 502 },
        );
      }
    }

    // 여기까지 왔으면 실제 환불이 끝났거나(자동), 이미 끝난 건(수동)이다.
    // ★ 재고 복원은 멱등하지 않다. 상태 전이를 조건부로 먼저 하고,
    //   실제로 전이에 성공한(count===1) 호출에서만 재고를 되돌린다.
    const restoredProductIds = await prisma.$transaction(async (tx) => {
      const flipped = await tx.socialOrder.updateMany({
        where: { id, cancelStatus: CANCEL_STATUS.PROCESSING },
        data: {
          cancelStatus: CANCEL_STATUS.COMPLETED,
          cancelApprovedAt: now,
          cancelProcessedBy: session.user!.id as string,
          cancelledAt: now,
          cancelAmount: amount > 0 ? amount : null,
          paymentStatus: "REFUNDED",
          status: "CANCELLED",
        },
      });
      // 다른 요청이 이미 완료 처리했다 — 재고는 그쪽에서 되돌렸다.
      if (flipped.count !== 1) return [];
      // 대기 주문서는 애초에 재고를 잡지 않았으므로 되돌릴 것이 없다.
      if (order.isWaiting) return [];
      const ops = toQuickStockOps(parseQuickProductItems(order.quickProductItems));
      if (ops.length === 0) return [];
      return await releaseQuickStockInTx(tx, ops);
    });

    // 재고가 다시 생겼으니 대기자에게 알린다 (실패해도 취소는 이미 끝났다).
    await notifyWaitingBuyers(order.sellerId, restoredProductIds);

    await sendNotifications(refundNotices({
      ...recipients, sellerId: sellerUserId, amount, status: "completed", eventKey: `form-refund:${id}:full`,
    }));

    const updated = await prisma.socialOrder.findUnique({
      where: { id },
      select: { id: true, cancelStatus: true, cancelledAt: true, paymentStatus: true },
    });

    return NextResponse.json({ success: true, skipPgCancel, ...updated });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "unknown";
    console.error("[admin social-orders cancel-process]", message);
    return NextResponse.json({ error: "취소 처리에 실패했습니다." }, { status: 500 });
  }
}
