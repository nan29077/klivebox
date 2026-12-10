import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { touchLiveViewer, leaveLiveViewer } from "@/lib/liveViewers";
import { auth } from "@/lib/auth";
import { recordLiveViewer, shouldRecordViewer, VIEWER_COOKIE, VIEWER_COOKIE_MAX_AGE } from "@/lib/live/viewerLog";

export const dynamic = "force-dynamic";

// POST: 시청 화면의 "보는 중" 신호 (인증 불필요)
//  body: { viewerKey: string, leave?: boolean }
//  - 20초마다 호출, 페이지를 떠날 때 leave:true 로 한 번 더 호출(sendBeacon)
//  - 응답: 현재 시청자 수 · 최고 시청자 수 · 좋아요 수
export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> | { code: string } },
) {
  try {
    const { code } = await Promise.resolve(params);
    const body = await req.json().catch(() => ({}));
    const viewerKey = typeof body?.viewerKey === "string" ? body.viewerKey.slice(0, 64) : "";
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(viewerKey)) {
      return NextResponse.json({ error: "viewerKey 가 올바르지 않습니다." }, { status: 400 });
    }

    const live = await prisma.liveStream.findUnique({
      where: { shareCode: code },
      select: { id: true, status: true, sellerId: true },
    });
    if (!live) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    if (live.status !== "LIVE") return NextResponse.json({ skipped: "not_live" });

    const viewerCount = body?.leave
      ? await leaveLiveViewer(live.id, viewerKey)
      : await touchLiveViewer(live.id, viewerKey);
    // 2026-12-06 방송별 시청자 기록(핵심 지표 — 라방 구매 전환율). 같은 시청자는 30초에 한 번만 저장, 실패해도 시청은 그대로
    if (!body?.leave && shouldRecordViewer(live.id, viewerKey)) {
      let userId: string | null = null;
      try {
        const session = await auth();
        userId = (session?.user as { id?: string } | undefined)?.id ?? null;
      } catch {}
      await recordLiveViewer({ liveId: live.id, sellerId: live.sellerId, viewerKey, userId });
    }
    const latest = await prisma.liveStream.findUnique({
      where: { id: live.id },
      select: { peakViewerCount: true, likeCount: true },
    });
    const res = NextResponse.json({
      viewerCount,
      peakViewerCount: Math.max(latest?.peakViewerCount ?? 0, viewerCount),
      likeCount: latest?.likeCount ?? 0,
    });
    // 이 브라우저에서 만든 주문에 같은 시청자 키를 남기려고 쿠키로 심는다(주문↔시청 연결)
    if (!body?.leave) {
      res.cookies.set(VIEWER_COOKIE, viewerKey, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: VIEWER_COOKIE_MAX_AGE });
    }
    return res;
  } catch (e) {
    console.error("[live/viewers]", e);
    return NextResponse.json({ skipped: "error" });
  }
}
