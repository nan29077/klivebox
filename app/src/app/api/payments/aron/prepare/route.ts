import { voidPendingOrder } from "@/lib/orderStock";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessOrder } from "@/lib/guestOrder";
import { logPayment } from "@/lib/paymentLog";
import { isPayMethodEnabled } from "@/lib/payMethods";
import {
  ARON_PROVIDER,
  aronConfig,
  aronCreateOrder,
  aronErrorMessage,
  detectOsType,
  getAronUsableRates,
  krwToForeign,
  type AronChargeInfo,
  type AronCurrency,
  type AronMethod,
} from "@/lib/aron";

export const dynamic = "force-dynamic";

// 알리페이·유니온페이(아론 Sunrate) 결제창 URL 생성.
// 응답의 payUrl 로 구매자를 같은 창에서 이동시킨다. 주문 확정은 callback(backUrl)에서만 한다.
// 비회원 주문은 게스트 쿠키 토큰으로 본인 확인한다. (lib/guestOrder)
export async function POST(request: Request) {
  const session = await auth();

  const body = await request.json().catch(() => ({}));
  const orderId: string | undefined = body?.orderId;
  const method = String(body?.method || "").toUpperCase() as AronMethod;
  const currency = String(body?.currency || "CNY").toUpperCase() as AronCurrency;
  if (!orderId) {
    return NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 });
  }
  if (method !== "ALIPAY" && method !== "UNIONPAY") {
    return NextResponse.json({ error: "지원하지 않는 결제수단입니다." }, { status: 400 });
  }

  const rates = await getAronUsableRates();
  const krwPerUnit = rates[currency];
  if (!krwPerUnit) {
    await logPayment({ orderId, provider: "aron", stage: "prepare", status: "fail", message: `ARON ${currency} 설정 누락(키·SID·환율)` });
    return NextResponse.json({ error: "선택한 통화로는 결제할 수 없습니다." }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      user: { select: { name: true, email: true } },
      seller: { select: { enabledPayMethods: true } },
    },
  });
  if (!order) {
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }
  if (!canAccessOrder(order, session?.user?.id)) {
    return NextResponse.json({ error: "본인 주문만 결제할 수 있습니다." }, { status: 403 });
  }
  if (order.paymentStatus === "COMPLETED") {
    return NextResponse.json({ error: "이미 결제 완료된 주문입니다." }, { status: 400 });
  }
  if (order.status !== "PENDING") {
    return NextResponse.json({ error: "결제할 수 없는 주문 상태입니다." }, { status: 400 });
  }
  if (!isPayMethodEnabled(order.seller.enabledPayMethods, method)) {
    return NextResponse.json({ error: "이 판매자는 해당 결제수단을 받지 않습니다." }, { status: 400 });
  }

  const krw = Math.round(Number(order.finalAmount));
  const amount = krwToForeign(krw, krwPerUnit);
  if (krw <= 0 || Number(amount) <= 0) {
    return NextResponse.json({ error: "결제 금액이 유효하지 않습니다." }, { status: 400 });
  }

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    new URL(request.url).origin;
  // frontUrl 뒤에 PG 가 결과 쿼리를 붙이므로 쿼리스트링 없이 경로로 주문 id 를 넘긴다.
  const frontUrl = `${baseUrl}/api/payments/aron/return/${order.id}`;
  const backUrl = `${baseUrl}/api/payments/aron/callback`;

  const ua = request.headers.get("user-agent") || "";
  const userIP =
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "127.0.0.1";

  const first = order.items[0];
  const goodsInfo =
    order.items.length > 1
      ? `${first?.productName ?? "상품"} 외 ${order.items.length - 1}건`
      : first?.productName ?? "상품";

  const charge: AronChargeInfo = {
    method,
    sid: aronConfig.sid(method, currency),
    currency,
    amount,
    krw,
    krwPerUnit,
  };

  // 결제창을 열기 전에 청구 정보를 남긴다 — 통지가 오면 이 금액과 대조한다.
  const claimed = await prisma.order.updateMany({
    where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", pgProvider: null, pgTid: null, paidAt: null },
    data: { pgProvider: ARON_PROVIDER, pgAuthData: JSON.stringify({ aron: charge }) },
  });
  if (!claimed.count) return NextResponse.json({ error: "이미 처리 중이거나 종료된 주문이에요." }, { status: 409 });

  let res;
  try {
    res = await aronCreateOrder({
      method,
      currency,
      orderNum: order.orderNumber,
      amount,
      isMobile: /Mobi|Android|iPhone|iPad|iPod/i.test(ua),
      osType: detectOsType(ua),
      userIP: userIP.length >= 7 ? userIP : "127.0.0.1",
      userID: order.userId ?? `guest-${order.orderNumber}`,
      goodsInfo,
      items: order.items.map((i) => ({ name: i.productName, quantity: i.quantity })),
      frontUrl,
      backUrl,
      name: order.shippingName || order.user?.name || undefined,
    });
  } catch (e: any) {
    await logPayment({
      orderId: order.id, provider: "aron", stage: "prepare", status: "fail",
      message: `create-order 요청 예외: ${e?.message ?? "unknown"}`,
    });
    return NextResponse.json({ error: "해외결제 서버에 연결하지 못했습니다." }, { status: 502 });
  }

  if (res.respCode !== "00" || !res.payUrl) {
    if (res.respCode && res.respCode !== "00") await voidPendingOrder(order.id, {}, ARON_PROVIDER);
    await logPayment({
      orderId: order.id, provider: "aron", stage: "prepare", status: "fail",
      message: `create-order 실패 [${res.respCode}] ${res.respMsg}`,
      payload: { request: { method, currency, amount, krw, krwPerUnit }, response: res },
    });
    return NextResponse.json({ error: aronErrorMessage(res) }, { status: 400 });
  }

  await logPayment({
    orderId: order.id, provider: "aron", stage: "prepare", status: "info",
    message: `${method} 결제창 준비 ${amount} ${currency} (${krw}원 / 환율 ${krwPerUnit})`,
    payload: { charge, payUrl: res.payUrl },
  });

  return NextResponse.json({ payUrl: res.payUrl });
}
