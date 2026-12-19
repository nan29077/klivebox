import { auth } from "@/lib/auth";
import { audienceOf, integrationMessage } from "@/lib/integrations";
import { prisma } from "@/lib/prisma";
import { buildPayRequestHash, ensureSeedpayConfigured, getEdiDate, seedpayConfig } from "@/lib/seedpay";
import { CHARGE_KIND, CHARGE_STATUS, pointPayer } from "@/lib/live/pointCharge";

export const dynamic = "force-dynamic";

// 자체 송출 포인트 카드 충전 결제창(2026-12-20) — 알림톡 충전 결제창과 같은 방식.
// iframe.src 로 같은 사이트에서 불러온 뒤 iframe 안에서 SeedPay 로 form 을 보낸다. full=1 이면 모바일 전체 화면(returnUrl 절대 주소).

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function htmlResponse(body: string, status = 200) {
  return new Response(
    `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>SeedPay</title></head><body style="margin:0;padding:0;font-family:sans-serif;">${body}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

const errorPage = (msg: string) => htmlResponse(`<div style="padding:24px;color:#c00;">결제 페이지 호출 실패: ${escapeHtml(msg)}</div>`);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const chargeId = url.searchParams.get("chargeId");
  const isFull = url.searchParams.get("full") === "1";
  if (!chargeId) return errorPage("chargeId 가 필요합니다.");

  const session = await auth();
  if (!session?.user) return errorPage("로그인이 필요합니다.");
  try {
    ensureSeedpayConfigured();
  } catch {
    return errorPage(integrationMessage("seedpay", audienceOf(session.user.role)));
  }
  const payer = await pointPayer(session);
  if (!payer) return errorPage("자체 송출을 쓰는 계정만 충전할 수 있습니다.");

  const charge = await prisma.livePointCharge.findUnique({ where: { id: chargeId } });
  if (!charge || charge.kind !== CHARGE_KIND.CARD) return errorPage("충전 요청을 찾을 수 없습니다.");
  if (charge.sellerId !== payer.walletId || charge.requestedById !== payer.userId) return errorPage("본인 충전 건만 결제할 수 있습니다.");
  if (charge.status === CHARGE_STATUS.PAID) return errorPage("이미 결제 완료된 충전 건입니다.");
  if (charge.status !== CHARGE_STATUS.PENDING) return errorPage("만료된 충전 요청입니다. 충전 창에서 다시 시도해 주세요.");
  if (charge.totalAmount <= 0) return errorPage("결제 금액이 유효하지 않습니다.");

  const user = await prisma.user.findUnique({ where: { id: payer.userId }, select: { id: true, name: true, email: true, phone: true } });
  if (!user) return errorPage("로그인이 필요합니다.");
  const ediDate = getEdiDate();
  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || url.origin;
  const returnUrl = isFull ? `${origin}/api/live-points/charge/result` : `/api/live-points/charge/result`;
  const fields: Record<string, string> = {
    mid: seedpayConfig.mid,
    method: "CARD",
    goodsNm: `자체 송출 포인트 ${charge.points.toLocaleString()}P`,
    ordNo: charge.id.replace(/[^A-Za-z0-9]/g, ""),
    goodsAmt: String(charge.totalAmount),
    ordNm: user.name || "셀러",
    ordEmail: user.email || "",
    ordTel: (user.phone || "").replace(/[^0-9]/g, "").slice(0, 11),
    ordIp: "",
    mbsUsrId: user.id.slice(0, 20),
    mbsReserved: charge.id,
    ediDate,
    hashString: buildPayRequestHash(ediDate, charge.totalAmount),
    returnUrl,
  };
  const actionUrl = seedpayConfig.isProduction
    ? "https://pay.seedpayments.co.kr/payment/v1/view/request"
    : "https://devpay.seedpayments.co.kr/payment/v1/view/request";
  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`).join("\n");
  return htmlResponse(`
<div id="loading" style="padding:24px;color:#666;text-align:center;">결제 페이지를 불러오는 중입니다...</div>
<form id="seedpay_form" method="post" action="${escapeHtml(actionUrl)}" accept-charset="UTF-8">
${inputs}
</form>
<script>
(function(){
  try { document.getElementById("seedpay_form").submit(); }
  catch (e) { document.getElementById("loading").innerText = "결제 호출 실패: " + e.message; }
})();
</script>`);
}
