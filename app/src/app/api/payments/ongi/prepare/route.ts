import { NextResponse } from "next/server";
import { integrationNotReady } from "@/lib/integrations";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildOngiCheckoutUrl, buildOngiMarker, ensureOngiConfigured, ongiCallbackToken, proxyClientIps } from "@/lib/ongi";
import { logPayment } from "@/lib/paymentLog";
import { canAccessOrder } from "@/lib/guestOrder";
import { isPayMethodEnabled, PAY_METHOD } from "@/lib/payMethods";

export const dynamic = "force-dynamic";

// ONGI 간편 계좌결제용 결제창 URL 생성.
// 응답으로 받은 checkoutUrl 로 사용자를 이동시키면 ONGI 결제창이 열린다.
// 비회원 주문은 게스트 쿠키 토큰으로 본인 확인한다. (lib/guestOrder)
export async function POST(request: Request) {
  const session = await auth();

  try {
    ensureOngiConfigured();
  } catch (e: any) {
    await logPayment({
      provider: "ongi",
      stage: "prepare",
      status: "fail",
      message: `ONGI 설정 누락: ${e.message}`,
    });
    // 2026-11-27: 손님에게 내부 설정 이름 대신 '결제 준비 중' 안내
    return integrationNotReady("ongi", session?.user?.role);
  }

  const { orderId } = await request.json();
  if (!orderId) {
    return NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      user: { select: { name: true, phone: true } },
      seller: { select: { enabledPayMethods: true } },
    },
  });
  if (!order) {
    await logPayment({
      orderId,
      provider: "ongi",
      stage: "prepare",
      status: "fail",
      message: "ORDER_NOT_FOUND",
    });
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }
  if (!canAccessOrder(order, session?.user?.id)) {
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "prepare",
      status: "fail",
      message: `OWNERSHIP_MISMATCH session=${session?.user?.id ?? "guest"} order.user=${order.userId ?? "guest"}`,
    });
    return NextResponse.json({ error: "본인 주문만 결제할 수 있습니다." }, { status: 403 });
  }
  if (order.paymentStatus === "COMPLETED") {
    return NextResponse.json({ error: "이미 결제 완료된 주문입니다." }, { status: 400 });
  }
  // 셀러가 꺼 둔 결제수단은 화면에서 숨길 뿐 아니라 여기서도 막는다.
  if (!isPayMethodEnabled(order.seller.enabledPayMethods, PAY_METHOD.BANK)) {
    return NextResponse.json({ error: "이 판매자는 간편계좌 결제를 받지 않습니다." }, { status: 400 });
  }

  const amount = Math.round(Number(order.finalAmount));
  if (amount <= 0) {
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "prepare",
      status: "fail",
      message: `INVALID_AMOUNT amount=${amount}`,
    });
    return NextResponse.json({ error: "결제 금액이 유효하지 않습니다." }, { status: 400 });
  }

  // ONGI 콜백 본문에는 order_code 가 null 로 올 수 있으므로(가맹점 식별자 미공유)
  // callback_url 쿼리스트링으로 주문 id 를 함께 넘긴다.
  // 주의: callback_url 은 결제창 주소에 실려 구매자 브라우저에 보인다(서명 값 t 포함).
  //       그래서 실서버는 ONGI_CALLBACK_IPS(온기 서버 주소 제한)가 있어야 결제창을 연다(lib/ongi ongiCallbackGuardReady).
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    new URL(request.url).origin;
  // t = 주문별 서명 값(2026-11-26 위조 차단). 통지는 이 값이 맞아야 처리한다.
  const cbToken = ongiCallbackToken(order.id);
  if (!cbToken) {
    await logPayment({ orderId: order.id, provider: "ongi", stage: "prepare", status: "fail", message: "서명 키(AUTH_SECRET) 미설정" });
    return NextResponse.json({ error: "결제 설정을 확인하는 중이에요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
  const callbackUrl = `${baseUrl}/api/payments/ongi/callback?orderId=${encodeURIComponent(order.id)}&t=${cbToken}`;
  const returnUrl = `${baseUrl}/checkout/complete?orderId=${encodeURIComponent(order.id)}`;

  const name = order.shippingName || order.user?.name || "구매자";
  const phone = (order.shippingPhone || order.user?.phone || "").replace(/[^0-9]/g, "");
  if (!phone) {
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "prepare",
      status: "fail",
      message: "MISSING_PHONE",
    });
    return NextResponse.json({ error: "결제자 휴대폰 번호가 없습니다." }, { status: 400 });
  }

  // 이 주문이 온기(간편계좌) 결제 시도임을 미리 표시한다.
  // 온기는 구매자가 나중에 실제 이체하는 비동기 입금 방식이라 결제창을 연 뒤 30분을
  // 넘겨 입금하는 것이 정상이다. 콜백 도착 전까지는 pgProvider 가 비어 있어 stale
  // PENDING 정리에 삭제될 수 있으므로, 여기서 pgProvider="ongi" 로 마킹하여
  // cleanupStalePendingOrders 의 정리 대상에서 제외되도록 한다.
  // 2026-11-26: 서명 값 확인 대상임을 함께 남긴다(pgAuthData 표시 + 결제창을 연 구매자 접속 주소).
  //   이 표시가 저장되지 않으면 위조 통지를 막을 수 없으므로 결제창을 열지 않는다.
  try {
    const claimed = await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", pgProvider: null, pgTid: null, paidAt: null },
      data: { pgProvider: "ongi", pgAuthData: buildOngiMarker(proxyClientIps(request)) },
    });
    if (!claimed.count) return NextResponse.json({ error: "이미 처리 중이거나 종료된 주문이에요." }, { status: 409 });
  } catch {
    await logPayment({ orderId: order.id, provider: "ongi", stage: "prepare", status: "fail", message: "결제 표시 저장 실패" });
    return NextResponse.json({ error: "결제창을 여는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }

  const checkoutUrl = buildOngiCheckoutUrl({
    amount,
    name,
    phone,
    callbackUrl,
    returnUrl,
  });

  await logPayment({
    orderId: order.id,
    provider: "ongi",
    stage: "prepare",
    status: "info",
    message: `ONGI 결제창 호출 준비 amount=${amount}`,
    payload: { checkoutUrl, callbackUrl, returnUrl, name, phone },
  });

  return NextResponse.json({ checkoutUrl });
}
