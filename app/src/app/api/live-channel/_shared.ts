// 파트너·에이전시 라이브 채널 API 공통 (2026-12-08, K 라이브 박스)
import { NextResponse } from "next/server";
import { AgencyError } from "@/lib/agency";
import { LiveChannelError } from "@/lib/liveChannel";

export function channelFail(e: unknown, where: string) {
  if (e instanceof LiveChannelError || e instanceof AgencyError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(`[live-channel] ${where}`, e);
  return NextResponse.json({ error: "처리 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
}
