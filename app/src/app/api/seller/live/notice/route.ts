import { NextRequest, NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { noticeOverview, resumeLiveNotice, setNoticeAutoResume, stopLiveNotice } from "@/lib/live/noticeQueue";

export const dynamic = "force-dynamic";

// 라이브 알림톡 나눠 보내기 패널(2026-12-16, 인수인계 A6) — 방송 주인 셀러만
async function requireOwner(liveId: unknown) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 }) };
  if (session.user.role !== "SELLER") return { error: NextResponse.json({ error: "방송 주인만 쓸 수 있어요." }, { status: 403 }) };
  const blocked = await influencerApiBlock(session);
  if (blocked) return { error: blocked };
  if (typeof liveId !== "string" || !liveId) return { error: NextResponse.json({ error: "방송을 찾을 수 없어요." }, { status: 400 }) };
  const [me, live] = await Promise.all([
    prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } }),
    prisma.liveStream.findUnique({ where: { id: liveId }, select: { id: true, sellerId: true, status: true } }),
  ]);
  if (!live) return { error: NextResponse.json({ error: "방송을 찾을 수 없어요." }, { status: 404 }) };
  if (!me || me.id !== live.sellerId) return { error: NextResponse.json({ error: "방송 주인만 쓸 수 있어요." }, { status: 403 }) };
  return { live };
}

export async function GET(req: NextRequest) {
  const liveId = new URL(req.url).searchParams.get("liveId");
  const owned = await requireOwner(liveId);
  if (owned.error) return owned.error;
  const overview = await noticeOverview(owned.live.id);
  return NextResponse.json(overview, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const owned = await requireOwner(body?.liveId);
  if (owned.error) return owned.error;
  const liveId = owned.live.id;
  const action = String(body?.action || "");
  if (action === "auto_resume") {
    await setNoticeAutoResume(liveId, Boolean(body.value));
  } else if (action === "resume") {
    if (owned.live.status !== "LIVE") return NextResponse.json({ error: "방송 중일 때만 이어서 보낼 수 있어요." }, { status: 409 });
    const r = await resumeLiveNotice(liveId);
    if (r.state === "WAITING_BALANCE") return NextResponse.json({ error: "알림톡 잔액이 없어요. 충전한 뒤 다시 눌러 주세요.", result: r }, { status: 409 });
    if (r.state === "FAILED") return NextResponse.json({ error: r.reason || "알림톡을 보내지 못했어요.", result: r }, { status: 400 });
  } else if (action === "stop") {
    await stopLiveNotice(liveId);
  } else {
    return NextResponse.json({ error: "알 수 없는 요청이에요." }, { status: 400 });
  }
  return NextResponse.json(await noticeOverview(liveId));
}
