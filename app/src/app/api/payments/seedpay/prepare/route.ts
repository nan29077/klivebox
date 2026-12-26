import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  buildPayRequestHash,
  ensureSeedpayConfigured,
  getEdiDate,
  seedpayConfig,
} from "@/lib/seedpay";
import { canAccessOrder } from "@/lib/guestOrder";
import { isPayMethodEnabled, PAY_METHOD } from "@/lib/payMethods";

export const dynamic = "force-dynamic";

// 결제창 호출을 위한 폼 파라미터 생성
// 비회원 주문은 게스트 쿠키 토큰으로 본인 확인한다. (lib/guestOrder)
export async function POST(request: Request) {
  const session = await auth();

  try {
    ensureSeedpayConfigured();
  } catch (e: any) {
    // 설정 누락 같은 내부 사정은 서버 기록에만 남기고, 구매자에게는 안내 문구만 보여 준다.
    console.error("[seedpay/prepare]", e?.message);
    return NextResponse.json({ error: "지금은 카드 결제를 이용할 수 없어요. 잠시 뒤 다시 시도하거나 다른 결제 수단을 골라 주세요.", code: "PG_UNAVAILABLE" }, { status: 503 });
  }

  const { orderId, payMethod } = await request.json();
  if (!orderId) {
    return NextResponse.json({ error: "orderId가 필요합니다." }, { status: 400 });
  }

  // SeedPay 가이드 page 9 — method 허용값: ALL | CARD | BANK | VACNT
  // UI 의 "EASYPAY" 는 SeedPay 가 정의하지 않은 값이므로 ALL(전체 결제수단) 로 매핑.
  const METHOD_MAP: Record<string, string> = {
    CARD: "CARD",
    BANK: "BANK",
    VACNT: "VACNT",
    EASYPAY: "ALL",
    ALL: "ALL",
  };
  const method = METHOD_MAP[String(payMethod || "").toUpperCase()] ?? "CARD";

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      user: { select: { email: true, name: true, phone: true } },
      seller: { select: { enabledPayMethods: true } },
    },
  });
  if (!order) {
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }
  if (!canAccessOrder(order, session?.user?.id)) {
    return NextResponse.json({ error: "본인 주문만 결제할 수 있습니다." }, { status: 403 });
  }
  if (order.paymentStatus === "PENDING" && (order.pgProvider || order.pgTid)) {
    return NextResponse.json({ error: "이미 진행 중인 결제입니다. 주문 상태를 확인해 주세요." }, { status: 409 });
  }
  if (order.paymentStatus === "COMPLETED") {
    return NextResponse.json({ error: "이미 결제 완료된 주문입니다." }, { status: 400 });
  }
  // 2026-12-03 결제 실패·이탈로 이미 취소된 주문은 다시 결제하지 않는다(재고·수수료 기록이 이미 되돌려져 있다). 새로 주문해야 한다.
  if (order.status === "CANCELLED" || order.paymentStatus === "FAILED") {
    return NextResponse.json({ error: "취소된 주문입니다. 다시 주문해 주세요.", code: "ORDER_CLOSED" }, { status: 400 });
  }
  // 셀러가 꺼 둔 결제수단은 화면에서 숨길 뿐 아니라 여기서도 막는다.
  if (!isPayMethodEnabled(order.seller.enabledPayMethods, PAY_METHOD.CARD)) {
    return NextResponse.json({ error: "이 판매자는 카드 결제를 받지 않습니다." }, { status: 400 });
  }

  const ediDate = getEdiDate();
  const goodsAmt = Math.round(Number(order.finalAmount));
  if (goodsAmt <= 0) {
    return NextResponse.json({ error: "결제 금액이 유효하지 않습니다." }, { status: 400 });
  }
  const hashString = buildPayRequestHash(ediDate, goodsAmt);

  const firstItem = order.items[0];
  const goodsNm = order.items.length > 1
    ? `${firstItem?.productName ?? "상품"} 외 ${order.items.length - 1}건`
    : firstItem?.productName ?? "상품";

  // nginx 가 Host 헤더를 전달하지 않을 때 request.url 이 localhost:3000 으로 평가되므로
  // 환경변수(NEXT_PUBLIC_APP_URL=http://127.0.0.1:3099) 를 우선 사용한다.
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    new URL(request.url).origin;
  const returnUrl = `${baseUrl}/api/payments/seedpay/result`;

  // SeedPay 필드명: NicePay 호환 legacy 스타일 (mid/ordNo/goodsAmt/ordNm)
  return NextResponse.json({
    pgJsUrl: seedpayConfig.pgJsUrl,
    isProduction: seedpayConfig.isProduction,
    form: {
      mid: seedpayConfig.mid,
      method,
      goodsNm,
      ordNo: order.orderNumber,
      goodsAmt: String(goodsAmt),
      ordNm: order.shippingName || order.user?.name || "구매자",
      ordEmail: order.user?.email || "",
      ordTel: (order.shippingPhone || order.user?.phone || "").replace(/[^0-9]/g, ""),
      ordIp: "",
      mbsUsrId: order.userId ?? "guest",
      mbsReserved: order.id,
      ediDate,
      hashString,
      returnUrl,
    },
  });
}
