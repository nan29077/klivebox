import { studioReturnPath } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import {
  buildPayRequestHash,
  verifiedSeedpayResult,
  requestApproval,
  requestNetCancel,
} from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { flagCardRefund } from "@/lib/paymentReview";
import { notifyAdmins } from "@/lib/notifications";

export const dynamic = "force-dynamic";

// 알림톡 크레딧 충전 SeedPay 콜백.
// 주문 결제(/api/payments/seedpay/result)와 동일한 방어선:
// 1) signData 검증 → 2) 금액 교차검증 → 3) 승인 API → 4) PENDING→PAID 전이 + 잔액 충전
// 크레딧 반영은 조건부 상태 전이(updateMany where PENDING)로 중복 콜백에도 1회만 이뤄진다.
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

  const origin =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    new URL(request.url).origin;
  const target = await studioReturnPath(new URL(request.url).searchParams.get("room") || "", "alimtalk");
  const successRedirect = (credits: number) =>
    `${origin}${target}charge=success&credits=${credits}`;
  const failRedirect = (msg: string) =>
    `${origin}${target}charge=fail&msg=${encodeURIComponent(msg)}`;

  // ordNo 는 알파넘메릭 sanitize 를 거쳤지만 charge.id(cuid) 는 원래 알파넘메릭이라 동일 값.
  let charge = mbsReserved
    ? await prisma.alimtalkCharge.findUnique({ where: { id: mbsReserved } })
    : null;
  if (!charge && ordNo) {
    charge = await prisma.alimtalkCharge.findUnique({ where: { id: ordNo } });
  }

  // 멱등성 가드: 이미 PAID 인 충전 건은 중복 콜백으로 다시 들어와도 실패 처리하지 않는다.
  if (charge && charge.payStatus === "PAID") {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "info",
      message: `[알림톡충전 ${charge.id}] 중복 콜백 무시 (이미 결제완료) resultCd=${resultCd}`,
      pgTid: tid || charge.pgTid || null,
    });
    return htmlRedirect(successRedirect(charge.credits));
  }

  if (resultCd !== "0000") {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: `[알림톡충전 ${charge?.id ?? "?"}] 인증 실패 [${resultCd}] ${resultMsg}`,
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect(resultMsg || "결제 인증 실패"));
  }

  if (!charge) {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: "[알림톡충전] CHARGE_NOT_FOUND",
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect("충전 요청 매핑 실패"));
  }
  if (!verifiedSeedpayResult(tid, mId, ediDate, amount, ordNo, signData, [charge.id])) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: "결제 인증 정보 불일치", pgTid: tid || null });
    return htmlRedirect(failRedirect("결제 인증 정보를 확인할 수 없어요."));
  }
  if (charge.totalAmount !== Number(amount)) {
    await logPayment({
      provider: "seedpay",
      stage: "result",
      status: "fail",
      message: `[알림톡충전 ${charge.id}] AMOUNT_MISMATCH paid=${amount} expected=${charge.totalAmount}`,
      pgTid: tid || null,
    });
    return htmlRedirect(failRedirect("결제 금액 불일치"));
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
    if (approval.resultCd !== "0000") {
      await markChargeFailed(charge.id);
      await logPayment({
        provider: "seedpay",
        stage: "approval",
        status: "fail",
        message: `[알림톡충전 ${charge.id}] 승인 실패 [${approval.resultCd}] ${approval.resultMsg}`,
        pgTid: approval.tid ?? tid,
        payload: approval,
      });
      return htmlRedirect(failRedirect(approval.resultMsg || "승인 실패"));
    }

    // 아직 PAID 가 아닌 건만 PAID 로 전이하고, 전이에 성공한 콜백만 크레딧을 더한다 (중복 반영 방지).
    // FAILED 도 포함한다 — 승인 API 가 성공했다면 카드 결제는 이미 이뤄졌으므로 크레딧을 빠뜨리면 안 된다.
    const credited = await prisma.$transaction(async (tx) => {
      const updated = await tx.alimtalkCharge.updateMany({
        where: { id: charge!.id, payStatus: { in: ["PENDING", "FAILED"] } },
        data: { payStatus: "PAID", pgTid: approval.tid ?? tid },
      });
      if (updated.count === 0) return false;
      await tx.alimtalkAccount.update({
        where: { id: charge!.accountId },
        data: { balance: { increment: charge!.credits } },
      });
      return true;
    });

    // 2026-12-20 최고관리자에게 충전 결제 알림(같은 건은 한 번만)
    if (credited) {
      const seller = await prisma.alimtalkAccount.findUnique({ where: { id: charge.accountId }, select: { balance: true, seller: { select: { shopName: true } } } }).catch(() => null);
      await notifyAdmins({
        title: "알림톡 충전 카드 결제",
        message: `${seller?.seller.shopName ?? "셀러"} · ${charge.totalAmount.toLocaleString()}원 결제(부가세 ${charge.vat.toLocaleString()}원 포함) · ${charge.credits.toLocaleString()}건 충전${seller ? ` · 잔여 ${seller.balance.toLocaleString()}건` : ""}`,
        type: "system",
        linkUrl: "/admin/alimtalk?tab=charges",
        eventKey: `alimtalk-charge-paid-${charge.id}`,
      });
    }

    await logPayment({
      provider: "seedpay",
      stage: "approval",
      status: "success",
      message: `[알림톡충전 ${charge.id}] 결제 완료 amount=${amount} credits=${charge.credits}${credited ? "" : " (크레딧은 선행 콜백에서 반영됨)"}`,
      pgTid: approval.tid ?? tid,
      payload: approval,
    });

    return htmlRedirect(successRedirect(charge.credits));
  } catch (e: any) {
    // 승인 요청이 깨진 건 카드사에는 승인이 잡혀 있을 수 있으므로 반드시 망취소한다.
    // 망취소까지 실패하면 수기 처리 대상이므로 결과를 로그에 남긴다.
    const netCancel = netCancelUrl
      ? await requestNetCancel(netCancelUrl, tid, mId, "승인 요청 오류 망취소")
      : null;
    await markChargeFailed(charge.id);
    await logPayment({
      provider: "seedpay",
      stage: "approval",
      status: "fail",
      message:
        `[알림톡충전 ${charge.id}] 승인 요청 예외: ${e?.message ?? "unknown"}` +
        (netCancel ? ` / 망취소 ${netCancel.ok ? "성공" : "실패"}` : " / 망취소 URL 없음"),
      pgTid: tid || null,
      payload: { netCancelTriggered: !!netCancelUrl, netCancel },
    });
    if (!netCancel?.ok) await flagCardRefund({ what: "알림톡 충전", tid, linkUrl: "/admin/alimtalk?tab=charges", unknown: true });
    return htmlRedirect(failRedirect("승인 요청 실패"));
  }
}

// 결제완료(PAID) 건은 절대 실패로 덮어쓰지 않는다.
async function markChargeFailed(chargeId: string) {
  await prisma.alimtalkCharge.updateMany({
    where: { id: chargeId, payStatus: "PENDING" },
    data: { payStatus: "FAILED" },
  });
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
