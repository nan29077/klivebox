import { prisma } from "@/lib/prisma";
import { buildPayRequestHash, verifiedSeedpayResult, requestApproval, requestNetCancel } from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { flagCardRefund } from "@/lib/paymentReview";
import { CHARGE_KIND, CHARGE_STATUS, completeCardCharge, failCardCharge } from "@/lib/live/pointCharge";

export const dynamic = "force-dynamic";

// 자체 송출 포인트 카드 충전 SeedPay 콜백(2026-12-20) — 알림톡 충전 콜백과 같은 방어선.
// 1) 서명 검증 → 2) 금액 교차검증 → 3) 승인 API → 4) PENDING→PAID 전이 + 포인트 지급(한 트랜잭션, 중복 콜백에도 1회)
// 결제가 끝나면 최고관리자·셀러(채널이면 대표)에게 종 알림. 결과는 결제를 시작한 화면(?pointCharge=success|fail)으로 돌려보낸다.
export async function POST(request: Request) {
  const form = await request.formData();
  const get = (k: string) => form.get(k)?.toString() ?? "";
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

  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || new URL(request.url).origin;
  let charge = mbsReserved ? await prisma.livePointCharge.findUnique({ where: { id: mbsReserved } }) : null;
  if (!charge && ordNo) charge = await prisma.livePointCharge.findUnique({ where: { id: ordNo } });
  if (charge && charge.kind !== CHARGE_KIND.CARD) charge = null;
  const back = (q: string) => {
    const base = charge?.returnPath || "/seller/live";
    return `${origin}${base}${base.includes("?") ? "&" : "?"}${q}`;
  };
  const ok = (points: number) => back(`pointCharge=success&points=${points}`);
  const fail = (msg: string) => back(`pointCharge=fail&msg=${encodeURIComponent(msg)}`);

  if (charge && charge.status === CHARGE_STATUS.PAID) {
    await logPayment({ provider: "seedpay", stage: "result", status: "info", message: `[송출포인트충전 ${charge.id}] 중복 콜백 무시 (이미 결제완료) resultCd=${resultCd}`, pgTid: tid || charge.pgTid || null });
    return htmlRedirect(ok(charge.points));
  }
  if (resultCd !== "0000") {
    if (charge) await failCardCharge(charge.id, `결제 인증 실패 [${resultCd}] ${resultMsg}`.trim(), tid || null);
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: `[송출포인트충전 ${charge?.id ?? "?"}] 인증 실패 [${resultCd}] ${resultMsg}`, pgTid: tid || null });
    return htmlRedirect(fail(resultMsg || "결제 인증 실패"));
  }
  if (!charge) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: "[송출포인트충전] CHARGE_NOT_FOUND", pgTid: tid || null });
    return htmlRedirect(fail("충전 요청을 찾을 수 없어요."));
  }
  if (!verifiedSeedpayResult(tid, mId, ediDate, amount, ordNo, signData, [charge.id])) {
    await failCardCharge(charge.id, "결제 인증 정보 불일치", tid || null);
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: `[송출포인트충전 ${charge.id}] 결제 인증 정보 불일치`, pgTid: tid || null });
    return htmlRedirect(fail("결제 인증 정보를 확인할 수 없어요."));
  }
  if (charge.totalAmount !== Number(amount)) {
    await failCardCharge(charge.id, `결제 금액 불일치(결제 ${amount}원 / 요청 ${charge.totalAmount}원)`, tid || null);
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: `[송출포인트충전 ${charge.id}] AMOUNT_MISMATCH paid=${amount} expected=${charge.totalAmount}`, pgTid: tid || null });
    return htmlRedirect(fail("결제 금액이 맞지 않아요."));
  }

  try {
    const approval = await requestApproval(approvalUrl, { nonce, tid, mid: mId, goodsAmt: amount, ediDate, mbsReserved, hashString: buildPayRequestHash(ediDate, amount), payData }, ordNo);
    if (approval.resultCd !== "0000") {
      await failCardCharge(charge.id, `승인 실패 [${approval.resultCd}] ${approval.resultMsg ?? ""}`.trim(), approval.tid ?? tid);
      await logPayment({ provider: "seedpay", stage: "approval", status: "fail", message: `[송출포인트충전 ${charge.id}] 승인 실패 [${approval.resultCd}] ${approval.resultMsg}`, pgTid: approval.tid ?? tid, payload: approval });
      return htmlRedirect(fail(approval.resultMsg || "승인 실패"));
    }
    // 승인이 났으면 카드 결제는 이미 이뤄졌으므로, 앞서 실패로 적힌 건이어도 포인트를 넣는다(PENDING·FAILED → PAID)
    const r = await completeCardCharge(charge.id, approval.tid ?? tid);
    await logPayment({
      provider: "seedpay", stage: "approval", status: "success",
      message: `[송출포인트충전 ${charge.id}] 결제 완료 amount=${amount} points=${charge.points}${r.credited ? "" : " (포인트는 앞선 콜백에서 반영됨)"}`,
      pgTid: approval.tid ?? tid, payload: approval,
    });
    return htmlRedirect(ok(charge.points));
  } catch (e: any) {
    // 승인 요청이 깨지면 카드사에는 승인이 잡혀 있을 수 있으므로 반드시 망취소한다
    const netCancel = netCancelUrl ? await requestNetCancel(netCancelUrl, tid, mId, "승인 요청 오류 망취소") : null;
    await failCardCharge(charge.id, `승인 요청 오류${netCancel ? ` / 망취소 ${netCancel.ok ? "성공" : "실패"}` : ""}`, tid || null);
    await logPayment({
      provider: "seedpay", stage: "approval", status: "fail",
      message: `[송출포인트충전 ${charge.id}] 승인 요청 예외: ${e?.message ?? "unknown"}` + (netCancel ? ` / 망취소 ${netCancel.ok ? "성공" : "실패"}` : " / 망취소 URL 없음"),
      pgTid: tid || null, payload: { netCancelTriggered: !!netCancelUrl, netCancel },
    });
    if (!netCancel?.ok) await flagCardRefund({ what: "자체 송출 포인트 충전", tid, linkUrl: "/admin/live-costs", unknown: true });
    return htmlRedirect(fail("승인 요청 실패"));
  }
}

function htmlRedirect(url: string) {
  const safe = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><title>결제 처리 중</title></head>
<body>
<script>
(function(){
  var target = ${JSON.stringify(url).replace(/</g, "\\u003c")};
  try {
    if (window.opener && !window.opener.closed) { window.opener.location.href = target; window.close(); return; }
    if (window.top && window.top !== window.self) { window.top.location.href = target; return; }
  } catch (e) {}
  window.location.href = target;
})();
</script>
<p>결제 결과를 처리 중입니다. 이동되지 않으면 <a href="${safe}">여기</a>를 클릭하세요.</p>
</body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
