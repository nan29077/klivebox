import { auth } from "@/lib/auth";
import { integrationMessage } from "@/lib/integrations";
import { prisma } from "@/lib/prisma";
import { checkPayGate } from "@/lib/formPayGuard";
import {
  buildPayRequestHash,
  ensureSeedpayConfigured,
  getEdiDate,
  sanitizePgText,
  seedpayConfig,
} from "@/lib/seedpay";
import { ORDER_TYPE, normalizeOrderType } from "@/lib/shopOrderForm";
import { getAppOrigin } from "@/lib/appOrigin";
import { refreshFormShipping } from "@/lib/shippingBundle";

export const dynamic = "force-dynamic";

// 셀러샵 카드 결제 주문서 전용 결제창 호출.
// 셀러가 전달한 결제 링크(payToken)로 구매자가 직접 결제한다.
// 기존 주문(Order) 결제 흐름(launch/result)은 건드리지 않는다.
//
// ★ 본인 확인 (2026-08 변경)
//   여기가 실제 차단 지점이다. 화면(FormPayClient)의 안내와 별개로,
//   서버에서 로그인 여부와 주문서 작성자 일치를 다시 확인한다.
//   화면을 우회해 이 주소를 직접 열어도 결제창이 뜨지 않는다.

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
    `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>결제</title></head><body style="margin:0;padding:0;font-family:sans-serif;">${body}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

function errorPage(msg: string) {
  return htmlResponse(`<div style="padding:24px;color:#c00;">결제 페이지 호출 실패: ${escapeHtml(msg)}</div>`);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const isFull = url.searchParams.get("full") === "1";

  if (!token) return errorPage("결제 토큰이 필요합니다.");

  try {
    ensureSeedpayConfigured();
  } catch {
    // 2026-11-27: 내부 설정 이름 대신 '결제 준비 중' 안내(주문서 결제는 손님)
    return errorPage(integrationMessage("seedpay", "customer"));
  }

  const order = await prisma.socialOrder.findUnique({ where: { payToken: token } });
  if (!order) return errorPage("결제 정보를 찾을 수 없습니다.");
  if (normalizeOrderType(order.orderType) !== ORDER_TYPE.CARD) {
    return errorPage("카드 결제 주문서가 아닙니다.");
  }
  // ── 결제 가능 여부 (결제완료 · 취소 · 로그인 · 본인 · 금액) ──
  // 화면과 같은 규칙을 쓰되, 실제 차단은 여기서 한다.
  const session = await auth();
  const viewerId = (session?.user?.id as string | undefined) ?? null;

  const gate = checkPayGate({
    viewerId,
    ownerId: order.buyerUserId,
    paymentStatus: order.paymentStatus,
    amount: order.amount != null ? Number(order.amount) : null,
    cancelStatus: order.cancelStatus,
  });
  if (!gate.ok) {
    return errorPage(gate.message ?? "결제할 수 없는 주문서입니다.");
  }
  if (gate.claim && viewerId) {
    // 작성자 기록이 없는 옛 주문서 — 지금 로그인한 사람을 작성자로 확정한다.
    // 이후에는 이 계정만 결제할 수 있다.
    await prisma.socialOrder
      .updateMany({
        where: { id: order.id, buyerUserId: null },
        data: { buyerUserId: viewerId },
      })
      .catch(() => {});
  }

  // 주문서를 쓴 뒤 다른 주문을 먼저 결제했을 수 있다 — 배송비를 지금 기준으로 맞춘 금액으로 결제한다
  let payable: number | null;
  try {
    payable = await refreshFormShipping(order.id, { launching: true });
  } catch (e) {
    console.error("[form-launch] 배송비 확인 실패:", (e as Error)?.message ?? e);
    return errorPage("결제 금액을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
  // 결제 화면에서 본 금액과 다르면 알리지 않은 금액을 결제하게 두지 않는다
  const shown = url.searchParams.get("amount");
  if (shown !== null && Number(shown) !== Math.round(payable ?? 0)) {
    return errorPage("배송비가 바뀌어 결제 금액이 달라졌어요. 결제 화면을 새로고침한 뒤 다시 결제해 주세요.");
  }
  const goodsAmt = Math.round(payable ?? 0);

  const ediDate = getEdiDate();
  const hashString = buildPayRequestHash(ediDate, goodsAmt);

  const origin = getAppOrigin(request);
  const returnUrl = isFull
    ? `${origin}/api/payments/seedpay/form-result`
    : `/api/payments/seedpay/form-result`;

  // SeedPay 필드 제한 sanitize (ordNo 는 알파넘메릭만, ordTel 은 숫자 11자리)
  const sanitizedOrdNo = `SF${order.id}`.replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  const sanitizedOrdTel = (order.phone || "").replace(/[^0-9]/g, "").slice(0, 11);
  // 상품명·주문자명에 이모지가 섞이면 시드페이가 요청을 거부한다(2026-10-26 Whitelabel 404) — 정제해서 넘긴다
  const goodsNm = sanitizePgText(order.title, 40, "주문건");
  const ordNm = sanitizePgText(order.name, 40, "구매자");

  const fields: Record<string, string> = {
    mid: seedpayConfig.mid,
    method: "CARD",
    goodsNm,
    ordNo: sanitizedOrdNo,
    goodsAmt: String(goodsAmt),
    ordNm,
    ordEmail: "",
    ordTel: sanitizedOrdTel,
    ordIp: "",
    mbsUsrId: order.sellerId.slice(0, 20),
    // 결과 콜백에서 주문서를 찾기 위한 식별자
    mbsReserved: order.id,
    ediDate,
    hashString,
    returnUrl,
  };

  const actionUrl = seedpayConfig.isProduction
    ? "https://pay.seedpayments.co.kr/payment/v1/view/request"
    : "https://devpay.seedpayments.co.kr/payment/v1/view/request";

  const inputs = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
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
