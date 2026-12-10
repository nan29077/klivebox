import { NextResponse } from "next/server";
import { isIvsConfigured } from "@/lib/ivs";
import { meterAllLivePoints } from "@/lib/livePoints";
import { recordLivePointsHeartbeat } from "@/lib/livePointsWatchdog";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// 자체 송출 포인트 계량 크론 — 5분마다.
//  채널이 있는 셀러마다 [마지막 계량 시각, 지금-10분) 사용량을 CloudWatch 에서 읽어 포인트를 차감하고,
//  잔액이 바닥나면 송출을 끊고 스트림 키를 회수한다(충전하면 다시 발급).
// EC2 crontab 예)
//   */5 * * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/live-points
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET 미설정" }, { status: 503 });
  const auth = request.headers.get("authorization");
  const url = new URL(request.url);
  const provided = auth?.replace(/^Bearer\s+/i, "") || url.searchParams.get("key");
  if (provided !== secret) return NextResponse.json({ error: "인증 실패" }, { status: 401 });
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
