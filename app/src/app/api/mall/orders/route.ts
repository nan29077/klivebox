import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { placeOrder } from "@/lib/mall/core";
import { getSessionUser, mallDemo, mallErrorResponse } from "@/lib/mall/server";
import { DEMO_ORDERS } from "@/lib/mall/demo-my";
import { serializeOrder } from "@/lib/mall/orderView";
import { isSafeTestDatabase } from "@/lib/testLogin";

export const dynamic = "force-dynamic";

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// GET /api/mall/orders — 내 주문 목록
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    if (await mallDemo()) return NextResponse.json({ orders: DEMO_ORDERS, demo: true }); // 미리보기 예시
    const rows = await prisma.mallOrder.findMany({
      where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100, include: { items: true },
    });
    return NextResponse.json({ orders: rows.map(serializeOrder) });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// POST /api/mall/orders — 주문 생성(금액은 서버에서 다시 계산). 결제할 금액이 있으면 결제창 주소를 돌려준다.
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const a = body.address ?? {};
    const address = {
      receiverName: clip(a.receiverName, 40),
      receiverPhone: clip(a.receiverPhone, 20).replace(/[^0-9-]/g, ""),
      zipCode: clip(a.zipCode, 10),
      address1: clip(a.address1, 200),
      address2: clip(a.address2, 200),
      memo: clip(a.memo, 200),
    };
    if (!address.receiverName || !address.receiverPhone || !address.address1)
      return NextResponse.json({ error: "받는 분, 연락처, 주소를 입력해 주세요." }, { status: 400 });
    const items = Array.isArray(body.items)
      ? body.items.map((i: any) => ({ productId: String(i.productId), quantity: Number(i.quantity), optionLabel: i.optionLabel ? String(i.optionLabel) : null }))
      : [];
    const order = await placeOrder(prisma, {
      userId: user.id,
      items,
      pointRequested: Number(body.pointRequested) || 0,
      address,
      payMethod: "CARD",
    });
    const pending = order.status === "PENDING";
    return NextResponse.json({
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      finalAmount: Number(order.finalAmount),
      payUrl: pending ? `/api/mall/pay/launch?orderId=${order.id}&full=1` : null,
      testPay: pending && isSafeTestDatabase(),
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
