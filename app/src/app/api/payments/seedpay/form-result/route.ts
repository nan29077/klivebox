import { prisma } from "@/lib/prisma";
import {
  buildPayRequestHash,
  verifiedSeedpayResult,
  requestApproval,
  requestCancel,
  requestNetCancel,
} from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { flagCardRefund } from "@/lib/paymentReview";
import { getAppOrigin } from "@/lib/appOrigin";
import { isPaidAmountMatched, shouldIgnorePaymentCallback } from "@/lib/formPayGuard";
import { SHIPPING_STATUS_AWAITING, SHIPPING_STATUS_PAID } from "@/lib/shopOrderForm";
import { BUYER_NOTICE, sendBuyerOrderNotice } from "@/lib/buyerOrderNotify";
import { formShippingNotice } from "@/lib/shippingBundle";

export const dynamic = "force-dynamic";

// 셀러샵 카드 결제 주문서 전용 결제 결과 콜백.
// 기존 주문(Order) 결제 콜백(result/route.ts)과 분리해 두어 서로 영향이 없도록 한다.
//
// 멱등성: 이미 PAID 인 주문서는 중복 콜백(인증토큰 재사용으로 인한 resultCd=9999 등)이 와도
// 절대 실패로 덮어쓰지 않는다. (2026-06 결제-주문상태 불일치 사고와 동일한 패턴 방지)
export async function POST(request: Request) {
  const form = await request.formData();
  const get = (k: string) => (form.get(k)?.toString() ?? "");

  const resultCd = get("resultCd");
  const resultMsg = get("resultMsg");
  const nonce = get("nonce");
  const tid = get("tid");
  const mId = get("mId") || get("mid");
  const ordNo = get("orderId") || get("ordNo");
  const amount = get("amount") || get("goodsAmt");
  const ediDate = get("ediDate");
  const payData = get("payData");
  const signData = get("signData");
  const approvalUrl = get("approvalUrl");
  const netCancelUrl = get("netCancelUrl");
  const mbsReserved = get("mbsReserved");

  const origin = getAppOrigin(request);

  const order = mbsReserved
    ? await prisma.socialOrder.findUnique({ where: { id: mbsReserved } })
    : null;

  const doneUrl = (status: "success" | "fail", msg?: string) =>
    `${origin}/pay/form/${order?.payToken ?? ""}/done?status=${status}` +
    (msg ? `&msg=${encodeURIComponent(msg)}` : "");

  // 멱등성 가드 — 이미 결제완료면 중복 콜백을 무시한다 (2026-06 사고 방지)
  if (order && shouldIgnorePaymentCallback(order.paymentStatus)) {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "info",
      message: `[주문서] 중복 콜백 무시 (이미 결제완료) resultCd=${resultCd} socialOrderId=${order.id}`,
      pgTid: tid || order.pgTid || null,
    });
    return htmlRedirect(doneUrl("success"));
  }

  if (resultCd !== "0000") {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: `[주문서] 인증 실패 [${resultCd}] ${resultMsg} socialOrderId=${order?.id ?? "-"}`,
      pgTid: tid || null,
    });
    return htmlRedirect(doneUrl("fail", resultMsg || "결제 인증 실패"));
  }

  if (!order) {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: "[주문서] SOCIAL_ORDER_NOT_FOUND",
      pgTid: tid || null,
    });
    return htmlRedirect(doneUrl("fail", "주문 매핑 실패"));
  }

  if (!verifiedSeedpayResult(tid, mId, ediDate, amount, ordNo, signData, [("SF" + order.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 40)])) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: "결제 인증 정보 불일치", pgTid: tid || null });
    return htmlRedirect(doneUrl("fail", "결제 인증 정보를 확인할 수 없어요."));
  }
  const expectedAmount = Math.round(Number(order.amount ?? 0));
  if (!isPaidAmountMatched(expectedAmount, amount)) {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: `[주문서] AMOUNT_MISMATCH paid=${amount} expected=${expectedAmount} socialOrderId=${order.id}`,
      pgTid: tid || null,
    });
    return htmlRedirect(doneUrl("fail", "결제 금액 불일치"));
  }

  // 2026-12-03 이미 취소된 주문서(환불 완료 등)는 승인하지 않는다 — 결제 시작(form-launch) 때의 차단과 같은 기준.
  // 승인 API 를 부르지 않으면 카드 결제가 확정되지 않는다(인증만 된 상태로 끝남).
  if (order.cancelStatus === "COMPLETED") {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "warn",
      message: `[주문서] 취소된 주문서라 승인하지 않음 resultCd=${resultCd} socialOrderId=${order.id}`,
      pgTid: tid || null,
    });
    return htmlRedirect(doneUrl("fail", "취소된 주문서라 결제하지 않았어요."));
  }

  const approvalHash = buildPayRequestHash(ediDate, amount);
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
    }, ordNo);
    if (!approval.resultCd) throw new Error("승인 결과 누락");
    if (approval.resultCd !== "0000") {
      await logPayment({
        provider: "seedpay",
        stage: "approval",
        status: "fail",
        message: `[주문서] 승인 실패 [${approval.resultCd}] ${approval.resultMsg} socialOrderId=${order.id}`,
        pgTid: approval.tid ?? tid,
        payload: approval,
      });
      return htmlRedirect(doneUrl("fail", approval.resultMsg || "승인 실패"));
    }

    // 결제 완료 → 주문서 상태 자동 전환.
    // 2026-12-03 조건부 저장 — 승인하는 사이 주문서가 취소됐으면 결제 완료로 바꾸지 않는다.
    const marked = await prisma.socialOrder.updateMany({
      where: {
        id: order.id,
        // MySQL에서 NULL != 'PAID'는 NULL(false)이므로 paymentStatus=null인 기존 주문서도 포함
        OR: [{ paymentStatus: null }, { NOT: { paymentStatus: "PAID" } }],
        AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }],
      },
      data: {
        paymentStatus: "PAID",
        status: "CONFIRMED",
        // 승인하는 사이 셀러가 금액을 고쳤더라도 정산은 실제로 결제된 금액으로 한다
        amount: Math.round(Number(amount)),
        pgTid: approval.tid ?? tid,
        // 할부개월("00"=일시불) — 할부 건 부분취소 제한 안내에 쓴다 (lib/socialOrderInstallment.ts)
        pgQuotaMon: /^\d{1,2}$/.test(String(approval.quotaMon ?? "").trim())
          ? String(approval.quotaMon).trim().padStart(2, "0")
          : null,
        paidAt: new Date(),
      },
    });
    if (marked.count !== 1) {
      const current = await prisma.socialOrder.findUnique({
        where: { id: order.id },
        select: { paymentStatus: true, cancelStatus: true, pgTid: true },
      });
      // 주문서가 그사이 취소됐다 — 방금 승인된 카드 결제를 바로 취소한다(일반 주문 결제와 같은 방식).
      // 창을 두 개 열어 두 번 결제했으면(이미 다른 거래로 결제 완료) 나중 결제를 취소한다.
      // (같은 거래의 콜백이 먼저 결제 완료로 저장한 경우는 예전처럼 아래로 그대로 진행한다)
      const paidTwice = current?.paymentStatus === "PAID" && !!current.pgTid && current.pgTid !== (approval.tid ?? tid);
      if (paidTwice || (current?.cancelStatus === "COMPLETED" && current.paymentStatus !== "PAID")) {
        const c = await requestCancel({ tid: approval.tid ?? tid, ccAmt: Number(amount), ccMsg: paidTwice ? "중복 결제 자동 취소" : "취소된 주문서 결제 자동 취소", partCanFlg: "0" })
          .catch((err: any) => ({ resultCd: "ERR", resultMsg: String(err?.message ?? err) }));
        await logPayment({
          provider: "seedpay",
          stage: "cancel",
          status: c.resultCd === "0000" ? "success" : "fail",
          message:
            `[주문서] ${paidTwice ? "이미 결제된 주문서의 중복 결제" : "승인 뒤 주문서가 이미 취소돼"} 카드 자동 취소 [${c.resultCd}] ${c.resultMsg} socialOrderId=${order.id}` +
            (c.resultCd === "0000" ? "" : " — 수기 취소 필요"),
          pgTid: approval.tid ?? tid,
          payload: { approval, cancel: c },
        });
        if (c.resultCd !== "0000") {
          await flagCardRefund({ what: paidTwice ? "이미 결제된 셀러샵 주문서" : "취소된 셀러샵 주문서", tid: approval.tid ?? tid, linkUrl: "/admin/social-orders" });
        }
        // 먼저 결제한 건은 정상이므로 완료 화면을 보여 준다.
        if (paidTwice) return htmlRedirect(doneUrl("success"));
        return htmlRedirect(
          doneUrl(
            "fail",
            c.resultCd === "0000"
              ? "주문서가 이미 취소돼 결제를 취소했어요."
              : "주문서가 이미 취소됐어요. 결제 취소는 셀러에게 문의해 주세요.",
          ),
        );
      }
    }

    // 배송 상태를 '결제 완료' 로 올린다. 그 다음(배송 대기 → 배송중 …)은 셀러가 직접 바꾼다.
    // 셀러가 이미 손을 댄 주문서는 뒤늦은 콜백이 되돌리지 않도록 아직 대기 상태인 건만 바꾼다.
    await prisma.socialOrder.updateMany({
      where: {
        id: order.id,
        // 아직 셀러가 손대지 않은 상태에서만 올린다.
        // "PENDING" 은 '결제 대기' 단계가 없던 시절의 옛 기본값이다.
        OR: [
          { shippingStatus: null },
          { shippingStatus: SHIPPING_STATUS_AWAITING },
          { shippingStatus: "PENDING" },
        ],
      },
      data: { shippingStatus: SHIPPING_STATUS_PAID },
    });

    // 결제 시점 수수료율 스냅샷 저장 (정산 요율 변경 시 과거 주문서 소급 방지)
    try {
      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { id: order.sellerId },
        select: { commissionRate: true },
      });
      if (sellerProfile?.commissionRate != null) {
        await prisma.socialOrder.update({
          where: { id: order.id },
          data: { settlementRateSnapshot: sellerProfile.commissionRate } as any,
        });
      }
    } catch { /* 스냅샷 저장 실패는 결제에 영향 없음 */ }

    // 구매자에게 결제 완료 알림 (실패해도 결제는 이미 끝났으므로 무시한다)
    {
      const shop = await prisma.sellerProfile
        .findUnique({ where: { id: order.sellerId }, select: { shopName: true } })
        .catch(() => null);
      await sendBuyerOrderNotice(prisma, {
        kind: BUYER_NOTICE.PAID,
        shippingNotice: await formShippingNotice(order.id),
        orderId: order.id,
        buyerUserId: order.buyerUserId,
        shopName: shop?.shopName,
        isCard: true,
        amount: Number(amount) || null,
      });
    }

    await logPayment({
      provider: "seedpay",
      stage: "approval",
      status: "success",
      message: `[주문서] 결제 완료 amount=${amount} socialOrderId=${order.id}`,
      pgTid: approval.tid ?? tid,
      payload: approval,
    });

    return htmlRedirect(doneUrl("success"));
  } catch (e: any) {
    // 결제 완료로 저장한 뒤에 난 오류(알림 등)면 카드 결제를 되돌리지 않는다.
    const current = await prisma.socialOrder.findUnique({ where: { id: order.id }, select: { paymentStatus: true, pgTid: true } }).catch(() => null);
    if (current?.paymentStatus === "PAID" && current.pgTid === tid) return htmlRedirect(doneUrl("success"));
    // 승인 요청이 깨진 건 카드사에는 승인이 잡혀 있을 수 있으므로 반드시 망취소한다.
    // 망취소까지 실패하면 수기 처리 대상이므로 결과를 로그에 남긴다.
    const netCancel = netCancelUrl
      ? await requestNetCancel(netCancelUrl, tid, mId, "승인 요청 오류 망취소")
      : null;
    await logPayment({
      provider: "seedpay",
      stage: "approval",
      status: "fail",
      message:
        `[주문서] 승인 요청 예외: ${e?.message ?? "unknown"} socialOrderId=${order.id}` +
        (netCancel ? ` / 망취소 ${netCancel.ok ? "성공" : "실패"}` : " / 망취소 URL 없음"),
      pgTid: tid || null,
      payload: { netCancelTriggered: !!netCancelUrl, netCancel },
    });
    if (!netCancel?.ok) await flagCardRefund({ what: "셀러샵 주문서", tid, linkUrl: "/admin/social-orders", unknown: true });
    return htmlRedirect(doneUrl("fail", "승인 요청 실패"));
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
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
