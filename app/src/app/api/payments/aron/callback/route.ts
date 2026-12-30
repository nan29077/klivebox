import { prisma } from "@/lib/prisma";
import { logPayment } from "@/lib/paymentLog";
import { flagLatePayment, flagPaymentReview } from "@/lib/paymentReview";
import { voidPendingOrder } from "@/lib/orderStock";
import { notifyOrderPaid } from "@/lib/notifications";
import { clearPaidCartItems } from "@/lib/cartLive";
import { notifyOrderPlacedToSeller } from "@/lib/alimtalkTriggers";
import { ARON_PROVIDER, readAronCharge, verifyAronSignature } from "@/lib/aron";

export const dynamic = "force-dynamic";

// 아론 → 가맹점 결제 결과 통지 (POST JSON, X-Signature/X-Nonce 서명).
// 응답 본문이 "OK" 가 아니면 PG 가 15초~4시간 간격으로 재전송한다.
// - 서명 불일치: 재전송 받을 이유가 있으므로(키 교체 직후 등) OK 를 주지 않는다.
// - 그 외(주문 없음·실패·금액 불일치)는 처리를 끝낸 것이므로 OK 로 재전송을 멈춘다.
interface AronNotify {
  respCode: string;
  respMsg: string;
  sId: string;
  orderNum: string;
  orderAmount: string;
  orderCurrency: string;
  transID: string;
  transTime: string;
  paymentBrand: string;
  merReserve?: string;
}

const ok = () => new Response("OK", { status: 200, headers: { "Content-Type": "text/plain" } });

export async function POST(request: Request) {
  const raw = await request.text();
  const nonce = request.headers.get("x-nonce");
  const signature = request.headers.get("x-signature");

  if (!verifyAronSignature(raw, nonce, signature)) {
    await logPayment({
      provider: "aron", stage: "callback", status: "fail",
      message: "SIGNATURE_INVALID", payload: { raw, nonce, signature },
    });
    return new Response("SIGNATURE_INVALID", { status: 400 });
  }

  let p: AronNotify;
  try {
    p = JSON.parse(raw);
  } catch {
    await logPayment({ provider: "aron", stage: "callback", status: "fail", message: "INVALID_JSON", payload: raw });
    return new Response("INVALID_JSON", { status: 400 });
  }

  const order = await prisma.order.findUnique({ where: { orderNumber: p.orderNum } });
  if (!order) {
    await logPayment({
      provider: "aron", stage: "callback", status: "fail",
      message: `ORDER_NOT_FOUND orderNum=${p.orderNum} resp=${p.respCode} — 결제됐다면 수기 환불 필요`,
      pgTid: p.transID, payload: p,
    });
    return ok();
  }

  if (order.paymentStatus === "COMPLETED") {
    await clearPaidCartItems(order.id);
    await logPayment({
      orderId: order.id, provider: "aron", stage: "callback", status: "info",
      message: "IDEMPOTENT — already completed", pgTid: p.transID, payload: p,
    });
    return ok();
  }

  const charge = readAronCharge(order.pgAuthData);
  const pgAuthData = JSON.stringify({ aron: charge, notify: p });

  if (p.respCode !== "00") {
    await voidPendingOrder(order.id, { pgProvider: ARON_PROVIDER, pgTid: p.transID || null, pgAuthData }, "aron");
    await logPayment({
      orderId: order.id, provider: "aron", stage: "callback", status: "fail",
      message: `결제 실패 [${p.respCode}] ${p.respMsg}`, pgTid: p.transID, payload: p,
    });
    return ok();
  }

  // 금액·통화 검증 — prepare 에서 청구한 금액·통화와 같아야 한다.
  const sameAmount =
    !!charge &&
    p.orderCurrency === charge.currency &&
    Math.round(Number(p.orderAmount) * 100) === Math.round(Number(charge.amount) * 100);
  if (!sameAmount) {
    // 거래번호를 남겨 자동 취소 대상에서 빼고 최고관리자가 확인하게 한다.
    await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", pgProvider: ARON_PROVIDER, pgTid: null },
      data: { pgTid: p.transID || p.orderNum },
    });
    // 입금액이 다르면 확인 전까지 재고와 쿠폰 선점을 유지한다.
    await logPayment({
      orderId: order.id, provider: "aron", stage: "callback", status: "fail",
      message: `AMOUNT_MISMATCH paid=${p.orderAmount} ${p.orderCurrency} expected=${charge?.amount ?? "?"} ${charge?.currency ?? "?"} — 수기 환불 필요`,
      pgTid: p.transID, payload: p,
    });
    if (order.status === "PENDING") await flagPaymentReview(order);
    else await flagLatePayment(order, `${p.orderAmount} ${p.orderCurrency}`);
    return ok();
  }

  if (order.status !== "PENDING" || order.paymentStatus !== "PENDING") {
    await logPayment({ orderId: order.id, provider: "aron", stage: "callback", status: "warn",
      message: "종료된 주문의 지연 승인 · 환불 확인 필요", pgTid: p.transID, payload: p });
    await flagLatePayment(order, `${p.orderAmount} ${p.orderCurrency}`);
    return ok();
  }

  const updated = await prisma.order.updateMany({
    where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", pgProvider: ARON_PROVIDER },
    data: {
      status: "PAID",
      paymentStatus: "COMPLETED",
      paymentMethod: charge!.method,
      pgProvider: ARON_PROVIDER,
      pgTid: p.transID,
      pgAuthData,
      paidAt: new Date(),
      cancelledAt: null,
      ...(({ deliveryStatus: "PAYMENT_COMPLETED" }) as any),
    },
  });
  if (updated.count === 0) {
    // 동시에 도착한 재전송이 먼저 처리했거나, 그사이 주문이 취소됐다
    const now = await prisma.order.findUnique({ where: { id: order.id }, select: { status: true, paymentStatus: true } });
    if (now?.paymentStatus !== "COMPLETED") await flagLatePayment(order, `${p.orderAmount} ${p.orderCurrency}`);
    return ok();
  }

  await notifyOrderPlacedToSeller(order.id).catch((e) => console.error("[aron] 주문접수 알림톡 오류:", e));
  await logPayment({
    orderId: order.id, provider: "aron", stage: "callback",
    status: "success",
    message: `${charge!.method} 결제 완료 ${p.orderAmount} ${p.orderCurrency} (${charge!.krw}원)`,
    pgTid: p.transID, payload: p,
  });
  // 2026-12-09 결제가 끝난 상품은 구매자 장바구니에서 지운다(실패해도 결제 처리는 그대로)
  await clearPaidCartItems(order.id);
  await notifyOrderPaid(order.id).catch(() => {});

  return ok();
}
