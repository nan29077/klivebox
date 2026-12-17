import { NextResponse } from "next/server";
import { cronAuthError } from "@/lib/cronAuth";
import { isIvsConfigured } from "@/lib/ivs";
import { recollectRecentIvsUsages, syncSellerAwsCosts } from "@/lib/ivsUsage";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// 자체 송출(IVS) 셀러별 비용 동기화 크론.
//  1) Cost Explorer(sellerId 태그 그룹) → 셀러별 일별 실제 청구액 (이번 달 전체 재동기화, 청구 데이터는 보통 24시간 뒤 반영)
//  2) 최근 48시간 안에 끝난 자체 송출 라이브 사용량 재집계 (CloudWatch 지표·녹화 반영 지연 흡수)
// EC2 crontab 예) 매일 06:00 KST:
//   0 6 * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/aws-cost-sync
// Cost Explorer API 는 호출 1회당 0.01 USD 가 든다.
export async function GET(request: Request) {
  // 비밀번호는 머리글로만 받는다(2026-12-17, lib/cronAuth.ts)
  const denied = cronAuthError(request);
  if (denied) return denied;
  if (!isIvsConfigured()) return NextResponse.json({ error: "AWS 자격증명 미설정" }, { status: 503 });

  // 기본: 이번 달 전체(월초 5일까지는 지난달부터) 재동기화. ?days=N 이면 최근 N일만
  const url = new URL(request.url);
  const daysParam = parseInt(url.searchParams.get("days") || "", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(62, daysParam) : undefined;
  const [costs, usages] = await Promise.all([
    syncSellerAwsCosts(days).catch((e) => ({ error: String(e?.message || e) })),
    recollectRecentIvsUsages(48).catch((e) => ({ error: String(e?.message || e) })),
  ]);
  return NextResponse.json({ ok: true, costs, usages });
}
