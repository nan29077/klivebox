import { NextResponse } from "next/server";
import { autoEndStaleLives } from "@/lib/live/autoEnd";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// 방송 자동 종료 크론 — 5분마다(2026-12-16).
//  자체 송출은 송출 신호가 1시간 끊기면, 외부 방송(YouTube 등)은 시작 12시간 뒤 종료한다.
// EC2 crontab 예)
//   */5 * * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/live-auto-end
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET 미설정" }, { status: 503 });
  const auth = request.headers.get("authorization");
  const url = new URL(request.url);
  const provided = auth?.replace(/^Bearer\s+/i, "") || url.searchParams.get("key");
  if (provided !== secret) return NextResponse.json({ error: "인증 실패" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await autoEndStaleLives()) });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
