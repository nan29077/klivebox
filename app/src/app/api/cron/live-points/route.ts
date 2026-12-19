import { NextResponse } from "next/server";
import { cronAuthError } from "@/lib/cronAuth";
import { isIvsConfigured } from "@/lib/ivs";
import { meterAllLivePoints } from "@/lib/livePoints";
import { recordLivePointsHeartbeat } from "@/lib/livePointsWatchdog";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// 자체 송출 포인트 계량 크론 — 1분마다(2026-12-19). 방송 중인 방송실은 매번, 나머지는 약 5분에 한 번 계량한다.
//  채널이 있는 셀러마다 [마지막 계량 시각, 지금-10분) 사용량을 CloudWatch 에서 읽어 포인트를 차감하고,
//  공개 방송 중에는 잔액이 바닥나도 끊지 않고 미납으로 이어 가며(30·10·5분 전 경고), 방송 밖 송출만 끊고 키를 회수한다.
// EC2 crontab 예)
//   * * * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/live-points
export async function GET(request: Request) {
  // 비밀번호는 머리글로만 받는다(2026-12-17, lib/cronAuth.ts)
  const denied = cronAuthError(request);
  if (denied) return denied;
  if (!isIvsConfigured()) return NextResponse.json({ error: "AWS 자격증명 미설정" }, { status: 503 });
  // 실행할 때마다 하트비트를 남긴다 — 감시 크론(cleanup-pending)이 이걸 보고 멈춤·오류를 관리자에게 알린다
  try {
    const result = await meterAllLivePoints();
    await recordLivePointsHeartbeat(result);
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    await recordLivePointsHeartbeat({ fatal: String(e?.message || e) });
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
