import { redirect } from "next/navigation";
import { hostRoomSession } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { cleanupStalePendingOrders, VISIBLE_ORDER_FILTER } from "@/lib/orderCleanup";
import { parseSnsAccounts } from "@/lib/utils";
import { buildOrderFeeInfoMap } from "@/lib/orderFee";
import SellerOrdersTabs from "@/components/shared/SellerOrdersTabs";
import SalesChannelBar from "@/components/seller/SalesChannelBar";
import { cardOrderNetAmount } from "@/lib/shopOrderSettlement";
import { installmentMonthsFromAuthData } from "@/lib/seedpayCancelHint";
import { normalizeShopSalesMode, showsOrderForm } from "@/lib/shopSalesMode";
import { getShopOrderFormExposure } from "@/lib/shopSalesModeServer";

export const dynamic = "force-dynamic";

export default async function SellerOrdersPage({
  searchParams,
}: {
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  const session = await hostRoomSession(typeof searchParams?.room === "string" ? searchParams.room : "");
  if (session?.user?.role !== "SELLER") redirect("/");
  const channelRoom = Boolean(session.user.channelSlotNo);

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
  });
  if (!seller) redirect("/");
  const orderFormAvailable = !channelRoom && showsOrderForm(normalizeShopSalesMode(seller.shopSalesMode));
  const orderFormVisible = orderFormAvailable && await getShopOrderFormExposure(seller.id);

  // 방치된 미결제 주문 정리 (이탈 PENDING 이 목록·DB 에 남지 않도록)
  await cleanupStalePendingOrders().catch(() => {});

  const orders = await prisma.order.findMany({
    // 미결제 PENDING + 결제 전 이탈한 CANCELLED(pgTid 없음) 제외 — 실제 결제 흔적 있는 건만 노출
    where: { ...VISIBLE_ORDER_FILTER, sellerId: seller.id },
    include: {
      user: { select: { name: true, email: true } },
      items: { include: { variant: { select: { name: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  // 장바구니: 이 셀러의 상품을 담아둔(아직 구매 전) 항목
  const cartItems = await prisma.cartItem.findMany({
    where: { sellerId: seller.id },
    include: {
      user: { select: { name: true, email: true } },
      variant: { select: { name: true, price: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  // 상품 썸네일/이름 매핑 (OrderItem·CartItem 에 product relation 이 없어 별도 조회)
  const productIds = [
    ...new Set([
      ...orders.flatMap((o) => o.items.map((i) => i.productId)),
      ...cartItems.map((c) => c.productId),
    ]),
  ];
  const products = productIds.length
    ? await prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, thumbnail: true, basePrice: true, isVoiceRegistered: true } })
    : [];
  // 말로 등록한 상품(AI 비서)은 주문 내역에서도 구분해 보여 준다
  const voiceIds = new Set(products.filter((p) => p.isVoiceRegistered).map((p) => p.id));
  const productThumbMap = Object.fromEntries(products.map((p) => [p.id, p.thumbnail]));
  const productNameMap = Object.fromEntries(products.map((p) => [p.id, p.name]));
  const productPriceMap = Object.fromEntries(products.map((p) => [p.id, Number(p.basePrice)]));

  // 주문별 정산 수수료 안내(셀러 관점) 계산
  const feeMap = await buildOrderFeeInfoMap({
    viewpoint: "SELLER",
    contextSellerId: seller.id,
    orders: orders.map((o) => ({
      id: o.id,
      status: o.status,
      paymentStatus: o.paymentStatus,
      items: o.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        totalPrice: Number(i.totalPrice),
        productName: i.productName,
        variantName: i.variantName || i.variant?.name || null,
      })),
    })),
  });

  // 부분취소 요청 — 주문별 최신 1건 (대기 중 + 최근 7일 내 반려 건은 뱃지 안내용)
  const partialRequests = await prisma.partialCancelRequest.findMany({
    where: {
      orderId: { in: orders.map((o) => o.id) },
      OR: [
        { status: "REQUESTED" },
        { status: "REJECTED", processedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
  const partialReqMap = new Map<string, (typeof partialRequests)[number]>();
  for (const r of partialRequests) {
    if (!r.orderId) continue;
    // 대기 중 요청이 반려 이력보다 우선
    const cur = partialReqMap.get(r.orderId);
    if (!cur || (cur.status !== "REQUESTED" && r.status === "REQUESTED")) partialReqMap.set(r.orderId, r);
  }

  // 카드결제 주문서(SocialOrder PAID) — 상단 총매출·총건수 합산용 (대시보드와 동일 패턴, 취소 확정 제외)
  // Prisma 5 + MySQL: NULL 비교 버그 방지 및 top-level OR 충돌 방지를 위해 AND 안에 OR 래핑
  const socialCardOrders = await prisma.socialOrder.findMany({
    where: {
      sellerId: seller.id,
      orderType: "CARD",
      paymentStatus: "PAID",
      AND: [
        { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
      ],
    },
    select: { amount: true, partialCancelledAmount: true, paidAt: true, createdAt: true },
  }).catch(() => [] as { amount: any; partialCancelledAmount: any; paidAt: Date | null; createdAt: Date }[]);

  const socialSales = socialCardOrders
    .map((so) => ({
      amount: cardOrderNetAmount(so), // 부분취소 누적액 차감 — 정산과 같은 기준
      paidAt: (so.paidAt ?? so.createdAt ?? new Date(0)).toISOString(),
    }))
    .filter((so) => so.amount > 0);

  const serializedCart = cartItems.map((c) => ({
    id: c.id,
    userId: c.userId,
    userName: c.user.name || "",
    userEmail: c.user.email,
    productName: productNameMap[c.productId] || "(삭제된 상품)",
    variantName: c.variant?.name || null,
    quantity: c.quantity,
    price: c.variant?.price != null ? Number(c.variant.price) : (productPriceMap[c.productId] ?? 0),
    thumbnail: productThumbMap[c.productId] || null,
    createdAt: c.createdAt.toISOString(),
  }));

  const serialized = orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    userName: o.user?.name || o.shippingName || "비회원",
    userEmail: o.user?.email ?? "",
    sellerName: seller.shopName,
    sellerId: seller.id,
    brandName: null as string | null,
    brandId: null as string | null,
    finalAmount: Number(o.finalAmount),
    totalAmount: Number(o.totalAmount),
    shippingFee: Number(o.shippingFee),
    discountAmount: Number(o.discountAmount),
    discountType: o.discountType,
    status: o.status,
    paymentMethod: o.paymentMethod,
    shippingName: o.shippingName,
    shippingPhone: o.shippingPhone,
    shippingAddress: o.shippingAddress,
    shippingMemo: o.shippingMemo,
    snsAccounts: parseSnsAccounts((o as any).snsAccounts),
    createdAt: o.createdAt.toISOString(),
    paidAt: o.paidAt?.toISOString() || null,
    shippedAt: o.shippedAt?.toISOString() || null,
    deliveredAt: o.deliveredAt?.toISOString() || null,
    // 대표 썸네일 = 첫 상품 (OrderItem 에 product relation 이 없어 위에서 따로 조회한 맵 사용)
    thumbnail: (o.items[0] && productThumbMap[o.items[0].productId]) || null,
    // 셀러 본인 주문(sellerId 로 조회) — 목록·엑셀·인쇄에 이미 나가는 정보라 상세 모달도 연다 (관리자 화면과 같은 값)
    canViewDetail: true,
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      productName: i.productName,
      variantName: i.variantName || i.variant?.name || null,
      price: Number(i.price),
      quantity: i.quantity,
      totalPrice: Number(i.totalPrice),
      thumbnail: productThumbMap[i.productId] || null,
      isVoiceRegistered: voiceIds.has(i.productId),
    })),
    feeInfo: feeMap[o.id] ?? null,
    deliveryStatus: (o as any).deliveryStatus || null,
    deliveryCourier: (o as any).deliveryCourier || null,
    deliveryTracking: (o as any).deliveryTracking || null,
    deliveryUpdatedAt: (o as any).deliveryUpdatedAt?.toISOString() || null,
    paymentStatus: o.paymentStatus,
    cancelStatus: (o as any).cancelStatus || null,
    cancelType: (o as any).cancelType || null,
    cancelAmount: (o as any).cancelAmount != null ? Number((o as any).cancelAmount) : null,
    cancelFromSettlement: (o as any).cancelFromSettlement ?? false,
    // 부분취소 요청 버튼 노출 조건: PG 결제 건(pgTid 보유)만 부분환불 가능
    canPgCancel: Boolean((o as any).pgTid),
    partialCancelAmount: Number((o as any).partialCancelAmount ?? 0),
    // 할부개월 (일시불 0, 모르면 null) — 할부 건은 카드사가 부분취소를 거절할 수 있다고 미리 안내한다
    installmentMonths: installmentMonthsFromAuthData((o as any).pgAuthData),
    partialCancelRequest: (() => {
      const r = partialReqMap.get(o.id);
      if (!r) return null;
      return {
        id: r.id,
        amount: Math.round(Number(r.amount)),
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        rejectReason: r.rejectReason,
        processedAt: r.processedAt?.toISOString() || null,
      };
    })(),
  }));

  return (
    <div className="animate-fade-in">
      {/* 2026-11-26 판매 경로별 보기(라이브 판매 / 쿠폰·추천 코드 판매) */}
      {/* 2026-12-09 채널 방송실에는 셀러 개인용 '쿠폰·추천 코드 판매' 구분이 없다 */}
      {!channelRoom && <SalesChannelBar sellerProfileId={seller.id} active="live" />}
      <SellerOrdersTabs
        orders={serialized}
        sellerId={seller.id}
        sellerName={seller.shopName}
        cartItems={serializedCart}
        socialSales={socialSales}
        orderFormAvailable={orderFormAvailable}
        orderFormVisible={orderFormVisible}
        // 셀러샵 주문서 — 송장 입력 시 구매자 배송 시작 알림톡 스위치 초기값
        shippingAlimtalkEnabled={seller.shippingAlimtalkEnabled === true}
        // 결제 완료 시 셀러 본인에게 주문 접수 알림톡 스위치 초기값
        orderPlacedAlimtalkEnabled={seller.orderPlacedAlimtalkEnabled !== false}
        // 대시보드 '최근 주문'에서 눌러 들어온 경우 — 해당 탭·검색어로 연다
        initialTab={typeof searchParams?.tab === "string" ? searchParams.tab : undefined}
        initialQuery={typeof searchParams?.q === "string" ? searchParams.q.slice(0, 100) : ""}
        channelRoom={channelRoom}
      />
    </div>
  );
}
