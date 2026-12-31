import { buyerCancelRequestFrom, readOrderPaymentData } from "@/lib/orderCancelData";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cleanupStalePendingOrders, VISIBLE_ORDER_FILTER } from "@/lib/orderCleanup";
import { parseSnsAccounts } from "@/lib/utils";
import { buildOrderFeeInfoMap } from "@/lib/orderFee";
import { loadOrderList, orderSalesTotals } from "@/lib/orderList";
import PaymentReviewPanel from "@/components/admin/PaymentReviewPanel";
import { paymentReviewWhere } from "@/lib/paymentReview";
import OrderManagementClient from "@/components/shared/OrderManagementClient";
import { cardOrderNetAmount } from "@/lib/shopOrderSettlement";
import { installmentMonthsFromAuthData } from "@/lib/seedpayCancelHint";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  // 방치된 미결제 주문 정리 (이탈 PENDING 이 목록·DB 에 남지 않도록)
  await cleanupStalePendingOrders().catch(() => {});

  // 미결제 PENDING + 결제 전 이탈한 CANCELLED(pgTid 없음) 제외
  const { orders, info, partial } = await loadOrderList(VISIBLE_ORDER_FILTER, searchParams, {
    user: { select: { name: true, email: true } },
    seller: { select: { id: true, shopName: true } },
    items: { include: { variant: { select: { name: true } } } },
  });
  const salesSummary = partial ? await orderSalesTotals(VISIBLE_ORDER_FILTER) : null;

  // 결제가 됐는지 확인하지 못한 주문 — 아래 목록(미결제 제외)에는 나오지 않으므로 맨 위에 따로 보여 준다
  const reviews = await prisma.order.findMany({
    where: paymentReviewWhere(), orderBy: { createdAt: "desc" }, take: 50,
    select: {
      id: true, orderNumber: true, finalAmount: true, pgProvider: true, pgTid: true, createdAt: true, shippingName: true,
      user: { select: { name: true } }, seller: { select: { shopName: true } },
    },
  });
  const reviewLogs = reviews.length ? await prisma.paymentLog.findMany({
    where: { orderId: { in: reviews.map((r) => r.id) }, status: "fail" },
    orderBy: { createdAt: "desc" }, select: { orderId: true, message: true },
  }) : [];

  // Get product → brand mapping
  const productIds = [...new Set(orders.flatMap(o => o.items.map(i => i.productId)))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true, thumbnail: true, brandId: true, middleAdminId: true,
      brand: { select: { id: true, brandName: true, middleAdminId: true } },
    },
  });
  const productBrandMap = Object.fromEntries(products.map(p => [p.id, p.brand]));
  const productThumbMap = Object.fromEntries(products.map(p => [p.id, p.thumbnail]));
  // 발주서 구분 필터용 상품 공급자 메타
  const productMetaMap = Object.fromEntries(
    products.map((p) => [p.id, {
      productMiddleAdminId: p.middleAdminId ?? null,
      brandId: p.brand?.id ?? null,
      brandMiddleAdminId: p.brand?.middleAdminId ?? null,
    }])
  );

  // 패키지 주문과 연결된 orderId 목록
  const packageOrderItems = await prisma.packageOrderItem.findMany({
    where: { orderId: { in: orders.map((o) => o.id) } },
    select: { orderId: true },
  });
  const packageOrderIdSet = new Set(packageOrderItems.map((p) => p.orderId).filter(Boolean));

  // 셀러 부분취소 요청 (대기 중) — 주문별 최신 1건
  const pendingPartialRequests = await prisma.partialCancelRequest.findMany({
    where: { orderId: { in: orders.map((o) => o.id) }, status: "REQUESTED" },
    orderBy: { createdAt: "desc" },
  });
  const partialReqMap = new Map<string, (typeof pendingPartialRequests)[number]>();
  for (const r of pendingPartialRequests) {
    if (!r.orderId) continue;
    if (!partialReqMap.has(r.orderId)) partialReqMap.set(r.orderId, r);
  }

  // Get all sellers and brands for filters
  // 필터에는 라이브 셀러만: 채널 방송실 계정(같은 이름 반복)과 공동구매 셀러(주문이 공동구매 몰에 따로 쌓임)는 뺀다
  const { channelSlotIds, excludeSlotWhere } = await import("@/lib/liveChannel");
  const slotIds = await channelSlotIds().catch(() => [] as string[]);
  const allSellers = await prisma.sellerProfile.findMany({
    where: excludeSlotWhere({ groupStore: { is: null } }, slotIds),
    select: { id: true, shopName: true },
    orderBy: { shopName: "asc" },
  });
  const allBrands = await prisma.brandProfile.findMany({
    select: { id: true, brandName: true, middleAdmin: { select: { name: true } } },
    orderBy: { brandName: "asc" },
  });
  // 발주서 구분 필터용 파트너 목록 + 브랜드→관리 파트너명 매핑
  const allMiddleAdmins = await prisma.middleAdminProfile.findMany({
    select: { id: true, name: true }, orderBy: { name: "asc" },
  });
  const brandManagerMap: Record<string, string> = {};
  allBrands.forEach((b) => { if (b.middleAdmin?.name) brandManagerMap[b.id] = b.middleAdmin.name; });

  // 주문별 정산 수수료 안내(최고관리자 관점) 계산 — 전체 수익 구조
  const feeMap = await buildOrderFeeInfoMap({
    viewpoint: "ADMIN",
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

  const serialized = orders.map((o) => {
    // Determine brand from first item
    const firstBrand = o.items.length > 0 ? productBrandMap[o.items[0].productId] : null;
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      userName: o.user?.name || o.shippingName || "비회원",
      userEmail: o.user?.email ?? "",
      sellerName: o.seller.shopName,
      sellerId: o.seller.id,
      brandName: firstBrand?.brandName || null,
      brandId: firstBrand?.id || null,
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
      thumbnail: o.items.length ? productThumbMap[o.items[0].productId] || null : null,
      items: o.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        productName: i.productName,
        variantName: i.variantName || i.variant?.name || null,
        price: Number(i.price),
        quantity: i.quantity,
        totalPrice: Number(i.totalPrice),
        thumbnail: productThumbMap[i.productId] || null,
        productMiddleAdminId: productMetaMap[i.productId]?.productMiddleAdminId ?? null,
        brandId: productMetaMap[i.productId]?.brandId ?? null,
        brandMiddleAdminId: productMetaMap[i.productId]?.brandMiddleAdminId ?? null,
      })),
      feeInfo: feeMap[o.id] ?? null,
      canViewDetail: true,
      isPackageOrder: packageOrderIdSet.has(o.id),
      deliveryStatus: (o as any).deliveryStatus || null,
      deliveryCourier: (o as any).deliveryCourier || null,
      deliveryTracking: (o as any).deliveryTracking || null,
      deliveryUpdatedAt: (o as any).deliveryUpdatedAt?.toISOString() || null,
      paymentStatus: o.paymentStatus,
      cancelStatus: (o as any).cancelStatus || null,
      cancelType: (o as any).cancelType || null,
      cancelAmount: (o as any).cancelAmount != null ? Number((o as any).cancelAmount) : null,
      cancelFromSettlement: (o as any).cancelFromSettlement ?? false,
      // 부분취소 버튼 노출 조건: PG 결제 건(pgTid 보유)만 API 취소 가능
      canPgCancel: Boolean(o.pgTid),
      buyerCancelRequested: o.paymentStatus === "COMPLETED" && !o.cancelStatus && buyerCancelRequestFrom(readOrderPaymentData(o.pgAuthData))?.status === "REQUESTED",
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
    };
  });

  const serializedSellers = allSellers.map((s) => ({ id: s.id, name: s.shopName }));
  const serializedBrands = allBrands.map((b) => ({ id: b.id, name: b.brandName }));

  // 카드결제 주문서(SocialOrder PAID) — 상단 총매출·총건수 합산용 (대시보드와 동일 패턴, 취소 확정 제외)
  // Prisma 5 + MySQL: NULL 비교 버그 방지 및 top-level OR 충돌 방지를 위해 AND 안에 OR 래핑
  const socialCardOrders = await prisma.socialOrder.findMany({
    where: {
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

  return (
    <div className="animate-fade-in">
      <PaymentReviewPanel rows={reviews.map((r) => ({
        id: r.id, orderNumber: r.orderNumber, buyer: r.user?.name || r.shippingName || "비회원", seller: r.seller.shopName,
        amount: Number(r.finalAmount), provider: r.pgProvider, pgTid: r.pgTid, createdAt: r.createdAt.toISOString(),
        reason: reviewLogs.find((l) => l.orderId === r.id)?.message.slice(0, 200) ?? null,
      }))} />
      <OrderManagementClient
        orders={serialized}
        sellers={serializedSellers}
        brands={serializedBrands}
        role="SUPER_ADMIN"
        poFilter="admin"
        middleAdmins={allMiddleAdmins.map((m) => ({ id: m.id, name: m.name }))}
        brandManagerMap={brandManagerMap}
        canManageDelivery={true}
        socialSales={socialSales}
        // 대시보드 '최근 주문'·알림에서 눌러 들어온 주문번호(q)로 전체 주문에서 찾아 연다
        listInfo={info}
        salesSummary={salesSummary}
      />
    </div>
  );
}
