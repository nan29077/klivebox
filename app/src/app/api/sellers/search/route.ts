import { webHref } from "@/lib/webLink";
import { channelSlotIds } from "@/lib/liveChannel";
import { liveRoomPath } from "@/lib/live/share";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isSellerLive, sellerProfileImage } from "@/lib/sellerLive";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";

export const dynamic = "force-dynamic";

// 셀러 이름 검색(자동완성) — 메인 페이지 히어로 검색에서 사용.
// MySQL 기본 collation 으로 대소문자 무시 검색(mode:"insensitive" 사용 불가).
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim();

  if (!q) {
    return NextResponse.json({ sellers: [] });
  }

  const sellers = await prisma.sellerProfile.findMany({
    where: {
      isApproved: true,
      groupStore: { is: null },
      user: { isActive: true },
      // 인플루언서(셀러 승인 전, 몰 전용)는 검색에 보이지 않는다 (2026-11-22)
      userId: { notIn: await influencerOnlyUserIds() },
      // 2026-12-08 파트너·에이전시 채널 방송실 제외
      id: { notIn: await channelSlotIds().catch(() => [] as string[]) },
      OR: [
        { shopName: { contains: q } },
        { slug: { contains: q } },
        { mood: { contains: q } },
        { category: { contains: q } },
      ],
    },
    select: {
      id: true,
      slug: true,
      shopName: true,
      shopLogo: true,
      category: true,
      mood: true,
      totalFans: true,
      isManualLive: true,
      user: { select: { avatar: true } },
      liveLink: true,
      liveStreams: { where: { status: "LIVE" }, take: 1, select: { id: true, shareCode: true, externalUrl: true } },
    },
    orderBy: { totalFans: "desc" },
    take: 8,
  });

  return NextResponse.json({
    sellers: sellers.map((s) => ({
      slug: s.slug,
      shopName: s.shopName,
      category: s.category,
      mood: s.mood,
      totalFans: s.totalFans,
      profileImage: sellerProfileImage(s),
      isLive: isSellerLive(s),
      liveHref: (() => {
        const live = s.liveStreams?.[0];
        // 진행중 인앱 라이브는 항상 K 라이브 박스 시청페이지로 연결 (외부 URL 직접연결 금지)
        if (live) return liveRoomPath(s.id, "channel");
        return webHref(s.liveLink);
      })(),
      // 인앱 라이브가 없고 수동 liveLink만 있을 때에만 외부 링크로 처리
      isExternalLive: !s.liveStreams?.[0] && !!webHref(s.liveLink),
    })),
  });
}
