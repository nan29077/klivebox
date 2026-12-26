// 셀러 YouTube 연동 상태 — 켜짐 여부, 동시 송출 서버 준비 여부, YouTube 채널 연결, 최근 동시 송출 결과, 방송 중 채팅 연결(liveId)
// 채널 방송실은 방송실마다 따로 켜고 끈다(YouTube 채널 연결은 채널 공용).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSellerProfile, shortformErrorResponse } from "@/lib/shortform/server";
import { getSimulcastSetting, simulcastConfigured, startSimulcast } from "@/lib/simulcast";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { seller } = await requireSellerProfile(true);
    const s = await prisma.sellerProfile.findUnique({
      where: { id: seller.id },
      select: { youtubeAccessToken: true, youtubeRefreshToken: true, youtubeChannelTitle: true },
    });
    const last = await prisma.liveSimulcast.findFirst({ where: { sellerId: seller.id }, orderBy: { startedAt: "desc" } }).catch(() => null);
    const liveId = req.nextUrl.searchParams.get("liveId");
    const live = liveId
      ? await prisma.liveStream.findFirst({ where: { id: liveId, sellerId: seller.id, status: "LIVE", platform: "IVS" }, select: { ytLiveChatId: true } })
      : null;
    return NextResponse.json({
      chatLinked: live ? !!live.ytLiveChatId : null,
      configured: simulcastConfigured(),
      enabled: (await getSimulcastSetting(seller.id)).enabled,
      youtube: {
        connected: !!(s?.youtubeAccessToken && s?.youtubeRefreshToken),
        channelTitle: s?.youtubeChannelTitle ?? null,
        envReady: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      },
      last: last
        ? { status: last.status, error: last.error, startedAt: last.startedAt, youtubeUrl: last.broadcastId ? `https://www.youtube.com/watch?v=${last.broadcastId}` : null }
        : null,
    });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { seller } = await requireSellerProfile(true);
    const b = await req.json().catch(() => ({}));
    if (typeof b?.enabled !== "boolean") return NextResponse.json({ error: "켜기 또는 끄기를 선택해 주세요." }, { status: 400 });
    await prisma.sellerShortformSetting.upsert({
      where: { sellerId: seller.id },
      create: { sellerId: seller.id, ytSimulcastEnabled: b.enabled },
      update: { ytSimulcastEnabled: b.enabled },
    });
    // 방송 중에 켜면 다음 방송까지 기다리지 않고 바로 동시 송출한다(동시 송출 서버가 없으면 아무 일도 하지 않는다)
    if (b.enabled && simulcastConfigured()) {
      const live = await prisma.liveStream.findFirst({ where: { sellerId: seller.id, status: "LIVE", platform: "IVS" }, select: { id: true } });
      if (live) void startSimulcast(live.id);
    }
    return NextResponse.json({ enabled: b.enabled });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
