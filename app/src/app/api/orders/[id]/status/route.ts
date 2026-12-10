import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessOrder } from "@/lib/guestOrder";

export const dynamic = "force-dynamic";

// /checkout/complete 페이지에서 ONGI 같은 비동기 콜백 PG 의 결제 결과 확정을 위해
// 주문 상태를 폴링하기 위한 최소 정보 응답.
// 비회원 주문은 주문 생성 시 발급된 게스트 쿠키 토큰으로 본인 확인한다.
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const session = await auth();

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      userId: true,
      guestToken: true,
      status: true,
      paymentStatus: true,
      pgProvider: true,
      pgTid: true,
    },
  });
  if (!order) {
    return NextResponse.json({ error: "ORDER_NOT_FOUND" }, { status: 404 });
  }
  if (!canAccessOrder(order, session?.user?.id)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  return NextResponse.json({
    id: order.id,
    status: order.status,
    paymentStatus: order.paymentStatus,
    pgProvider: order.pgProvider,
    pgTid: order.pgTid,
  });
}
