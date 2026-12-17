import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

// 예약 작업(크론) 인증 공통(2026-12-17)
//  - 비밀번호(CRON_SECRET)는 "Authorization: Bearer ..." 머리글로만 받는다.
//    주소 뒤(?key=)로 받으면 서버·프록시 접속 기록에 비밀번호가 그대로 남을 수 있어 받지 않는다.
//  - 미설정이면 503, 틀리면 401.
export function cronAuthError(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET 미설정" }, { status: 503 });
  const header = request.headers.get("authorization") || "";
  const provided = header.replace(/^Bearer\s+/i, "");
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  if (!header || a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "인증 실패" }, { status: 401 });
  }
  return null;
}
