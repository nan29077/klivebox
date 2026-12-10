// 셀러 판매 경로별 매출 (최고관리자, 2026-11-26) — GET ?sellerId=SellerProfile.id&m=YYYY-MM
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { channelTotals, kstMonthRange } from "@/lib/salesChannels";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const sellerId = req.nextUrl.searchParams.get("sellerId") ?? "";
  if (!sellerId) return NextResponse.json({ error: "셀러를 골라 주세요." }, { status: 400 });
  const r = kstMonthRange(req.nextUrl.searchParams.get("m"));
  const totals = await channelTotals(prisma as any, sellerId, r.from, r.to);
  return NextResponse.json({ month: r.month, ...totals });
}
