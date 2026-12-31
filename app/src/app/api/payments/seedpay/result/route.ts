import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildPayRequestHash,
  verifiedSeedpayResult,
  requestApproval,
  requestCancel,
  requestNetCancel,
  resolvePaymentMethod,
} from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { flagCardRefund, flagPaymentReview } from "@/lib/paymentReview";
import { claimApproval, voidPendingOrder } from "@/lib/orderStock";
import { notifyOrderPaid } from "@/lib/notifications";
import { clearPaidCartItems } from "@/lib/cartLive";
import { notifyOrderPlacedToSeller } from "@/lib/alimtalkTriggers";

export const dynamic = "force-dynamic";

// SeedPay 결제창에서 인증 완료 후 POST로 호출되는 콜백.
// 1) signData 검증 → 2) 승인 API 호출 → 3) Order 업데이트 → 4) 결과 페이지로 리다이렉트 HTML 반환
export async function POST(request: Request) {
  const form = await request.formData();
  const get = (k: string) => (form.get(k)?.toString() ?? "");

  const resultCd = get("resultCd");
  const resultMsg = get("resultMsg");
  const nonce = get("nonce");
  const tid = get("tid");
  const mId = get("mId") || get("mid");
  const orderId = get("orderId") || get("ordNo");
  const amount = get("amount") || get("goodsAmt");
  const ediDate = get("ediDate");
  const payData = get("payData");
  const signData = get("signData");
  const approvalUrl = get("approvalUrl");
  const netCancelUrl = get("netCancelUrl");

  // nginx 가 Host 헤더를 전달하지 않을 때 request.url 이 localhost:3000 으로 평가되므로
  // 환경변수(NEXT_PUBLIC_APP_URL=http://127.0.0.1:3099) 를 우선 사용한다.
  const origin =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    new URL(request.url).origin;
  const successRedirect = (oid: string) =>
    `${origin}/checkout/complete?orderId=${oid}`;
  const failRedirect = (oid: string | null, msg: string) =>
    `${origin}/checkout/complete?` +
    (oid ? `orderId=${oid}&` : "") +
    `status=fail&msg=${encodeURIComponent(msg)}`;

  const mbsReserved = get("mbsReserved");
  let order = mbsReserved
    ? await prisma.order.findUnique({ where: { id: mbsReserved } })
    : null;
  if (!order && orderId) {
    order = await prisma.order.findUnique({ where: { orderNumber: orderId } });
  }

  // 멱등성 가드: 이미 결제완료(COMPLETED)된 주문은 중복 콜백(인증토큰 재사용으로 인한
  // resultCd=9999 등)으로 다시 들어와도 절대 실패/취소 처리하지 않고 성공 페이지로 보낸다.
  // SeedPay 결제창이 /result 를 2번 호출하면서 정상 결제건이 CANCELLED 로 덮어써지던 버그 방지.
  if (order && order.paymentStatus === "COMPLETED") {
    await clearPaidCartItems(order.id);
    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "result",
      status: "info",
      message: `중복 콜백 무시 (이미 결제완료) resultCd=${resultCd}`,
      pgTid: tid || order.pgTid || null,
    });
    return htmlRedirect(successRedirect(order.id));
  }

  if (resultCd !== "0000") {
    // 인증 결과가 검증된 경우에만 선점을 풀고 이미 승인 중인 거래는 건드리지 않는다.
    if (order && resultCd && verifiedSeedpayResult(tid, mId, ediDate, amount, orderId, signData,
      [order.orderNumber, order.orderNumber.replace(/[^A-Za-z0-9]/g, "")])) {
      await markOrderFailed(order.id, "결제 인증 실패");
    }
    await logPayment({
      orderId: order?.id ?? null,
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: `인증 실패 [${resultCd}] ${resultMsg}`,
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect(order?.id ?? null, resultMsg || "결제 인증 실패"));
  }

  if (!order) {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: "ORDER_NOT_FOUND",
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect(null, "주문 매핑 실패"));
  }
  if (!verifiedSeedpayResult(tid, mId, ediDate, amount, orderId, signData, [order.orderNumber, order.orderNumber.replace(/[^A-Za-z0-9]/g, "")])) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: "결제 인증 정보 불일치", pgTid: tid || null });
    return htmlRedirect(failRedirect(order.id, "결제 인증 정보를 확인할 수 없어요."));
  }
  if (Math.round(Number(order.finalAmount)) !== Number(amount)) {
    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: `AMOUNT_MISMATCH paid=${amount} expected=${Math.round(Number(order.finalAmount))}`,
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect(order.id, "결제 금액 불일치"));
  }

  // 2026-12-03 결제 실패·이탈로 이미 취소된 주문(재고·수수료 기록을 되돌린 상태)은 승인하지 않는다.
  // 승인 API 를 부르지 않으면 카드 결제가 확정되지 않는다(인증만 된 상태로 끝남). 구매자는 새로 주문해야 한다.
  if (order.status === "CANCELLED") {
    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "result",
      status: "warn",
      message: `취소된 주문이라 승인하지 않음 resultCd=${resultCd}`,
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect(order.id, "취소된 주문이라 결제하지 않았어요. 다시 주문해 주세요."));
  }

  const approvalHash = buildPayRequestHash(ediDate, amount);
  if (!await claimApproval(order.id, "seedpay", tid)) {
    const current = await prisma.order.findUnique({ where: { id: order.id }, select: { paymentStatus: true } });
    return htmlRedirect(current?.paymentStatus === "COMPLETED" ? successRedirect(order.id)
      : failRedirect(order.id, "이미 접수한 결제입니다. 주문 상태를 먼저 확인해 주세요."));
  }
  try {
    const approval = await requestApproval(approvalUrl, {
      nonce,
      tid,
      mid: mId,
      goodsAmt: amount,
      ediDate,
      mbsReserved,
      hashString: approvalHash,
      payData,
    }, orderId);
    if (!approval.resultCd) throw new Error("승인 결과 누락");
    if (approval.resultCd !== "0000") {
      await markOrderFailed(order.id, `[${approval.resultCd}] ${approval.resultMsg}`, true);
      await logPayment({
        orderId: order.id,
        provider: "seedpay",
        stage: "approval",
        status: "fail",
        message: `승인 실패 [${approval.resultCd}] ${approval.resultMsg}`,
        pgTid: approval.tid ?? tid,
        payload: approval,
      });
      return htmlRedirect(failRedirect(order.id, approval.resultMsg || "승인 실패"));
    }

    // 2026-12-03 조건부 저장 — 승인하는 사이 주문이 취소(이탈 처리·30분 정리)됐으면 결제 완료로 바꾸지 않는다.
    const marked = await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", pgProvider: "seedpay", pgTid: tid },
      data: {
        status: "PAID",
        paymentStatus: "COMPLETED",
        // 승인 응답의 method / ezpAuthCd 로 실제 결제수단을 저장한다.
        // (예전에는 CARD 고정이라 계좌이체·가상계좌·간편결제가 전부 "카드"로 뭉개졌다)
        paymentMethod: resolvePaymentMethod(approval),
        pgProvider: "seedpay",
        pgTid: approval.tid ?? tid,
        pgAuthData: JSON.stringify(approval),
        paidAt: new Date(),
        ...(({ deliveryStatus: "PAYMENT_COMPLETED" }) as any),
      },
    });
    if (marked.count !== 1) {
      const now = await prisma.order.findUnique({ where: { id: order.id }, select: { paymentStatus: true } });
      // 동시에 들어온 다른 콜백이 먼저 결제 완료로 저장했다 — 성공으로 본다
      if (now?.paymentStatus === "COMPLETED") return htmlRedirect(successRedirect(order.id));
      // 주문이 그사이 취소됐다 — 방금 승인된 카드 결제를 바로 취소한다(폐쇄몰 결제와 같은 방식)
      const c = await requestCancel({ tid: approval.tid ?? tid, ccAmt: Number(amount), ccMsg: "취소된 주문 결제 자동 취소", partCanFlg: "0" })
        .catch((err: any) => ({ resultCd: "ERR", resultMsg: String(err?.message ?? err) }));
      await logPayment({
        orderId: order.id,
        provider: "seedpay",
        stage: "cancel",
        status: c.resultCd === "0000" ? "success" : "fail",
        message: `승인 뒤 주문이 이미 취소돼 카드 자동 취소 [${c.resultCd}] ${c.resultMsg}${c.resultCd === "0000" ? "" : " — 수기 취소 필요"}`,
        pgTid: approval.tid ?? tid,
        payload: { approval, cancel: c },
      });
      if (c.resultCd !== "0000") await flagCardRefund({ what: `취소된 주문 ${order.orderNumber}`, tid: approval.tid ?? tid, linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}` });
      return htmlRedirect(failRedirect(order.id, c.resultCd === "0000" ? "주문이 이미 취소돼 결제를 취소했어요. 다시 주문해 주세요." : "주문이 이미 취소됐어요. 결제 취소는 고객센터에서 도와드릴게요."));
    }
    // 결제 완료 → 해당 샵 셀러에게 주문접수 알림톡 (실패해도 결제 처리에 영향 없음)
    await notifyOrderPlacedToSeller(order.id).catch((e) => console.error("[seedpay] 주문접수 알림톡 오류:", e));
    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "approval",
      status: "success",
      message: `SeedPay 결제 완료 amount=${amount}`,
      pgTid: approval.tid ?? tid,
      payload: approval,
    });
    // 구매자에게 주문 완료 인앱 알림 (실패해도 결제 흐름은 막지 않음)
    // 2026-12-09 결제가 끝난 상품은 구매자 장바구니에서 지운다(실패해도 결제 처리는 그대로)
    await clearPaidCartItems(order.id);
    await notifyOrderPaid(order.id).catch(() => {});

    return htmlRedirect(successRedirect(order.id));
  } catch (e: any) {
    // 승인 요청이 깨진 건 카드사에는 승인이 잡혀 있을 수 있으므로 반드시 망취소한다.
    // 망취소까지 실패하면 수기 처리 대상이므로 결과를 로그에 남긴다.
    const current = await prisma.order.findUnique({ where: { id: order.id }, select: { paymentStatus: true } });
    if (current?.paymentStatus === "COMPLETED") return htmlRedirect(successRedirect(order.id));
    const netCancel = netCancelUrl
      ? await requestNetCancel(netCancelUrl, tid, mId, "승인 요청 오류 망취소")
      : null;
    if (netCancel?.ok) await markOrderFailed(order.id, "망취소 확인", true);
    else await flagPaymentReview(order);
    await logPayment({
      orderId: order.id,
      provider: "seedpay",
      stage: "approval",
      status: "fail",
      message:
        `승인 요청 예외: ${e?.message ?? "unknown"}` +
        (netCancel ? ` / 망취소 ${netCancel.ok ? "성공" : "실패"}` : " / 망취소 URL 없음"),
      pgTid: tid || null,
      payload: { netCancelTriggered: !!netCancelUrl, netCancel },
    });
    return htmlRedirect(failRedirect(order.id, netCancel?.ok ? "승인 취소 완료" : "승인 여부 확인 중입니다. 주문 상태를 확인해 주세요."));
  }
}

async function markOrderFailed(orderId: string, reason: string, confirmed = false) {
  // 주문 생성 시 선점했던 재고·캠페인 카운터·커미션을 함께 되돌린다.
  // 방어선 2(이미 결제완료된 주문은 실패로 덮어쓰지 않음)와 중복 호출 방어(/result 2회 호출 시
  // 재고가 두 번 복원되는 문제)는 voidPendingOrder 가 조건부 상태 전이로 처리한다.
  const result = await voidPendingOrder(orderId, {
    pgAuthData: JSON.stringify({ failed: true, reason }),
  }, confirmed ? "seedpay" : null);
  if (result === "COMPLETED") {
    console.warn(`[seedpay/result] markOrderFailed 무시 — 이미 결제완료 (orderId=${orderId}, reason=${reason})`);
  }
}

function htmlRedirect(url: string) {
  const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><title>결제 처리 중</title></head>
<body>
<script>
(function(){
  var target = ${JSON.stringify(url)};
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.location.href = target;
      window.close();
      return;
    }
    if (window.top && window.top !== window.self) {
      window.top.location.href = target;
      return;
    }
  } catch (e) {}
  window.location.href = target;
})();
</script>
<p>결제 결과를 처리 중입니다. 이동되지 않으면 <a href="${url}">여기</a>를 클릭하세요.</p>
</body></html>`;
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
