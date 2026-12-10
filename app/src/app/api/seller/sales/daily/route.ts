import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getGroupMonthSales, getMonthSales } from "@/lib/dailySalesServer";
import { currentKstMonth, isValidMonth } from "@/lib/dailySales";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러 대시보드 매출 캘린더 — 본인 샵의 한 달 일별 매출.
 *   GET /api/seller/sales/daily?month=2026-11
 * 계좌입금 주문서는 넣지 않는다. 간편계좌 등 K 라이브 박스 결제망 결제는 모두 넣는다. (lib/dailySales.ts)
 */
export async function GET(request: Request) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  const isGroupSeller=session.user.role==="GROUP_SELLER";
  if (session.user.role !== "SELLER" && !isGroupSeller) {
    return NextResponse.json({ error: "셀러만 조회할 수 있습니다." }, { status: 403 });
  }
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true, isApproved:true },
  });
  if (!seller || (isGroupSeller && !seller.isApproved)) {
    return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 403 });
  }
  const url = new URL(request.url);
  const month = url.searchParams.get("month") || currentKstMonth();
  if (!isValidMonth(month)) {
    return NextResponse.json({ error: "month 형식이 올바르지 않습니다. (예: 2026-11)" }, { status: 400 });
  }
  try {
    const data = await (isGroupSeller ? getGroupMonthSales(month,seller.id) : getMonthSales(month,seller.id));
    return NextResponse.json({ success: true, ...data });
  } catch (e) {
    console.error("[seller/sales/daily]", (e as Error)?.message ?? e);
    return NextResponse.json({ error: "매출 조회 중 오류가 발생했습니다." }, { status: 500 });
  }
}
