import { prisma } from "@/lib/prisma";
import { logPayment } from "@/lib/paymentLog";
import { verifyAronSignature } from "@/lib/aron";
import { applyAronRefundResult } from "@/lib/aronOrderRefund";

export const dynamic = "force-dynamic";

// 서명된 결과와 요청 전에 기록한 환불번호가 일치할 때만 주문을 확정한다.
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyAronSignature(raw, request.headers.get("x-nonce"), request.headers.get("x-signature"))) {
    await logPayment({ provider: "aron", stage: "cancel", status: "fail", message: "REFUND_SIGNATURE_INVALID", payload: raw });
    return new Response("SIGNATURE_INVALID", { status: 400 });
  }

  let p: Record<string, string>;
  try {
    p = JSON.parse(raw);
  } catch {
    return new Response("INVALID_JSON", { status: 400 });
  }

  const refundOrderNum = p?.refundOrderNum || p?.orderNum;
  if (typeof p?.origOrderNum !== "string" || typeof refundOrderNum !== "string" || typeof p.respCode !== "string") {
    return new Response("INVALID_REFUND", { status: 400 });
  }
  const order = await prisma.order.findUnique({
    where: { orderNumber: p.origOrderNum },
    select: { id: true },
  });
  const state = order ? await applyAronRefundResult(order.id, refundOrderNum, p.respCode, p, "callback") : "unmatched";

  await logPayment({
    orderId: order?.id ?? null,
    provider: "aron",
    stage: "cancel",
    status: state === "unmatched" ? "fail" : p.respCode === "00" ? "success" : p.respCode === "04" ? "info" : "fail",
    message:
      state === "unmatched"
        ? `기록된 환불 요청과 일치하지 않는 통지 ${refundOrderNum} [${p.respCode}]`
        : p.respCode === "00"
        ? `환불 완료 ${p.returnAmount} ${p.orderCurrency}`
        : p.respCode === "04" ? "해외결제 환불 처리 중"
          : `환불 실패 [${p.respCode}] ${p.respMsg} — 아론허브에서 확인 필요`,
    pgTid: p.transID,
    payload: p,
  });

  return new Response("OK", { status: 200, headers: { "Content-Type": "text/plain" } });
}
