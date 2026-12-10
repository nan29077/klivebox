import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// 채널 인증 화면 자동 판독 — 2026-11-23 채널 인증 폐지로 사용하지 않는다(기록 보존).
export async function POST() {
  return NextResponse.json({ error: "채널 인증은 종료됐어요." }, { status: 410 });
}
