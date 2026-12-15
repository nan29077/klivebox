import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// K 라이브 박스 라이브 목록 '지난 방송' (2026-12-04) — 최근 30일 안에 끝난 방송. 다시보기가 있는 방송을 먼저, 그다음 최근에 끝난 순.
// 로그인 없이 조회 가능(공개 정보만). 테스트 계정·쉬는 셀러·승인 전 셀러는 뺀다. 카드를 누르면 셀러 라이브 대문(/live/코드)으로 간다.
export async function GET() {
  try {
    const since = new Date(Date.now() - 30 * 86400_000);
    const rows = await prisma.liveStream.findMany({
      where: {
        status: "ENDED",
        startedAt: { not: null },
        OR: [{ endedAt: { gte: since } }, { endedAt: null, startedAt: { gte: since } }],
        seller: { isApproved: true, user: { isActive: true } },
      },
      orderBy: [{ endedAt: "desc" }, { startedAt: "desc" }],
      take: 120,
      select: {
        id: true,
        sellerId: true,
        shareCode: true,
        title: true,
        thumbnailImage: true,
        offThumbnailUrl: true,
        startedAt: true,
        endedAt: true,
        isVodSaved: true,
        peakViewerCount: true,
        seller: { select: { userId: true, shopName: true, slug: true, shopLogo: true, category: true } },
        _count: { select: { products: { where: { isVisible: true } } } },
      },
    });
    const tests = new Set(
      rows.length
        ? (
            await (prisma as any).testAccount
              ?.findMany({ where: { userId: { in: [...new Set(rows.map((r) => r.seller.userId))] } }, select: { userId: true } })
              .catch(() => [])
          )?.map((t: { userId: string }) => t.userId) ?? []
        : [],
    );
    const picked = rows
      .filter((r) => !tests.has(r.seller.userId))
      .sort((a, b) => Number(b.isVodSaved) - Number(a.isVodSaved))
      .slice(0, 40);
    // 2026-12-08 2차: 채널 방송실 방송은 채널 이름·샵 주소로, 진행 셀러를 함께
    const { channelLiveInfo } = await import("@/lib/liveChannel");
    const chMap = await channelLiveInfo(picked.map((r) => ({ id: r.id, sellerId: r.sellerId }))).catch(() => new Map());
    const lives = picked
      .map((r) => ({
        code: r.shareCode,
        title: r.title,
        thumbnail: r.offThumbnailUrl || r.thumbnailImage || null,
        startedAt: r.startedAt?.toISOString() ?? null,
        endedAt: r.endedAt?.toISOString() ?? null,
        hasReplay: r.isVodSaved,
        viewerCount: r.peakViewerCount,
        productCount: r._count.products,
        seller: chMap.get(r.id)
          ? { name: chMap.get(r.id)!.root.shopName, slug: chMap.get(r.id)!.root.slug, logo: chMap.get(r.id)!.root.shopLogo, category: r.seller.category }
          : { name: r.seller.shopName, slug: r.seller.slug, logo: r.seller.shopLogo, category: r.seller.category },
        appear: chMap.get(r.id)?.appear ? { name: chMap.get(r.id)!.appear!.shopName, image: chMap.get(r.id)!.appear!.image, slug: chMap.get(r.id)!.appear!.slug } : null,
      }));
    return NextResponse.json({ lives }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[live/recent]", e);
    return NextResponse.json({ lives: [], unavailable: true });
  }
}
