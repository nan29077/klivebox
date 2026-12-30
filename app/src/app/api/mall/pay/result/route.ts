import { prisma } from "@/lib/prisma";
import { buildPayRequestHash, verifiedSeedpayResult, requestApproval, requestCancel, requestNetCancel } from "@/lib/seedpay";
import { logPayment } from "@/lib/paymentLog";
import { flagCardRefund } from "@/lib/paymentReview";
import { cancelOrder, markOrderPaid } from "@/lib/mall/core";

export const dynamic = "force-dynamic";

// 폐쇄몰 SeedPay 결과 콜백: 인증 결과 → 금액 교차검증 → 승인 → 결제 완료(수익 적립 예정 생성)
// 실패하면 결제 대기 주문을 취소해 사용 포인트·재고를 되돌린다.
export async function POST(request: Request) {
  const form = await request.formData();
  const get = (k: string) => form.get(k)?.toString() ?? "";
  const resultCd = get("resultCd");
  const resultMsg = get("resultMsg");
  const tid = get("tid");
  const mId = get("mId") || get("mid");
  const ordNo = get("orderId") || get("ordNo");
  const amount = get("amount") || get("goodsAmt");
  const ediDate = get("ediDate");
  const mbsReserved = get("mbsReserved");
  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || new URL(request.url).origin;
  const order = mbsReserved ? await prisma.mallOrder.findUnique({ where: { id: mbsReserved } }) : null;
  const groupSeller = order?.groupSellerId ? await prisma.sellerProfile.findUnique({
    where:{id:order.groupSellerId},select:{slug:true}
  }) : null;
  const accountPath=groupSeller ? "/group/"+encodeURIComponent(groupSeller.slug)+"/my" : "/mall/my";
  const detailUrl=(id?:string) => origin+accountPath+(id ? "/orders/"+encodeURIComponent(id) : "");
  const done = (id: string) => redirect(detailUrl(id)+"?paid=1");
  const failed = (msg: string, id?: string) => redirect(detailUrl(id)+"?payFail="+encodeURIComponent(msg));
  const detail = (id: string) => redirect(detailUrl(id));
  const tag = `[폐쇄몰 ${order?.orderNumber ?? ordNo ?? "?"}]`;
  if (order?.status === "RETURNED") return failed("이미 반품된 주문이에요.", order.id);
  if (order && order.status !== "PENDING" && order.status !== "CANCELLED")
    return order.pgTid === tid ? done(order.id) : detail(order.id);

  if (resultCd !== "0000") {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: `${tag} 인증 실패 [${resultCd}] ${resultMsg}`, pgTid: tid || null });
    return failed(resultMsg || "결제가 취소되었어요.", order?.id);
  }
  if (!order) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: `${tag} ORDER_NOT_FOUND`, pgTid: tid || null });
    return failed("주문을 찾지 못했어요. 고객센터로 문의해 주세요.");
  }
  if (!verifiedSeedpayResult(tid, mId, ediDate, amount, ordNo, get("signData"), [order.orderNumber.replace(/[^A-Za-z0-9]/g, "")])) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: "결제 인증 정보 불일치", pgTid: tid || null });
    return failed("결제 인증 정보를 확인할 수 없어요.", order.id);
  }
  if (order.status === "CANCELLED" || Number(order.finalAmount) !== Number(amount)) {
    await logPayment({ provider: "seedpay", stage: "result", status: "fail", message: `${tag} ${order.status === "CANCELLED" ? "취소된 주문" : `AMOUNT_MISMATCH paid=${amount} expected=${order.finalAmount}`}`, pgTid: tid || null });
    return failed("결제 정보가 주문과 달라 결제를 진행하지 않았어요.", order.id);
  }
  // 승인 요청 전에 한 거래만 주문을 선점한다. 프로세스가 중단되어도 거래번호는 남는다.
  const claim = await prisma.mallOrder.updateMany({
    where: { id: order.id, status: "PENDING", pgTid: null },
    data: { pgProvider: "seedpay", pgTid: tid },
  });
  if (!claim.count) {
    const current = await prisma.mallOrder.findUniqueOrThrow({ where: { id: order.id } });
    if (current.status === "CANCELLED" || current.status === "RETURNED") return failed("취소되거나 반품된 주문이에요.", order.id);
    return current.status !== "PENDING" && current.pgTid === tid ? done(order.id) : detail(order.id);
  }
  // 거절 또는 취소가 확인된 거래만 재고와 포인트를 복구한다.
  const giveBack = async () => {
    try {
      await cancelOrder(prisma, order.id, { reason: "결제 실패", pendingOnly: true, failedApprovalTid: tid });
    } catch {
      await logPayment({ provider: "seedpay", stage: "cancel", status: "fail", pgTid: tid, message: `${tag} 결제사 처리 완료 후 주문 취소 반영 실패 — 주문 대사 필요` });
    }
  };
  const netCancelUrl = get("netCancelUrl");
  let approved = false;
  try {
    const approval = await requestApproval(get("approvalUrl"), {
      nonce: get("nonce"), tid, mid: mId, goodsAmt: amount, ediDate, mbsReserved,
      hashString: buildPayRequestHash(ediDate, amount), payData: get("payData"),
    }, ordNo);
    if (!approval || typeof approval.resultCd !== "string" || !approval.resultCd.trim()) {
      throw new Error("결제사 승인 결과 코드가 없습니다.");
    }
    if (approval.resultCd !== "0000") {
      await giveBack();
      await logPayment({ provider: "seedpay", stage: "approval", status: "fail", message: `${tag} 승인 실패 [${approval.resultCd}] ${approval.resultMsg}`, pgTid: approval.tid ?? tid, payload: approval });
      return failed(approval.resultMsg || "승인 실패", order.id);
    }
    approved = true;
    const paid = await markOrderPaid(prisma, order.id, { payMethod: "CARD", pgProvider: "seedpay", pgTid: tid });
    // 원거래가 이미 반영된 뒤 정상 취소된 경우에는 카드 취소를 반복하지 않는다.
    if (paid.paidAt && paid.pgTid === tid && (paid.status === "CANCELLED" || paid.status === "RETURNED")) return detail(order.id);
    // 승인됐지만 주문에는 반영할 수 없는 거래만 보상 취소한다.
    if (paid.status === "CANCELLED" || paid.status === "RETURNED" || paid.pgTid !== tid) {
      const c = await requestCancel({ tid: approval.tid ?? tid, ccAmt: amount, ccMsg: "취소된 주문 결제 자동 취소" }).catch((err: any) => ({ resultCd: "ERR", resultMsg: String(err?.message ?? err) }));
      await logPayment({ provider: "seedpay", stage: "cancel", status: c.resultCd === "0000" ? "success" : "fail", message: `${tag} 승인 후 주문이 이미 취소돼 카드 자동 취소 [${c.resultCd}] ${c.resultMsg}${c.resultCd === "0000" ? "" : " — 수기 취소 필요"}`, pgTid: approval.tid ?? tid, payload: c });
      if (c.resultCd !== "0000") await flagCardRefund({ what: `취소된 몰 주문 ${order.orderNumber}`, tid: approval.tid ?? tid, linkUrl: "/admin/mall?tab=orders" });
      return failed(c.resultCd === "0000" ? "주문이 이미 취소돼 결제를 취소했어요." : "주문이 이미 취소됐어요. 결제 취소는 고객센터에서 도와드릴게요.", order.id);
    }
    await logPayment({ provider: "seedpay", stage: "approval", status: "success", message: `${tag} 결제 완료 amount=${amount}`, pgTid: approval.tid ?? tid, payload: approval });
    return done(order.id);
  } catch (e: any) {
    // 커밋 응답만 유실됐을 수 있다. 결제 반영이 확인된 원거래는 취소하지 않는다.
    const current = await prisma.mallOrder.findUnique({ where: { id: order.id } }).catch(() => null);
    if (current?.paidAt && current.pgTid === tid)
      return current.status === "CANCELLED" || current.status === "RETURNED" ? detail(order.id) : done(order.id);
    if (!current) {
      await logPayment({ provider: "seedpay", stage: "approval", status: "fail", pgTid: tid, message: `${tag} 주문 반영 여부 조회 실패 — 대사 필요` });
      await flagCardRefund({ what: `몰 주문 ${order.orderNumber}`, tid, linkUrl: "/admin/mall?tab=orders", unknown: true });
      return detail(order.id);
    }
    const net = approved
      ? await requestCancel({ tid, ccAmt: amount, ccMsg: "주문 반영 실패" }).then(r => ({ ok: r.resultCd === "0000" })).catch(() => ({ ok: false }))
      : netCancelUrl ? await requestNetCancel(netCancelUrl, tid, mId, "승인 요청 오류 망취소") : null;
    if (net?.ok) await giveBack();
    else await flagCardRefund({ what: `몰 주문 ${order.orderNumber}`, tid, linkUrl: "/admin/mall?tab=orders", unknown: true });
    await logPayment({ provider: "seedpay", stage: "approval", status: "fail", message: `${tag} 승인 예외: ${e?.message ?? "unknown"} / 망취소 ${net ? (net.ok ? "성공" : "실패") : "URL 없음"}`, pgTid: tid || null, payload: { net } });
    return net?.ok ? failed("승인 요청에 실패해 결제를 취소했어요.", order.id) : detail(order.id);
  }
}

function redirect(url: string) {
  return new Response(
    `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"></head><body><script>location.replace(${JSON.stringify(url)})</script><a href="${url}">계속</a></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}
