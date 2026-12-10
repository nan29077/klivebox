import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { lookupBlocked } from "@/lib/simpleRateLimit";

export const dynamic = "force-dynamic";

// 비회원 주문 조회 — 주문번호 + 주문 시 입력한 연락처로 본인 확인.
// 회원 주문(userId 있음)은 이 경로로 노출하지 않는다 (마이페이지에서 조회).
export async function POST(request: Request) {
  // 횟수 제한 (2026-11-26): 접속 주소당 10분에 10번
  const limited = lookupBlocked(request, "guest-lookup", 10);
  if (limited) return NextResponse.json({ error: limited }, { status: 429 });
  const body = await request.json().catch(() => ({}));
  const orderNumber = String(body.orderNumber ?? "").trim().toUpperCase();
  const phoneDigits = String(body.phone ?? "").replace(/[^0-9]/g, "");

  if (!orderNumber || phoneDigits.length < 10) {
    return NextResponse.json(
      { error: "주문번호와 연락처를 정확히 입력해 주세요." },
      { status: 400 },
    );
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber },
    select: {
      id: true,
      orderNumber: true,
      userId: true,
      status: true,
      paymentStatus: true,
      deliveryStatus: true,
      deliveryCourier: true,
      deliveryTracking: true,
      totalAmount: true,
      shippingFee: true,
      discountAmount: true,
      finalAmount: true,
      shippingName: true,
      shippingPhone: true,
      shippingAddress: true,
      createdAt: true,
      paidAt: true,
      seller: { select: { shopName: true } },
      items: {
        select: {
          productName: true,
          variantName: true,
          price: true,
          quantity: true,
          totalPrice: true,
        },
      },
    },
  });

  // 존재하지 않는 주문번호 / 회원 주문 / 연락처 불일치 — 열거 방지를 위해 동일 응답.
  const notFound = NextResponse.json(
    { error: "일치하는 비회원 주문을 찾을 수 없습니다. 주문번호와 연락처를 확인해 주세요." },
    { status: 404 },
  );
  if (!order || order.userId) return notFound;
  const orderPhoneDigits = (order.shippingPhone ?? "").replace(/[^0-9]/g, "");
  if (!orderPhoneDigits || orderPhoneDigits !== phoneDigits) return notFound;

  return NextResponse.json({
    order: {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      deliveryStatus: order.deliveryStatus,
      deliveryCourier: order.deliveryCourier,
      deliveryTracking: order.deliveryTracking,
      totalAmount: Number(order.totalAmount),
      shippingFee: Number(order.shippingFee),
      discountAmount: Number(order.discountAmount),
      finalAmount: Number(order.finalAmount),
      shippingName: order.shippingName,
      shippingAddress: order.shippingAddress,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      sellerName: order.seller.shopName,
      items: order.items.map((i) => ({
        productName: i.productName,
        variantName: i.variantName,
        price: Number(i.price),
        quantity: i.quantity,
        totalPrice: Number(i.totalPrice),
      })),
    },
  });
}
