import { NextResponse } from "next/server";
import { cronAuthError } from "@/lib/cronAuth";
import { runLiveNoticeQueue } from "@/lib/live/noticeQueue";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// 라이브 알림톡 이어 보내기 크론 — 1분마다(2026-12-16, 인수인계 A6).
//  방송마다 남은 대상 중 100명(잔액 이내)씩 보낸다. 보내기 직전 방송 상태·수신 동의를 다시 확인한다.
// EC2 crontab 예)
//   * * * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/live-notices
export async function GET(request: Request) {
  // 비밀번호는 머리글로만 받는다(2026-12-17, lib/cronAuth.ts)
  const denied = cronAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, ...(await runLiveNoticeQueue()) });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
