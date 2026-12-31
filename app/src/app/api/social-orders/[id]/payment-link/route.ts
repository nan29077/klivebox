import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { ORDER_TYPE, buildOrderTitle, generatePayToken, normalizeOrderType } from "@/lib/shopOrderForm";
import { getAppOrigin } from "@/lib/appOrigin";
import { BUYER_NOTICE, sendBuyerOrderNotice } from "@/lib/buyerOrderNotify";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// POST: 카드 결제 주문서 — 셀러가 금액을 입력하면 결제 링크를 생성한다.
// 링크는 셀러가 복사해서 주문서에 적힌 전화번호로 직접 전달한다.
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
      return NextResponse.json({ error: "셀러만 결제창을 생성할 수 있습니다." }, { status: 403 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id as string },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 403 });
    }

    const { id } = await Promise.resolve(params);
    const order = await prisma.socialOrder.findUnique({ where: { id } });
    if (!order) {
      return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });
    }
    if (order.sellerId !== seller.id) {
      return NextResponse.json({ error: "본인 주문서만 처리할 수 있습니다." }, { status: 403 });
    }
    if (normalizeOrderType(order.orderType) !== ORDER_TYPE.CARD) {
      return NextResponse.json({ error: "카드 결제 주문서만 결제창을 만들 수 있습니다." }, { status: 400 });
    }
    if (order.paymentStatus === "PAID") {
      return NextResponse.json({ error: "이미 결제가 완료된 주문서입니다." }, { status: 400 });
    }
    if (order.cancelStatus === "COMPLETED") {
      return NextResponse.json({ error: "취소된 주문서는 결제창을 만들 수 없습니다." }, { status: 400 });
    }
    // 대기 주문서는 재고를 잡고 있지 않다. 결제 링크를 먼저 내보내면
    // 재고 없이 결제가 끝나 초과 판매가 된다.
    if (order.isWaiting) {
      return NextResponse.json({ error: "대기 주문서입니다. 구매자가 재고를 확보(주문 진행)한 뒤에 처리할 수 있습니다." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const amount = Math.round(Number(body?.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: "결제 금액을 정확히 입력해 주세요." }, { status: 400 });
    }

    // 셀러 메모 — 구매자 결제창에 그대로 보인다. 비우면 결제창에서도 안 보인다.
    const rawMemo = String(body?.sellerMemo ?? "").trim();
    const sellerMemo = rawMemo ? rawMemo.slice(0, 300) : null;

    // 금액이 바뀌면 기존 링크는 무효가 되어야 하므로 토큰을 새로 발급한다.
    const payToken = generatePayToken();
    const title =
      order.title ||
      buildOrderTitle({ date: order.createdAt, nickname: order.snsNickname, name: order.name });

    // 저장하는 순간에 이미 결제·취소됐다면 금액을 바꾸지 않는다(실제 결제액과 정산 금액이 달라지지 않게)
    const saved = await prisma.socialOrder.updateMany({
      where: {
        id,
        AND: [
          { OR: [{ paymentStatus: null }, { paymentStatus: { not: "PAID" } }] },
          { OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }] },
        ],
      },
      data: { amount, payToken, title, sellerMemo },
    });
    if (saved.count !== 1) {
      return NextResponse.json({ error: "방금 주문서 상태가 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요." }, { status: 409 });
    }
    const updated = await prisma.socialOrder.findUniqueOrThrow({
      where: { id },
      select: { id: true, title: true, amount: true, payToken: true, sellerMemo: true },
    });

    // 금액이 확정됐다고 구매자에게 알린다 (구매자 마이페이지에서 바로 결제 가능)
    const shop = await prisma.sellerProfile
      .findUnique({ where: { id: order.sellerId }, select: { shopName: true } })
      .catch(() => null);
    await sendBuyerOrderNotice(prisma, {
      kind: BUYER_NOTICE.AMOUNT_SET,
      orderId: id,
      buyerUserId: order.buyerUserId,
      shopName: shop?.shopName,
      isCard: true,
      amount,
    });

    const payUrl = `${getAppOrigin(request)}/pay/form/${updated.payToken}`;

    return NextResponse.json({
      success: true,
      payUrl,
      payToken: updated.payToken,
      title: updated.title,
      amount: updated.amount != null ? Number(updated.amount) : amount,
      sellerMemo: updated.sellerMemo ?? null,
    });
  } catch (e: any) {
    console.error("[social-orders payment-link]", e?.message || e);
    return NextResponse.json({ error: "결제창 생성에 실패했습니다." }, { status: 500 });
  }
}
