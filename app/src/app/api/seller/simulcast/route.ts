// 셀러 YouTube 동시 송출 상태 — 켜짐 여부, 서버 준비 여부, YouTube 채널 연결, 최근 동시 송출 결과
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSellerProfile, shortformErrorResponse } from "@/lib/shortform/server";
import { getSimulcastSetting, simulcastConfigured } from "@/lib/simulcast";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { seller } = await requireSellerProfile();
    const s = await prisma.sellerProfile.findUnique({
      where: { id: seller.id },
      select: { youtubeAccessToken: true, youtubeRefreshToken: true, youtubeChannelTitle: true },
    });
    const last = await prisma.liveSimulcast.findFirst({ where: { sellerId: seller.id }, orderBy: { startedAt: "desc" } }).catch(() => null);
    return NextResponse.json({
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
