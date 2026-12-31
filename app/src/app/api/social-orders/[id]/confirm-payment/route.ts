import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { SHIPPING_STATUS_PAID, canAutoMarkShippingPaid } from "@/lib/shopOrderForm";
import { BUYER_NOTICE, sendBuyerOrderNotice } from "@/lib/buyerOrderNotify";
import { formShippingNotice } from "@/lib/shippingBundle";
import { notifyDepositConfirmedToBuyer } from "@/lib/alimtalkTriggers";
import { isCardOrder } from "@/lib/shopOrderSettlement";
import { transactionWithRetry } from "@/lib/txRetry";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// POST: 계좌 입금 주문서 입금 확인
//  - 셀러가 실제 입금된 금액을 확인하고 직접 입력한 뒤 주문 확정을 누른다.
//  - 상품에 연결된 과거 주문서만 재고를 차감한다 (셀러샵 주문서는 상품이 없다).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 입금 확인을 처리할 수 있습니다." }, { status: 403 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id as string },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 403 });
    }

    const resolvedParams = await Promise.resolve(params);
    const orderId = resolvedParams.id;

    const body = await request.json().catch(() => ({}));
    const rawAmount = body?.amount;
    const amount =
      rawAmount === undefined || rawAmount === null || rawAmount === ""
        ? null
        : Math.round(Number(rawAmount));
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      return NextResponse.json({ error: "입금 금액이 올바르지 않습니다." }, { status: 400 });
    }

    const order = await prisma.socialOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        sellerId: true,
        productId: true,
        quantity: true,
        status: true,
        paymentStatus: true,
        shippingStatus: true,
        buyerUserId: true,
        orderType: true,
        amount: true,
        isWaiting: true,
        cancelStatus: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });
    }
    // 소유권 확인 — 본인 샵의 주문서만 처리
    if (order.sellerId !== seller.id) {
      return NextResponse.json({ error: "본인 주문서만 처리할 수 있습니다." }, { status: 403 });
    }
    // 카드 주문서는 결제창에서 실제로 결제돼야만 '결제 완료'가 된다.
    // 여기서 입금 확인을 허용하면 결제되지 않은 돈이 셀러 정산금(본사 지급액)으로 잡힌다.
    if (isCardOrder(order.orderType)) {
      return NextResponse.json({ error: "카드 결제 주문서는 구매자가 결제하면 자동으로 결제 완료가 돼요. 입금 확인은 계좌 입금 주문서에만 할 수 있어요." }, { status: 400 });
    }
    // 대기 주문서는 재고를 잡고 있지 않다. 여기서 입금 확정을 허용하면
    // 재고 없이 판매가 확정되어 초과 판매가 된다.
    if (order.isWaiting) {
      return NextResponse.json({ error: "대기 주문서입니다. 구매자가 재고를 확보(주문 진행)한 뒤에 처리할 수 있습니다." }, { status: 400 });
    }

    // 취소된 주문서는 재고를 이미 되돌렸다. 다시 입금 확정하면 재고 없이 팔린 것으로 남는다.
    if (order.cancelStatus === "COMPLETED") {
      return NextResponse.json({ error: "취소된 주문서는 입금 확인을 할 수 없습니다." }, { status: 400 });
    }

    // 멱등성 가드 — 이미 확정된 주문서는 재고를 다시 차감하지 않는다.
    if (order.status === "CONFIRMED" || order.paymentStatus === "PAID") {
      return NextResponse.json({ error: "이미 입금 확인된 주문서입니다." }, { status: 400 });
    }

    const quantity = Number(order.quantity) || 1;

    const confirmed = await transactionWithRetry(prisma, async (tx) => {
      // 버튼을 두 번 누르거나 같은 순간에 취소돼도, 잠근 뒤의 상태를 다시 보고 한 번만 확정한다.
      await tx.$queryRaw`SELECT id FROM social_orders WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.socialOrder.findUnique({
        where: { id: orderId },
        select: { orderType: true, status: true, paymentStatus: true, cancelStatus: true, isWaiting: true },
      });
      if (!current || isCardOrder(current.orderType) || current.isWaiting || current.cancelStatus === "COMPLETED" || current.status === "CONFIRMED" || current.paymentStatus === "PAID") return false;
      // 과거 상품 연결 주문서만 재고 차감 (0 미만 불가)
      if (order.productId) {
        await tx.$executeRawUnsafe(
          `UPDATE products SET totalStock = GREATEST(0, totalStock - ?) WHERE id = ?`,
          quantity,
          String(order.productId)
        );
      }

      await tx.socialOrder.update({
        where: { id: orderId },
        data: {
          status: "CONFIRMED",
          paymentStatus: "PAID",
          paidAt: new Date(),
          ...(amount !== null ? { amount } : {}),
          // 입금이 확인되면 배송 상태를 '결제 완료' 로 올려 준다.
          // 셀러가 이미 배송 준비중 등으로 바꿔 둔 주문서는 건드리지 않는다.
          ...(canAutoMarkShippingPaid(order.shippingStatus)
            ? { shippingStatus: SHIPPING_STATUS_PAID }
            : {}),
        },
      });
      return true;
    });
    if (!confirmed) {
      return NextResponse.json({ error: "방금 주문서 상태가 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요." }, { status: 409 });
    }

    // 구매자에게 알림 — 실패해도 입금 확인은 이미 끝났으므로 무시한다
    const shop = await prisma.sellerProfile
      .findUnique({ where: { id: order.sellerId }, select: { shopName: true } })
      .catch(() => null);
    await sendBuyerOrderNotice(prisma, {
      kind: BUYER_NOTICE.DEPOSIT_CONFIRMED,
      shippingNotice: await formShippingNotice(orderId),
      orderId: orderId,
      buyerUserId: order.buyerUserId,
      shopName: shop?.shopName,
      isCard: String(order.orderType ?? "").toUpperCase() === "CARD",
      amount: amount ?? (order.amount != null ? Number(order.amount) : null),
    });

    // 구매자에게 입금 확인 알림톡 — 템플릿 매핑·승인·크레딧이 준비된 경우에만 실제 발송된다.
    // 실패·건너뜀은 aligo_send_logs 에 남고, 입금 확인 결과에는 영향을 주지 않는다.
    let alimtalk: { notified: boolean; reason?: string } = { notified: false };
    try {
      const r = await notifyDepositConfirmedToBuyer(orderId);
      alimtalk = { notified: r.notified, reason: r.reason };
      if (r.notified) {
        await prisma.socialOrder
          .update({ where: { id: orderId }, data: { alimtalkSentAt: new Date(), alimtalkSentCount: { increment: 1 } } })
          .catch(() => {});
      }
    } catch (e: any) {
      console.error("[social-orders confirm-payment] 알림톡 발송 오류", e?.message || e);
    }

    return NextResponse.json({
      success: true,
      amount,
      alimtalk,
      shippingStatus: canAutoMarkShippingPaid(order.shippingStatus)
        ? SHIPPING_STATUS_PAID
        : order.shippingStatus,
    });
  } catch (e: any) {
    console.error("[social-orders confirm-payment]", e?.message || e);
    return NextResponse.json({ error: "입금 확인 처리에 실패했습니다." }, { status: 500 });
  }
}
