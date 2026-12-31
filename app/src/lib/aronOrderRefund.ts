import { randomBytes } from "node:crypto";
import { ARON_PROVIDER, readAronCharge, refundAronOrder } from "@/lib/aron";
import { syncCommissionsForCancelSafe } from "@/lib/commissionRules";
import { notifyAdmins, writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { cancelPaidOrderAndRestockInTx } from "@/lib/orderStock";
import { logPayment } from "@/lib/paymentLog";
import { prisma } from "@/lib/prisma";
import { refundNotices } from "@/lib/refundNotifications";

const PROCESSING = "APPROVED";
type Attempt = {
  number: string;
  previousCancelStatus: string | null;
  previousDeliveryStatus: string | null;
  state: "pending" | "completed" | "failed";
  reason: string;
};

function paymentData(raw: string | null) {
  try {
    const data = JSON.parse(raw ?? "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

export async function applyAronRefundResult(
  orderId: string,
  number: string,
  code: string,
  payload: Record<string, unknown>,
  source: "response" | "callback",
) {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { seller: { select: { userId: true } } } });
    if (!order || order.pgProvider !== ARON_PROVIDER) return { state: "unmatched" } as const;
    const data = paymentData(order.pgAuthData);
    const attempt = data.aronRefund as Attempt | undefined;
    const completed = code === "00";
    const pending = code === "04";
    const recipients = {
      id: orderId, reference: `주문 ${order.orderNumber}`,
      buyerId: order.userId, sellerId: order.cancelRequestedBy ?? order.seller.userId,
      amount: Number(order.finalAmount),
    };

    if (attempt?.number !== number) {
      // 배포 이전 환불 접수 건은 장부가 이미 변경됐을 수 있다. 실패 통지는 관리자에게 확인을 요청한다.
      const legacy = Array.isArray(data.cancels) && data.cancels.some((entry: { refundOrderNum?: string }) => entry?.refundOrderNum === number);
      if (legacy && !completed && !pending) {
        await writeAdminNotifications(tx, {
          title: "이전 해외결제 환불 실패 확인",
          message: `주문 ${order.orderNumber}의 해외결제 환불 실패가 통지됐습니다. 결제사 결과와 기존 주문 상태를 대조해 주세요.`,
          type: "cancel_request", linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`, eventKey: `aron:${number}:legacy-failed`,
        });
        await writeNotifications(tx, refundNotices({ ...recipients, status: "failed", eventKey: `aron:${number}:legacy-failed` }));
      }
      return { state: "unmatched" } as const;
    }
    if (attempt.state !== "pending") return { state: attempt.state };
    if (pending) {
      await writeNotifications(tx, refundNotices({ ...recipients, status: "pending", eventKey: `aron:${number}:pending` }));
      return { state: "pending" } as const;
    }

    const state = completed ? "completed" : "failed";
    const pgAuthData = JSON.stringify({
      ...data,
      aronRefund: { ...attempt, state },
      ...(source === "callback" ? { refundNotifies: [...(Array.isArray(data.refundNotifies) ? data.refundNotifies : []), payload] } : {}),
      ...(completed ? {
        cancels: [...(Array.isArray(data.cancels) ? data.cancels : []), { ...payload, provider: ARON_PROVIDER, refundOrderNum: number, reason: attempt.reason }],
      } : {}),
    });
    if (completed) {
      const now = new Date();
      await cancelPaidOrderAndRestockInTx(tx, orderId, {
        cancelApprovedAt: now, cancelStatus: "COMPLETED", paymentStatus: "REFUNDED",
        deliveryStatus: "CANCEL_COMPLETED", cancelledAt: now, refundedAt: now,
        partialCancelAmount: order.finalAmount, pgAuthData,
      });
    } else {
      await tx.order.update({ where: { id: orderId }, data: {
        cancelStatus: attempt.previousCancelStatus, deliveryStatus: attempt.previousDeliveryStatus, pgAuthData,
      } });
      await writeAdminNotifications(tx, {
        title: "해외결제 환불 실패",
        message: `주문 ${order.orderNumber}의 환불이 완료되지 않았습니다. 결제사 결과를 확인해 주세요. (${code})`,
        type: "cancel_request", linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`, eventKey: `aron:${number}:failed`,
      });
    }
    await writeNotifications(tx, refundNotices({ ...recipients, status: state, eventKey: `aron:${number}:${state}` }));
    return { state, finalAmount: Number(order.finalAmount), previousAmount: Number(order.partialCancelAmount ?? 0) };
  });

  if (result.state === "completed" && "finalAmount" in result && result.finalAmount != null) {
    await syncCommissionsForCancelSafe(prisma, {
      orderId, finalAmount: result.finalAmount, prevCancelled: result.previousAmount, newCancelled: result.finalAmount,
    });
  }
  return result.state;
}

/** 결제사 요청 전에 환불번호를 저장해 빠른 콜백과 관리자의 중복 요청을 처리한다. */
export async function startAronOrderRefund(orderId: string, reason: string, requiresRequest: boolean) {
  const claim = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order || order.pgProvider !== ARON_PROVIDER || !order.pgTid) return { error: "해외결제 주문을 확인해 주세요." };
    const data = paymentData(order.pgAuthData);
    if (data.aronRefund?.state === "pending") return { pending: true as const };
    if (order.paymentStatus !== "COMPLETED" || order.cancelStatus === PROCESSING || data.refundProcessing ||
      (requiresRequest && !["REQUESTED", "DEPOSIT_CONFIRMED"].includes(order.cancelStatus ?? ""))) {
      return { error: "환불 가능한 주문 상태가 아닙니다." };
    }
    if (Number(order.partialCancelAmount ?? 0) > 0 || !readAronCharge(order.pgAuthData)) {
      return { error: "해외결제 청구 정보나 부분취소 이력을 확인해 주세요." };
    }
    const number = `${order.orderNumber.slice(0, 28)}-R${randomBytes(8).toString("hex").toUpperCase()}`;
    const attempt: Attempt = {
      number, previousCancelStatus: order.cancelStatus, previousDeliveryStatus: order.deliveryStatus,
      state: "pending", reason,
    };
    await tx.order.update({ where: { id: orderId }, data: {
      cancelStatus: PROCESSING, deliveryStatus: "CANCEL_REQUESTED",
      pgAuthData: JSON.stringify({ ...data, aronRefund: attempt }),
    } });
    return { order, number };
  });
  if (!claim.order) return claim;

  const { order, number } = claim;
  const pendingResult = async (message: string) => {
    await logPayment({ orderId, provider: "aron", stage: "cancel", status: "info", message, pgTid: order.pgTid });
    await notifyAdmins({
      title: "해외결제 환불 결과 확인 필요",
      message: `주문 ${order.orderNumber}의 환불 응답을 확인하지 못했습니다. 결제사에서 환불번호 ${number}의 결과를 확인해 주세요.`,
      type: "cancel_request", linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`, eventKey: `aron:${number}:verify`,
    });
    return { pending: true as const };
  };
  let response: Awaited<ReturnType<typeof refundAronOrder>>;
  try {
    response = await refundAronOrder({ ...order, refundOrderNum: number });
  } catch (error) {
    // 통신 오류가 나면 결제사에서 실제로 접수했을 수 있다. 새 환불을 보내지 않고 결과 통지를 기다린다.
    return pendingResult(`환불 요청 ${number} 응답 확인 필요: ${String(error)}`);
  }
  if (!response.ok) {
    const payload = (response.response ?? {}) as Record<string, unknown>;
    const code = String(payload.respCode ?? "");
    if (!code || code.startsWith("HTTP") || code === "Z5") return pendingResult(`환불 요청 ${number} 결과 확인 필요 [${code}]`);
    const state = await applyAronRefundResult(orderId, number, code, payload, "response");
    if (state === "completed") return { completed: true as const };
    return { error: response.error };
  }
  const saveResult = () => applyAronRefundResult(orderId, number, String(response.entry.respCode), response.entry, "response");
  let state: Awaited<ReturnType<typeof saveResult>>;
  try {
    state = await saveResult();
  } catch (error) {
    // 외부 호출은 이미 끝났으므로 DB 확정만 한 번 재시도한다.
    try {
      state = await saveResult();
    } catch (retryError) {
      console.error("[aronOrderRefund] 환불 결과 저장 실패:", error, retryError);
      return pendingResult(`환불 요청 ${number} 결과 저장 확인 필요`);
    }
  }
  if (state === "completed") return { completed: true as const };
  if (state === "failed") return { error: "해외결제 환불에 실패했습니다. 결제사 결과를 확인해 주세요." };
  return { pending: true as const };
}
