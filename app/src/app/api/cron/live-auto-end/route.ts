import { NextResponse } from "next/server";
import { cronAuthError } from "@/lib/cronAuth";
import { autoEndStaleLives } from "@/lib/live/autoEnd";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// 방송 자동 종료 크론 — 5분마다(2026-12-16).
//  자체 송출은 송출 신호가 1시간 끊기면, 외부 방송(YouTube 등)은 시작 12시간 뒤 종료한다.
// EC2 crontab 예)
//   */5 * * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/live-auto-end
export async function GET(request: Request) {
  // 비밀번호는 머리글로만 받는다(2026-12-17, lib/cronAuth.ts)
  const denied = cronAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, ...(await autoEndStaleLives()) });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
