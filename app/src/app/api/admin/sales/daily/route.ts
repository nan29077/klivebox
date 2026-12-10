import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getMonthSales } from "@/lib/dailySalesServer";
import { currentKstMonth, isValidMonth } from "@/lib/dailySales";

export const dynamic = "force-dynamic";

/**
 * 최고관리자 대시보드 매출 캘린더 — 한 달 일별 매출.
 *   GET /api/admin/sales/daily?month=2026-11[&sellerId=<SellerProfile.id>]
 * 계좌입금 주문서는 넣지 않는다. 간편계좌 등 K 라이브 박스 결제망 결제는 모두 넣는다. (lib/dailySales.ts)
 */
export async function GET(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  const url = new URL(request.url);
  const month = url.searchParams.get("month") || currentKstMonth();
  if (!isValidMonth(month)) {
    return NextResponse.json({ error: "month 형식이 올바르지 않습니다. (예: 2026-11)" }, { status: 400 });
  }
  const sellerId = (url.searchParams.get("sellerId") || "").trim() || null;
  try {
    const data = await getMonthSales(month, sellerId);
    return NextResponse.json({ success: true, ...data });
  } catch (e) {
    console.error("[admin/sales/daily]", (e as Error)?.message ?? e);
    return NextResponse.json({ error: "매출 조회 중 오류가 발생했습니다." }, { status: 500 });
  }
}
