import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeOrderType, SHIPPING_STATUS_AWAITING } from "@/lib/shopOrderForm";

export const dynamic = "force-dynamic";

/**
 * GET: 로그인한 구매자가 '직접 작성한' 주문서 목록.
 *
 *   ?sellerId=...  그 셀러샵에서 쓴 것만 (셀러샵 마이페이지용)
 *
 * ★ 반드시 buyerUserId 로만 찾는다.
 *   주문서에는 이름·연락처·배송지와 셀러 계좌가 담기므로,
 *   남의 주문서가 한 건이라도 새어 나가면 안 된다.
 *   화면에서 거르지 않고 서버 쿼리 자체를 본인 것으로 묶는다.
 */
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const sellerId = (searchParams.get("sellerId") || "").trim();

    const rows = await prisma.socialOrder.findMany({
      where: {
        buyerUserId: session.user.id as string,
        ...(sellerId ? { sellerId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      // 승인을 기다리는 부분취소가 있으면 구매자도 알 수 있어야 한다.
      // (금액만 쓴다 — 사유는 셀러가 관리자에게 적은 내부 메모라 구매자에게는 내리지 않는다)
      include: {
        partialCancelRequests: {
          where: { status: { in: ["REQUESTED", "PROCESSING"] } },
          take: 1,
          orderBy: { createdAt: "desc" },
          select: { amount: true },
        },
      },
    });

    // 셀러샵 이름을 함께 내려준다 (메인 마이페이지에서는 어느 샵인지가 중요하다)
    const sellerIds = [...new Set(rows.map((r) => r.sellerId))];
    const sellers = sellerIds.length
      ? await prisma.sellerProfile.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, shopName: true, slug: true },
        })
      : [];
    const shopMap = Object.fromEntries(sellers.map((s) => [s.id, s]));

    const orders = rows.map((r) => ({
      id: r.id,
      title: r.title || "주문서",
      orderType: normalizeOrderType(r.orderType),
      sellerId: r.sellerId,
      shopName: shopMap[r.sellerId]?.shopName || "",
      shopSlug: shopMap[r.sellerId]?.slug || "",
      amount: r.amount != null ? Number(r.amount) : null,
      // 부분취소(부분 환불) — 예전에는 내려주지 않아서, 구매자는 환불받은 금액을
      // K 라이브 박스에서 확인할 방법이 없었다.
      partialCancelledAmount:
        r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
      pendingPartialCancelAmount: r.partialCancelRequests?.[0]
        ? Math.round(Number(r.partialCancelRequests[0].amount))
        : null,
      // 카드 결제 주문서 셀러 메모 — 구매자도 볼 수 있어야 한다
      sellerMemo: r.sellerMemo ?? null,
      paymentStatus: r.paymentStatus || "PENDING",
      status: r.status ?? null,
      shippingStatus: r.shippingStatus || SHIPPING_STATUS_AWAITING,
      // 택배사 · 운송장 · 발송일 — 구매자가 배송조회를 할 수 있게 내려준다
      deliveryCourier: r.deliveryCourier ?? null,
      deliveryTracking: r.deliveryTracking ?? null,
      shippedAt: r.shippedAt ? r.shippedAt.toISOString() : null,
      cancelStatus: r.cancelStatus ?? null,
      // 결제 링크 자체는 내려주지 않고 토큰만 준다 (주소 조립은 화면에서)
      payToken: r.payToken ?? null,
      paidAt: r.paidAt ? r.paidAt.toISOString() : null,
      pgTid: r.pgTid ?? null,
      name: r.name,
      phone: r.phone,
      address: r.address,
      depositorName: r.depositorName ?? null,
      snsPlatform: r.snsPlatform ?? null,
      snsNickname: r.snsNickname ?? null,
      // 대기 주문서 — 재고가 생기면 구매자가 '주문 진행' 으로 전환한다
      isWaiting: r.isWaiting === true,
      createdAt: r.createdAt ? r.createdAt.toISOString() : null,
    }));

    return NextResponse.json({ orders });
  } catch (e: any) {
    console.error("[my/shop-orders]", e?.message || e);
    return NextResponse.json({ error: "주문서를 불러오지 못했습니다." }, { status: 500 });
  }
}
