import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getStats } from "@/lib/analytics/aggregate";
import { addDays, isDayString, kstDay } from "@/lib/analytics/classify";
import { getAnalyticsSettings } from "@/lib/analytics/settings";

export const dynamic = "force-dynamic";

// 최고관리자 > 통계 조회. ?from=YYYY-MM-DD&to=YYYY-MM-DD (한국 날짜, 둘 다 포함, 최대 400일)
export async function GET(request: Request) {
  const session = await auth();
  if (!session || (session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  const { searchParams } = new URL(request.url);
  const today = kstDay();
  let to = searchParams.get("to") || today;
  let from = searchParams.get("from") || addDays(today, -6);
  if (!isDayString(to) || to > today) to = today;
  if (!isDayString(from)) from = addDays(to, -6);
  if (from > to) [from, to] = [to, from];
  if (from < addDays(to, -399)) from = addDays(to, -399);

  const settings = await getAnalyticsSettings();
  try {
    const stats = await getStats(from, to);
    return NextResponse.json({ ready: true, ...stats, settings });
  } catch (e: any) {
    // 통계 테이블이 아직 없을 때 (SQL 파일 실행 전)
    const msg = String(e?.message || "");
    if (/doesn't exist|analytics_/i.test(msg)) {
      return NextResponse.json({ ready: false, from, to, settings });
    }
    console.error("[admin/stats] error:", e);
    return NextResponse.json({ error: "통계를 불러오지 못했습니다." }, { status: 500 });
  }
}
