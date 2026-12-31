import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cleanupStalePendingOrders, VISIBLE_ORDER_FILTER } from "@/lib/orderCleanup";
import { parseSnsAccounts } from "@/lib/utils";
import { buildOrderFeeInfoMap } from "@/lib/orderFee";
import { loadOrderList, summarizeSales } from "@/lib/orderList";
import OrderManagementClient from "@/components/shared/OrderManagementClient";

export const dynamic = "force-dynamic";

export default async function BrandOrdersPage({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  const session = await auth();
  if (session?.user?.role !== "BRAND_ADMIN") redirect("/");

  const brand = await prisma.brandProfile.findUnique({
    where: { userId: session!.user!.id },
    include: { products: { select: { id: true, supplyPrice: true } } },
  });
  if (!brand) redirect("/");

  // 방치된 미결제 주문 정리 (이탈 PENDING 이 목록·DB 에 남지 않도록)
  await cleanupStalePendingOrders().catch(() => {});

  const productIds = brand.products.map((p) => p.id);
  const ownItems = { itemType: "PRODUCT", productId: { in: productIds } };
  // 미결제 PENDING + 결제 전 이탈한 CANCELLED(pgTid 없음) 제외
  const scope = { ...VISIBLE_ORDER_FILTER, items: { some: ownItems } };
  const { orders, info, partial } = await loadOrderList(scope, searchParams, {
    user: { select: { name: true, email: true } },
    seller: { select: { id: true, shopName: true } },
    items: { where: ownItems, include: { variant: { select: { name: true } } } },
  });

  // 상품 썸네일 매핑 (브랜드 상품만)
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, thumbnail: true },
  });
  const productThumbMap = Object.fromEntries(products.map((p) => [p.id, p.thumbnail]));

  // Get sellers who sell this brand's products
  const sellers = await prisma.sellerProfile.findMany({
    where: { orders: { some: scope } },
    select: { id: true, shopName: true },
    orderBy: { shopName: "asc" },
  });

  // 주문별 정산 수수료 안내(브랜드 공급자 관점) 계산 — 본인 공급 상품만
  const feeMap = await buildOrderFeeInfoMap({
    viewpoint: "SUPPLIER",
    supplierBrandId: brand.id,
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

  const prices = new Map(brand.products.map(p => [p.id, p.supplyPrice]));
  const salesSummary = partial
    ? summarizeSales((await prisma.order.findMany({
        where: scope,
        select: { status: true, createdAt: true, items: { where: ownItems, select: { productId: true, quantity: true, supplyPriceSnap: true } } },
      })).map(o => ({
        status: o.status, createdAt: o.createdAt,
        amount: o.items.reduce((sum, i) => sum + Number(i.supplyPriceSnap ?? prices.get(i.productId) ?? 0) * i.quantity, 0),
      })))
    : null;
  const serialized = orders.map(o => {
    const items = o.items.map(i => {
      const price = Number(i.supplyPriceSnap ?? prices.get(i.productId) ?? 0);
      return {
        id: i.id, productId: i.productId, productName: i.productName,
        variantName: i.variantName || i.variant?.name || null,
        price, quantity: i.quantity, totalPrice: price * i.quantity, thumbnail: productThumbMap[i.productId] || null,
      };
    });
    const subtotal = items.reduce((sum, i) => sum + i.totalPrice, 0);
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      userName: o.user?.name || o.shippingName || "비회원",
      userEmail: o.user?.email ?? "",
      sellerName: o.seller.shopName,
      sellerId: o.seller.id,
      brandName: brand.brandName,
      brandId: brand.id,
      finalAmount: subtotal,
      totalAmount: subtotal,
      shippingFee: 0,
      discountAmount: 0,
      discountType: null,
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
      items,
      feeInfo: feeMap[o.id] ?? null,
      deliveryStatus: (o as any).deliveryStatus || null,
      deliveryCourier: (o as any).deliveryCourier || null,
      deliveryTracking: (o as any).deliveryTracking || null,
      deliveryUpdatedAt: (o as any).deliveryUpdatedAt?.toISOString() || null,
      paymentStatus: o.paymentStatus,
      cancelStatus: (o as any).cancelStatus || null,
      cancelType: (o as any).cancelType || null,
      cancelAmount: null,
      cancelFromSettlement: (o as any).cancelFromSettlement ?? false,
    };
  });

  const serializedSellers = sellers.map((s) => ({ id: s.id, name: s.shopName }));

  return (
    <div className="animate-fade-in">
      <OrderManagementClient
        orders={serialized}
        sellers={serializedSellers}
        brands={[{ id: brand.id, name: brand.brandName }]}
        role="BRAND_ADMIN"
        canManageDelivery={true}
        listInfo={info}
        salesSummary={salesSummary}
      />
    </div>
  );
}
