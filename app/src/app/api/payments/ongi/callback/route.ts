import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isOngiCallbackSuccess,
  ongiCallbackGuardReady,
  ongiCallbackSource,
  readOngiMarker,
  verifyOngiCallbackToken,
  type OngiCallbackPayload,
} from "@/lib/ongi";
import { logPayment } from "@/lib/paymentLog";
import { flagPaymentReview } from "@/lib/paymentReview";
import { voidPendingOrder } from "@/lib/orderStock";
import { notifyAdmins, notifyOrderPaid } from "@/lib/notifications";
import { clearPaidCartItems } from "@/lib/cartLive";
import { notifyOrderPlacedToSeller } from "@/lib/alimtalkTriggers";

export const dynamic = "force-dynamic";

// 서명 표시가 없는(수정 전에 결제창을 연) 주문을 예전 방식으로 받아 주는 기간
const ONGI_LEGACY_MAX_MS = 7 * 24 * 60 * 60 * 1000;

// ONGI 서버 → 가맹점 서버 통지(HTTP POST JSON).
// 가이드: HTTP 2xx 를 최대한 빠르게 반환, 멱등 키는 payment_code, HMAC 서명 없음.
// 따라서 (1) 우리 쪽 orderId 매핑(callback_url 쿼리), (2) 금액 교차 검증,
// (3) Order 가 이미 COMPLETED 면 즉시 200 으로 종료한다.
// ONGI 결제창은 가맹점으로 복귀하지 않으므로 모든 분기를 PaymentLog 에 저장한다.
export async function POST(request: Request) {
  const url = new URL(request.url);
  const orderIdFromQuery = url.searchParams.get("orderId");
  const cbToken = url.searchParams.get("t");

  // 0) 보낸 곳 확인 (2026-11-26 위조 차단) — ONGI_CALLBACK_IPS 가 설정돼 있으면 그 주소만 받는다.
  const source = ongiCallbackSource(request);
  if (source.configured && !source.allowed) {
    await logPayment({
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: `허용되지 않은 주소에서 온 통지 차단 (보낸 곳 ${source.ips.join(",") || "알 수 없음"})`,
      payload: { orderIdFromQuery, callerIps: source.ips },
    });
    return NextResponse.json({ ok: false, error: "FORBIDDEN" }, { status: 403 });
  }

  let payload: OngiCallbackPayload;
  let rawBody: string | null = null;
  try {
    rawBody = await request.text();
    payload = JSON.parse(rawBody) as OngiCallbackPayload;
  } catch {
    await logPayment({
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: "INVALID_JSON",
      payload: { rawBody, orderIdFromQuery },
    });
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const paymentCode = payload?.payment_code;
  if (!paymentCode) {
    await logPayment({
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: "MISSING_PAYMENT_CODE",
      payload,
    });
    return NextResponse.json({ ok: false, error: "MISSING_PAYMENT_CODE" }, { status: 400 });
  }

  // 1) orderId 매핑 — 쿼리 우선, 없으면 이전에 payment_code 로 저장된 주문을 찾는다.
  let order = orderIdFromQuery
    ? await prisma.order.findUnique({ where: { id: orderIdFromQuery } })
    : null;
  if (!order) {
    order = await prisma.order.findFirst({
      where: { pgProvider: "ongi", pgTid: paymentCode },
    });
  }
  if (!order) {
    console.warn("[ongi/callback] 주문 매핑 실패", { orderIdFromQuery, paymentCode });
    await logPayment({
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: "ORDER_NOT_FOUND",
      pgTid: paymentCode,
      payload: { orderIdFromQuery, body: payload },
    });
    // 매핑 실패도 2xx 반환(재시도 폭주 방지). 운영 알람은 로그/모니터링으로.
    return NextResponse.json({ ok: false, error: "ORDER_NOT_FOUND" });
  }

  // 1-1) 주문별 서명·구매자 주소 확인 (2026-11-26 위조 차단)
  //   결제창을 열 때 표시를 남긴 주문은 서명 값(t)이 맞는 통지만 받는다.
  //   표시가 없는 주문은 이번 수정 전에 결제창을 연 주문이라 예전처럼 처리하되 기록을 남긴다.
  const marker = readOngiMarker(order.pgAuthData);
  if (marker) {
    if (!verifyOngiCallbackToken(order.id, cbToken)) {
      await logPayment({
        orderId: order.id,
        provider: "ongi",
        stage: "callback",
        status: "fail",
        message: `서명 값이 맞지 않는 통지 차단 (보낸 곳 ${source.ips.join(",") || "알 수 없음"})`,
        pgTid: paymentCode,
        payload: { callerIps: source.ips, body: payload },
      });
      return NextResponse.json({ ok: false, error: "INVALID_TOKEN" }, { status: 403 });
    }
    if (source.ips.length > 0 && marker.buyerIps.some((ip) => source.ips.includes(ip))) {
      await logPayment({
        orderId: order.id,
        provider: "ongi",
        stage: "callback",
        status: "fail",
        message: `결제창을 연 구매자와 같은 주소에서 온 통지 차단 (보낸 곳 ${source.ips.join(",")})`,
        pgTid: paymentCode,
        payload: { callerIps: source.ips, body: payload },
      });
      return NextResponse.json({ ok: false, error: "FORBIDDEN" }, { status: 403 });
    }
  } else if (order.paymentStatus !== "COMPLETED") {
    // 2026-11-26 저녁 보완: 표시 없는 주문은 '수정 전에 간편계좌 결제창을 연 주문'만 예전처럼 받는다.
    //   = 결제창을 열 때 남는 pgProvider="ongi" 가 있고, 주문을 만든 지 7일 안.
    //   결제창을 연 적 없는 주문(다른 결제수단·결제창 미호출)에 직접 보낸 통지는 막는다.
    const legacyOk =
      order.pgProvider === "ongi" && Date.now() - new Date(order.createdAt).getTime() <= ONGI_LEGACY_MAX_MS;
    if (!legacyOk) {
      await logPayment({
        orderId: order.id,
        provider: "ongi",
        stage: "callback",
        status: "fail",
        message: `간편계좌 결제창을 연 기록이 없는 주문의 통지 차단 (보낸 곳 ${source.ips.join(",") || "알 수 없음"})`,
        pgTid: paymentCode,
        payload: { callerIps: source.ips, body: payload },
      });
      return NextResponse.json({ ok: false, error: "FORBIDDEN" }, { status: 403 });
    }
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "warn",
      message: `서명 표시 없는 이전 결제창 주문의 통지 (보낸 곳 ${source.ips.join(",") || "알 수 없음"})`,
      pgTid: paymentCode,
      payload: { callerIps: source.ips },
    });
  }

  // 2) 멱등 — 이미 완료된 주문이면 추가 처리 없이 종료.
  if (order.paymentStatus === "COMPLETED") {
    await clearPaidCartItems(order.id);
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "info",
      message: "IDEMPOTENT — already completed",
      pgTid: paymentCode,
      payload,
    });
    return NextResponse.json({ ok: true, idempotent: true });
  }

  // 2-1) 이미 취소·실패 처리된 주문은 되살리지 않는다(2026-11-26 저녁 보완 — 재고·커미션이 이미 되돌려져 있다).
  //   실제로 입금됐다면 관리자가 결제 기록을 보고 환불해야 하므로 기록을 남긴다.
  if (order.paymentStatus !== "PENDING" || order.status === "CANCELLED") {
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: `취소·실패된 주문에 온 통지 — 처리하지 않음 (주문 상태 ${order.status}/${order.paymentStatus}, 결과 ${isOngiCallbackSuccess(payload) ? "성공" : "실패"}) · 입금됐다면 환불 확인 필요`,
      pgTid: paymentCode,
      payload: { callerIps: source.ips, body: payload },
    });
    // 2026-12-08: 입금 기한이 지나 자동 취소된 주문에 뒤늦게 입금된 경우 등 — 최고관리자가 환불할 수 있게 알린다
    if (isOngiCallbackSuccess(payload)) {
      await notifyAdmins({
        title: "간편계좌 입금 확인 필요",
        message: `취소된 주문 ${order.orderNumber}에 간편계좌 입금 통지(${Number(payload.payment_amt ?? payload.pay_price ?? 0).toLocaleString("ko-KR")}원)가 왔어요. 온기 관리자에서 입금을 확인하고 구매자에게 환불해 주세요.`,
        type: "system",
        linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`,
      }).catch(() => {});
    }
    return NextResponse.json({ ok: true, ignored: "ORDER_NOT_PENDING" });
  }

  // 3) 실패 결과는 주문을 실패 처리 — 선점했던 재고·캠페인 카운터·커미션도 함께 되돌린다.
  if (!isOngiCallbackSuccess(payload)) {
    await voidPendingOrder(order.id, {
      pgProvider: "ongi",
      pgTid: paymentCode,
      pgAuthData: JSON.stringify(payload),
    }, "ongi");
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: `ONGI 결제 실패 [${payload.result_cd ?? "?"}] ${payload.result_msg ?? ""}`,
      pgTid: paymentCode,
      payload,
    });
    return NextResponse.json({ ok: true });
  }

  // 3-1) 실서버에서 온기 서버 주소 제한(ONGI_CALLBACK_IPS)이 없으면 '성공' 통지로 결제 완료 처리하지 않는다(2026-12-07).
  //   서명 값은 구매자에게 보이는 결제창 주소에 들어 있어, 주소 제한 없이는 구매자가 직접 '성공' 통지를 보낼 수 있다.
  //   (결제창 열기도 같은 조건으로 막혀 있어, 여기 오는 건 배포 직전에 결제창을 연 주문뿐이다 — 입금됐다면 관리자 확인)
  // 입금됐을 수 있는 주문은 거래번호를 남겨 24시간 자동 취소에서 빼고 최고관리자가 확인하게 한다.
  const holdForReview = async () => {
    await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", pgProvider: "ongi", pgTid: null },
      data: { pgTid: paymentCode },
    });
    await flagPaymentReview(order);
  };
  if (!ongiCallbackGuardReady()) {
    await holdForReview();
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: `통지 주소 제한(ONGI_CALLBACK_IPS) 미설정 — 결제 완료 처리 보류 (보낸 곳 ${source.ips.join(",") || "알 수 없음"}) · 실제 입금 여부를 온기 관리자에서 확인 필요`,
      pgTid: paymentCode,
      payload: { callerIps: source.ips, body: payload },
    });
    return NextResponse.json({ ok: true, ignored: "CALLBACK_GUARD_NOT_CONFIGURED" });
  }

  // 4) 금액 교차 검증 — payment_amt 와 Order.finalAmount 비교.
  const paid = Number(payload.payment_amt ?? payload.pay_price ?? 0);
  const expected = Math.round(Number(order.finalAmount));
  if (!paid || paid !== expected) {
    console.warn("[ongi/callback] 금액 불일치", { orderId: order.id, paid, expected });
    // 입금액이 다르면 확인 전까지 재고와 쿠폰 선점을 유지한다.
    await holdForReview();
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "fail",
      message: `AMOUNT_MISMATCH paid=${paid} expected=${expected}`,
      pgTid: paymentCode,
      payload,
    });
    return NextResponse.json({ ok: false, error: "AMOUNT_MISMATCH" });
  }

  // 5) 정상 완료 — 결제 대기 상태일 때만 바꾼다(동시에 온 통지·취소와 겹쳐도 한 번만 처리).
  const done = await prisma.order.updateMany({
    where: { id: order.id, paymentStatus: "PENDING", status: "PENDING", pgProvider: "ongi" },
    data: {
      status: "PAID",
      paymentStatus: "COMPLETED",
      paymentMethod: "BANK",
      pgProvider: "ongi",
      pgTid: paymentCode,
      pgAuthData: JSON.stringify(payload),
      paidAt: new Date(),
      ...(({ deliveryStatus: "PAYMENT_COMPLETED" }) as any),
    },
  });
  if (done.count !== 1) {
    await logPayment({
      orderId: order.id,
      provider: "ongi",
      stage: "callback",
      status: "info",
      message: "이미 다른 통지·취소로 상태가 바뀐 주문 — 추가 처리 없음",
      pgTid: paymentCode,
    });
    return NextResponse.json({ ok: true, idempotent: true });
  }
  // 결제 완료 → 해당 샵 셀러에게 주문접수 알림톡 (실패해도 결제 처리에 영향 없음)
  await notifyOrderPlacedToSeller(order.id).catch((e) => console.error("[ongi] 주문접수 알림톡 오류:", e));
  await logPayment({
    orderId: order.id,
    provider: "ongi",
    stage: "callback",
    status: "success",
    message: `ONGI 결제 완료 paid=${paid} (보낸 곳 ${source.ips.join(",") || "알 수 없음"}${source.configured ? "" : " · 주소 검사 미설정"})`,
    pgTid: paymentCode,
    payload: { ...payload, callerIps: source.ips },
  });
  // 구매자에게 주문 완료 인앱 알림 (SeedPay 흐름과 동일, 실패해도 결제 흐름은 막지 않음)
  // 2026-12-09 결제가 끝난 상품은 구매자 장바구니에서 지운다(실패해도 결제 처리는 그대로)
  await clearPaidCartItems(order.id);
  await notifyOrderPaid(order.id).catch(() => {});

  return NextResponse.json({ ok: true });
}
