import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hotCached } from "@/lib/hotCache";

export const dynamic = "force-dynamic";

/**
 * GET — 대시보드가 "주문이 바뀌었는지"만 가볍게 묻는 주소(2026-12-26).
 * 셀러는 자기 주문, 최고관리자는 전체 주문의 개수·결제 건수·마지막 변경 시각을 한 줄로 합쳐 준다.
 * 값이 달라졌을 때만 화면이 대시보드를 다시 계산한다. 날짜(한국시간)도 넣어 자정에 '오늘' 숫자가 새로 시작된다.
 */
export async function GET() {
  const user = (await auth())?.user;
  if (!user?.id) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  let sellerId: string | null = null;
  if (user.role === "SELLER") {
    sellerId = (await prisma.sellerProfile.findUnique({ where: { userId: user.id }, select: { id: true } }))?.id ?? null;
    if (!sellerId) return NextResponse.json({ error: "셀러 프로필이 없습니다." }, { status: 404 });
  } else if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  try {
    const pulse = await hotCached(`order-pulse:${sellerId ?? "all"}`, 4000, async () => {
      const where = sellerId ? { sellerId } : {};
      const total = { _count: { _all: true }, _max: { updatedAt: true } } as const;
      const [orders, paidOrders, forms, paidForms] = await Promise.all([
        prisma.order.aggregate({ where, ...total }),
        prisma.order.count({ where: { ...where, status: { in: ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] } } }),
        prisma.socialOrder.aggregate({ where, ...total }),
        prisma.socialOrder.count({ where: { ...where, paymentStatus: "PAID" } }),
      ]);
      const mark = (r: typeof orders | typeof forms, paid: number) => `${r._count._all}.${paid}.${r._max.updatedAt?.getTime() ?? 0}`;
      return `${mark(orders, paidOrders)}|${mark(forms, paidForms)}`;
    });
    const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    return NextResponse.json({ pulse: `${day}|${pulse}` }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[dashboard/order-pulse]", e);
    return NextResponse.json({ error: "주문 변경을 확인하지 못했습니다." }, { status: 503 });
  }
}
