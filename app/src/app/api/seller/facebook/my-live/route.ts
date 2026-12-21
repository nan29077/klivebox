import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { pageAccessOf } from "@/lib/facebook/connection";
import { findPageLiveVideo, isFbTokenInvalid } from "@/lib/facebook/graph";

// GET /api/seller/facebook/my-live — 연결한 Facebook 페이지에서 지금 진행 중인 방송 찾기 (2026-11-30)
export async function GET() {
  const session = await auth();
  if (!session || session.user?.role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 이용할 수 있어요." }, { status: 403 });
  const blocked = await influencerApiBlock(session);
  if (blocked) return blocked;
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } });
  if (!seller) return NextResponse.json({ error: "라이브 셀러 정보를 찾을 수 없어요." }, { status: 404 });
  const page = await pageAccessOf(seller.id);
  if (!page) return NextResponse.json({ live: false, connected: false });
  const r = await findPageLiveVideo(page.pageId, page.token);
  if (!r.ok) return NextResponse.json({ live: false, connected: true, error: isFbTokenInvalid(r) ? "Facebook 페이지 연결이 끊겼어요. 채널 연동에서 다시 연결해 주세요." : "Facebook 에서 방송을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." });
  if (!r.data) return NextResponse.json({ live: false, connected: true });
  return NextResponse.json({ live: true, connected: true, liveUrl: r.data.url, videoId: r.data.videoId, title: r.data.title });
}
