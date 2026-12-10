import "server-only";
import { prisma } from "@/lib/prisma";
import { cancelOrder, MallError } from "@/lib/mall/core";
import { requestCancel } from "@/lib/seedpay";
import { logPayment, type PaymentLogInput } from "@/lib/paymentLog";

/** 주문을 잠근 동안 카드 취소를 한 번만 요청한다. 로그 기록은 주문 트랜잭션이 끝난 뒤에 한다. */
export async function cancelWithPg(orderId: string, reason: string, byUserId?: string) {
  let event: PaymentLogInput | undefined;
  try {
    return await cancelOrder(prisma, orderId, {
      reason, byUserId,
      refundPayment: async (order) => {
        if (!order.pgTid || Number(order.finalAmount) <= 0 || order.pgProvider !== "seedpay") return;
        event = { provider: "seedpay", stage: "cancel", status: "fail", pgTid: order.pgTid, message: `[폐쇄몰 ${order.orderNumber}] 카드 취소 결과 확인 필요` };
        const result = await requestCancel({ tid: order.pgTid, ccAmt: Number(order.finalAmount), ccMsg: reason.slice(0, 40) || "주문 취소" });
        event.message = `[폐쇄몰 ${order.orderNumber}] 카드 취소 [${result.resultCd}] ${result.resultMsg}`;
        event.payload = result;
        if (result.resultCd !== "0000") throw new MallError(`카드 결제 취소 실패: ${result.resultMsg}`, 502);
        event.status = "success";
      },
    });
  } catch (error) {
    if (event?.status === "success") {
      event.status = "fail";
      event.message += " / 카드 취소 후 주문 반영 실패. 대사 필요";
    }
    throw error;
  } finally {
    if (event) await logPayment(event);
  }
}
