import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { applyBuyerOrderAction } from "@/lib/mall/buyerRequest";
import { getSessionUser, mallDemo, mallErrorResponse } from "@/lib/mall/server";
import { DEMO_ORDERS } from "@/lib/mall/demo-my";
import { serializeOrder } from "@/lib/mall/orderView";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    if (await mallDemo()) {
      const d = DEMO_ORDERS.find((x) => x.id === params.id);
      return d ? NextResponse.json({ order: d, demo: true }) : NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }
    const o = await prisma.mallOrder.findFirst({ where: { id: params.id, userId: user.id, groupSellerId:null }, include: { items: true } });
    if (!o) return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    return NextResponse.json({ order: serializeOrder(o) });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// PATCH /api/mall/orders/[id] { action: "cancel" | "confirm" | "test-pay", reason? }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const own = await prisma.mallOrder.findFirst({ where: { id: params.id, userId: user.id, groupSellerId:null }, select: { id: true } });
    if (!own) return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    return await applyBuyerOrderAction(req,params.id,user.id);
  } catch (e) {
    return mallErrorResponse(e);
  }
}
