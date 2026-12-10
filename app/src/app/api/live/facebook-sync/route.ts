import { NextRequest, NextResponse } from "next/server";
import { syncFacebookComments } from "@/lib/facebook/chat";

// POST { liveId } — Facebook 라이브 댓글 → 우리 채팅 (2026-11-30)
// 시청 화면·방송자 화면이 라이브 진행 중 5초마다 부른다. 서버가 라이브당 한 번만 Facebook 에 묻고,
// 새 댓글을 채팅에 저장하면 기존 채팅 갱신(/api/live?mode=detail)으로 모두에게 보인다.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const liveId = String(body?.liveId || "");
  if (!liveId) return NextResponse.json({ error: "liveId가 필요합니다." }, { status: 400 });
  try {
    const r = await syncFacebookComments(liveId);
    if (r.error === "not_found") return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    return NextResponse.json(r);
  } catch (e) {
    console.error("[live/facebook-sync]", (e as Error)?.message);
    return NextResponse.json({ skipped: "error" });
  }
}
