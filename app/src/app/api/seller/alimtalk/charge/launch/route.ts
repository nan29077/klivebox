import { hostRoomSession } from "@/lib/live/hostRoom";
import { audienceOf, integrationMessage } from "@/lib/integrations";
import { prisma } from "@/lib/prisma";
import {
  buildPayRequestHash,
  ensureSeedpayConfigured,
  getEdiDate,
  seedpayConfig,
} from "@/lib/seedpay";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// 알림톡 크레딧 충전용 SeedPay 결제창 호출 HTML.
// 주문 결제(/api/payments/seedpay/launch)와 동일하게 iframe.src 로 same-origin 로드 후
// iframe 내부에서 SeedPay 로 form 자체 submit 한다. (cross-frame target lookup 회피)
// full=1 이면 모바일 전체 페이지 호출 — returnUrl 을 절대 URL 로 준다.

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlResponse(body: string, status = 200) {
  return new Response(
    `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>SeedPay</title></head><body style="margin:0;padding:0;font-family:sans-serif;">${body}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

function errorPage(msg: string) {
  return htmlResponse(
    `<div style="padding:24px;color:#c00;">결제 페이지 호출 실패: ${escapeHtml(msg)}</div>`,
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const chargeId = url.searchParams.get("chargeId");
  const isFull = url.searchParams.get("full") === "1";

  if (!chargeId) return errorPage("chargeId 가 필요합니다.");

  const room = url.searchParams.get("room") || "";
  const session = await hostRoomSession(room, true);
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session?.user) return errorPage("로그인이 필요합니다.");

  try {
    ensureSeedpayConfigured();
  } catch {
    // 2026-11-27: 내부 설정 이름 대신 '연동 준비 중' 안내
    return errorPage(integrationMessage("seedpay", audienceOf(session?.user?.role)));
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email! },
    include: { sellerProfile: true },
  });
  if (!user?.sellerProfile) return errorPage("셀러 계정만 충전할 수 있습니다.");

  const charge = await prisma.alimtalkCharge.findUnique({
    where: { id: chargeId },
    include: { account: true },
  });
  if (!charge) return errorPage("충전 요청을 찾을 수 없습니다.");
  if (charge.account.sellerId !== user.sellerProfile.id) {
    return errorPage("본인 충전 건만 결제할 수 있습니다.");
  }
  if (charge.payStatus === "PAID") return errorPage("이미 결제 완료된 충전 건입니다.");
  // 실패·취소된 충전 건으로 다시 결제하면 승인은 나도 크레딧 반영 조건(PENDING)에 걸릴 수 있다. 새로 충전하게 한다.
  if (charge.payStatus !== "PENDING") return errorPage("만료된 충전 요청입니다. 충전 화면에서 다시 시도해 주세요.");

  const ediDate = getEdiDate();
  const goodsAmt = charge.totalAmount;
  if (goodsAmt <= 0) return errorPage("결제 금액이 유효하지 않습니다.");
  const hashString = buildPayRequestHash(ediDate, goodsAmt);

  const origin =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    new URL(request.url).origin;
  const returnUrl = (isFull ? origin : "") + "/api/seller/alimtalk/charge/result" + (room ? "?room=" + encodeURIComponent(room) : "");

  // ordNo 는 SeedPay 가 특수문자를 거부하므로 알파넘메릭만 남긴다 (cuid 라 사실상 그대로).
  // 결과 매핑은 mbsReserved(= charge.id 원본) 로 한다.
  const fields: Record<string, string> = {
    mid: seedpayConfig.mid,
    method: "CARD",
    goodsNm: `알림톡 크레딧 ${charge.credits}건`,
    ordNo: charge.id.replace(/[^A-Za-z0-9]/g, ""),
    goodsAmt: String(goodsAmt),
    ordNm: user.name || "셀러",
    ordEmail: user.email || "",
    ordTel: (user.phone || "").replace(/[^0-9]/g, "").slice(0, 11),
    ordIp: "",
    mbsUsrId: user.id.slice(0, 20),
    mbsReserved: charge.id,
    ediDate,
    hashString,
    returnUrl,
  };

  const actionUrl = seedpayConfig.isProduction
    ? "https://pay.seedpayments.co.kr/payment/v1/view/request"
    : "https://devpay.seedpayments.co.kr/payment/v1/view/request";

  const inputs = Object.entries(fields)
    .map(
      ([k, v]) =>
        `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`,
    )
    .join("\n");

  return htmlResponse(`
<div id="loading" style="padding:24px;color:#666;text-align:center;">결제 페이지를 불러오는 중입니다...</div>
<form id="seedpay_form" method="post" action="${escapeHtml(actionUrl)}" accept-charset="UTF-8">
${inputs}
</form>
<script>
(function(){
  try { document.getElementById("seedpay_form").submit(); }
  catch (e) {
    document.getElementById("loading").innerText = "결제 호출 실패: " + e.message;
  }
})();
</script>`);
}
