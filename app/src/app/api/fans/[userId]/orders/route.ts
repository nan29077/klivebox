import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { VISIBLE_ORDER_FILTER } from "@/lib/orderCleanup";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// 팬(구매회원)의 구매내역 조회.
// - SUPER_ADMIN: 해당 회원의 모든 주문
// - SELLER: 자기 샵에서 발생한 해당 회원의 주문만 (타 셀러 주문은 비노출)
export async function GET(
  _req: Request,
  { params }: { params: { userId: string } }
) {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== "SUPER_ADMIN" && role !== "SELLER")) {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

  const where: any = { ...VISIBLE_ORDER_FILTER, userId: params.userId };

  if (role === "SELLER") {
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "라이브 셀러 프로필이 없습니다." }, { status: 403 });
    }
    where.sellerId = seller.id;
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      seller: { select: { shopName: true } },
      items: { include: { variant: { select: { name: true } } } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  // 상품 썸네일 매핑 (OrderItem 에 product relation 이 없어 별도 조회)
  const productIds = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, thumbnail: true },
      })
    : [];
  const thumbMap = Object.fromEntries(products.map((p) => [p.id, p.thumbnail]));

  const serialized = orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    sellerName: o.seller.shopName,
    status: o.status,
    paymentMethod: o.paymentMethod,
    finalAmount: Number(o.finalAmount),
    totalAmount: Number(o.totalAmount),
    shippingFee: Number(o.shippingFee),
    discountAmount: Number(o.discountAmount),
    createdAt: o.createdAt.toISOString(),
    paidAt: o.paidAt?.toISOString() || null,
    thumbnail: o.items.length ? thumbMap[o.items[0].productId] || null : null,
    items: o.items.map((i) => ({
      id: i.id,
      productName: i.productName,
      variantName: i.variantName || i.variant?.name || null,
      price: Number(i.price),
      quantity: i.quantity,
      totalPrice: Number(i.totalPrice),
      thumbnail: thumbMap[i.productId] || null,
    })),
  }));

  // 셀러샵 주문서(결제 완료) — 라이브 구매에 포함
  const forms = await prisma.socialOrder
    .findMany({
      where: {
        buyerUserId: params.userId,
        paymentStatus: "PAID",
        ...(where.sellerId ? { sellerId: where.sellerId as string } : {}),
      },
      select: { id: true, sellerId: true, title: true, amount: true, orderType: true, cancelStatus: true, createdAt: true, paidAt: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    .catch(() => []);
  const formShops = forms.length
    ? new Map(
        (await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set(forms.map((f) => f.sellerId))] } }, select: { id: true, shopName: true } })).map((x) => [x.id, x.shopName]),
      )
    : new Map<string, string>();
  // 폐쇄몰 주문 — 셀러는 자기가 캡틴이었던 주문만(구독을 옮긴 뒤 주문은 보이지 않음)
  const mallOrders = await prisma.mallOrder
    .findMany({
      where: {
        userId: params.userId,
        status: { not: "PENDING" },
        ...(where.sellerId ? { captainSellerId: where.sellerId as string } : {}),
      },
      select: {
        id: true, orderNumber: true, status: true, finalAmount: true, payMethod: true, createdAt: true, paidAt: true,
        items: { select: { id: true, productName: true, optionLabel: true, quantity: true, unitPrice: true, lineAmount: true, product: { select: { thumbnail: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    .catch(() => []);

  const all = [
    ...serialized.map((o) => ({ ...o, channel: "LIVE" as const })),
    ...forms.map((f) => ({
      id: f.id,
      orderNumber: "주문서",
      sellerName: formShops.get(f.sellerId) ?? "",
      status: f.cancelStatus === "COMPLETED" ? "CANCELLED" : "PAID",
      paymentMethod: f.orderType === "CARD" ? "CARD" : "BANK_TRANSFER",
      finalAmount: Number(f.amount ?? 0),
      totalAmount: Number(f.amount ?? 0),
      shippingFee: 0,
      discountAmount: 0,
      createdAt: (f.createdAt ?? f.paidAt ?? new Date(0)).toISOString(),
      paidAt: f.paidAt?.toISOString() || null,
      thumbnail: null as string | null,
      items: [{ id: f.id + "-form", productName: f.title || "셀러샵 주문서", variantName: null as string | null, price: Number(f.amount ?? 0), quantity: 1, totalPrice: Number(f.amount ?? 0), thumbnail: null as string | null }],
      channel: "LIVE" as const,
    })),
    ...mallOrders.map((m) => ({
      id: m.id,
      orderNumber: m.orderNumber,
      sellerName: "폐쇄몰",
      status: m.status as string,
      paymentMethod: m.payMethod,
      finalAmount: Number(m.finalAmount),
      totalAmount: Number(m.finalAmount),
      shippingFee: 0,
      discountAmount: 0,
      createdAt: m.createdAt.toISOString(),
      paidAt: m.paidAt?.toISOString() || null,
      thumbnail: m.items[0]?.product?.thumbnail ?? null,
      items: m.items.map((i) => ({
        id: i.id,
        productName: i.productName,
        variantName: i.optionLabel,
        price: Number(i.unitPrice),
        quantity: i.quantity,
        totalPrice: Number(i.lineAmount),
        thumbnail: i.product?.thumbnail ?? null,
      })),
      channel: "MALL" as const,
    })),
  ].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const LIVE_OK = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"];
  const MALL_OK = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"];
  const paid = (o: (typeof all)[number]) => (o.channel === "MALL" ? MALL_OK : LIVE_OK).includes(o.status);
  const sum = (ch?: "LIVE" | "MALL") => all.filter((o) => (!ch || o.channel === ch) && paid(o)).reduce((s, o) => s + o.finalAmount, 0);
  const summary = {
    orderCount: all.length,
    totalSpent: sum(),
    live: sum("LIVE"),
    mall: sum("MALL"),
    liveCount: all.filter((o) => o.channel === "LIVE").length,
    mallCount: all.filter((o) => o.channel === "MALL").length,
  };

  return NextResponse.json({ orders: all, summary });
}
