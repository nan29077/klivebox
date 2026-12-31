import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { logPayment, type PaymentProvider } from "@/lib/paymentLog";
import { notifyAdmins, notifyOrderPaid } from "@/lib/notifications";
import { notifyOrderPlacedToSeller } from "@/lib/alimtalkTriggers";
import { clearPaidCartItems } from "@/lib/cartLive";
import { readAronCharge } from "@/lib/aron";
import { voidPendingOrder } from "@/lib/orderStock";

// 결제 결과가 불확실한 주문(2026-12-30)
//  결제사 거래번호(pgTid)는 받았는데 승인 여부를 끝내 확인하지 못했거나 입금액이 다른 주문이다.
//  돈이 빠져나갔을 수 있어 시간만으로 풀지 않고, 최고관리자가 결제사 화면을 확인한 뒤 직접 정리한다.

/** 승인 요청이 정상적으로 오가는 시간. 이보다 짧게 머문 주문은 아직 처리 중으로 본다. */
const IN_PROGRESS_MS = 3 * 60_000;

export function paymentReviewWhere(now = Date.now()): Prisma.OrderWhereInput {
  return {
    status: "PENDING", paymentStatus: "PENDING", paidAt: null, pgTid: { not: null },
    updatedAt: { lt: new Date(now - IN_PROGRESS_MS) },
  };
}

/** 최고관리자에게 한 번만 알린다(같은 주문은 다시 불러도 알림이 늘지 않는다). */
export async function flagPaymentReview(order: { id: string; orderNumber: string }): Promise<void> {
  await notifyAdmins({
    title: "결제 확인이 필요한 주문",
    message: `주문 ${order.orderNumber}의 결제가 됐는지 확인하지 못했어요. 결제사 화면에서 확인한 뒤 주문 관리에서 정리해 주세요.`,
    type: "system",
    linkUrl: "/admin/orders#payment-review",
    eventKey: `payment-review:${order.id}`,
  });
}

/** 취소된 주문에 뒤늦게 결제가 승인된 경우 — 환불해야 한다고 알린다. */
export async function flagLatePayment(order: { id: string; orderNumber: string }, detail: string): Promise<void> {
  await notifyAdmins({
    title: "취소된 주문 결제 환불 필요",
    message: `취소된 주문 ${order.orderNumber}에 결제 승인(${detail})이 뒤늦게 왔어요. 결제사 관리자 화면에서 확인하고 환불해 주세요.`,
    type: "system",
    linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`,
    eventKey: `late-payment:${order.id}`,
  });
}

/**
 * 돈이 빠져나갔을 수 있는데 자동으로 되돌리지 못한 카드 결제 — 결제사 화면에서 사람이 확인해야 한다(2026-12-30).
 * 거래번호마다 한 번만 알린다.
 */
export async function flagCardRefund(input: { what: string; tid: string; linkUrl: string; unknown?: boolean }): Promise<void> {
  await notifyAdmins({
    title: input.unknown ? "카드 결제 결과 확인 필요" : "카드 결제 환불 필요",
    message: input.unknown
      ? `${input.what}의 카드 결제가 됐는지 확인하지 못했어요. 결제사 화면에서 거래번호 ${input.tid}을 확인하고, 결제됐다면 환불하거나 처리해 주세요.`
      : `${input.what}에 카드 결제가 승인됐지만 자동으로 취소하지 못했어요. 결제사 화면에서 거래번호 ${input.tid}을 확인하고 환불해 주세요.`,
    type: "system",
    linkUrl: input.linkUrl,
    eventKey: `card-refund:${input.tid}`,
  });
}

/** 처리 도중 서버가 멈춘 주문까지 찾아 알린다(미결제 주문 정리와 함께 돈다). */
export async function notifyPaymentReviews(): Promise<number> {
  const rows = await prisma.order.findMany({
    where: paymentReviewWhere(), select: { id: true, orderNumber: true }, orderBy: { updatedAt: "desc" }, take: 50,
  });
  for (const row of rows) await flagPaymentReview(row);
  return rows.length;
}

const METHOD: Record<string, string> = { seedpay: "CARD", smartropay: "EASYPAY", ongi: "BANK" };

export type ReviewResult = "DONE" | "CHANGED" | "NOT_FOUND";

/** 최고관리자가 결제사 화면을 확인하고 정리한다. paid = 결제됨, cancel = 결제 안 됨(또는 환불 마침) */
export async function resolvePaymentReview(orderId: string, action: "paid" | "cancel", adminId: string): Promise<ReviewResult> {
  const order = await prisma.order.findFirst({ where: { id: orderId, ...paymentReviewWhere() } });
  if (!order) return (await prisma.order.count({ where: { id: orderId } })) ? "CHANGED" : "NOT_FOUND";
  const provider = order.pgProvider ?? "seedpay";

  if (action === "cancel") {
    const result = await voidPendingOrder(order.id, { cancelReason: "결제 확인 결과 결제되지 않아 본사가 취소" }, order.pgProvider, true);
    if (result !== "VOIDED") return "CHANGED";
  } else {
    const done = await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING", paymentStatus: "PENDING", paidAt: null, pgProvider: order.pgProvider, pgTid: order.pgTid },
      data: {
        status: "PAID", paymentStatus: "COMPLETED", paidAt: new Date(), deliveryStatus: "PAYMENT_COMPLETED",
        paymentMethod: readAronCharge(order.pgAuthData)?.method ?? METHOD[provider] ?? "CARD",
      },
    });
    if (done.count !== 1) return "CHANGED";
    await notifyOrderPlacedToSeller(order.id).catch((e) => console.error("[paymentReview] 주문접수 알림톡 오류:", e));
    await clearPaidCartItems(order.id);
    await notifyOrderPaid(order.id).catch(() => {});
  }
  await logPayment({
    orderId: order.id, provider: provider as PaymentProvider, stage: "approval", status: action === "paid" ? "success" : "warn",
    message: `결제 확인 필요 주문을 본사가 ${action === "paid" ? "결제 완료" : "취소"}로 정리 (관리자 ${adminId})`, pgTid: order.pgTid,
  });
  return "DONE";
}
