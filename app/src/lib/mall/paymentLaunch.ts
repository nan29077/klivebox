import { prisma } from "@/lib/prisma";
import { integrationMessage } from "@/lib/integrations";
import { buildPayRequestHash, ensureSeedpayConfigured, getEdiDate, sanitizePgText, seedpayConfig } from "@/lib/seedpay";


// 폐쇄몰 주문 SeedPay 결제창 호출(전체 페이지). 알림톡 충전 결제와 같은 방식.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const page = (body: string) =>
  new Response(`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>결제</title></head><body style="margin:0;font-family:sans-serif">${body}</body></html>`, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
const failure = (msg: string, back = "/mall/my") =>
  page(`<div style="padding:32px 20px;text-align:center;color:#374151"><p style="color:#c2185b;font-weight:700">결제창을 열지 못했어요</p><p>${esc(msg)}</p><a href="${esc(back)}" style="color:#0050c8">주문 내역으로</a></div>`);

export async function launchMallPayment(request: Request, scope: { userId?:string; orderId?:string; groupSellerId?:string; back?:string }) {
  const fail = (message:string) => failure(message,scope.back);
  const url = new URL(request.url);
  const orderId = scope.orderId || url.searchParams.get("orderId");
  if (!orderId) return fail("주문 번호가 없습니다.");
  const userId=scope.userId;
  if (!userId) return fail("로그인이 필요합니다.");
  try {
    ensureSeedpayConfigured();
  } catch {
    // 2026-11-27: 내부 설정 이름 대신 '결제 준비 중' 안내(손님용)
    return fail(integrationMessage("seedpay", "customer"));
  }
  const order = await prisma.mallOrder.findFirst({ where: { id: orderId, userId, groupSellerId:scope.groupSellerId ?? null }, include: { items: { take: 2 } } });
  if (!order) return fail("주문을 찾을 수 없습니다.");
  if (order.status !== "PENDING") return fail("이미 결제했거나 취소된 주문입니다.");
  if (order.pgTid) return fail("결제 승인 결과를 확인 중이에요. 잠시 후 주문 내역을 확인해 주세요.");
  const goodsAmt = Number(order.finalAmount);
  if (!(goodsAmt > 0)) return fail("결제할 금액이 없습니다.");
  const count = await prisma.mallOrderItem.count({ where: { orderId } });
  const first = order.items[0]?.productName ?? "상품";
  const ediDate = getEdiDate();
  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || url.origin;
  const dbUser = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, phone: true } });
  const fields: Record<string, string> = {
    mid: seedpayConfig.mid,
    method: "CARD",
    goodsNm: sanitizePgText(count > 1 ? `${first} 외 ${count - 1}건` : first, 40, "K 라이브 박스 상품"),
    ordNo: order.orderNumber.replace(/[^A-Za-z0-9]/g, ""),
    goodsAmt: String(goodsAmt),
    ordNm: sanitizePgText(order.receiverName || dbUser?.name, 20, "구매자"),
    ordEmail: dbUser?.email ?? "",
    ordTel: (order.receiverPhone || dbUser?.phone || "").replace(/[^0-9]/g, "").slice(0, 11),
    ordIp: "",
    mbsUsrId: userId.slice(0, 20),
    mbsReserved: order.id,
    ediDate,
    hashString: buildPayRequestHash(ediDate, goodsAmt),
    returnUrl: `${origin}/api/mall/pay/result`,
  };
  const action = `${seedpayConfig.isProduction ? "https://pay.seedpayments.co.kr" : "https://devpay.seedpayments.co.kr"}/payment/v1/view/request`;
  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  return page(`<div id="l" style="padding:32px;text-align:center;color:#6b7280">결제창을 여는 중입니다…</div><form id="f" method="post" action="${esc(action)}" accept-charset="UTF-8">${inputs}</form><script>try{document.getElementById("f").submit()}catch(e){document.getElementById("l").innerText="결제 호출 실패: "+e.message}</script>`);
}
