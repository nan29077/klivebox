import "server-only";
import { prisma } from "@/lib/prisma";
import { shownLivePrice } from "@/lib/live/price";
import { hotCached } from "@/lib/hotCache";
import { sellerProfileImage } from "@/lib/sellerLive";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import type { MallLiveFeed, MallLiveView } from "./live-types";
import { demoLives, isLiveDemoEnabled } from "./live-demo";
const publicPlayback = (value: string | null) => {
  try {
    const u = new URL(value ?? "");
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};
// playableOnly=false: K 라이브 박스 '라이브' 목록용 — 자체 송출 주소가 없거나 외부(유튜브·페이스북) 송출인
// 방송도 시청 페이지로 들어갈 수 있으니 목록에 넣는다. K 브랜드몰 미니 플레이어는 재생 가능한 방송만 쓴다.
async function load(playableOnly = true): Promise<MallLiveView[]> {
  const rows = await prisma.liveStream.findMany({
    where: {
      ...(playableOnly ? { platform: IVS_PLATFORM } : {}),
      status: "LIVE",
      seller: { user: { isActive: true } },
    },
    select: {
      id: true,
      sellerId: true,
      shareCode: true,
      title: true,
      description: true,
      thumbnailImage: true,
      startedAt: true,
      viewerCount: true,
      seller: {
        select: {
          shopName: true,
          slug: true,
          shopLogo: true,
          shopBanner: true,
          category: true,
          ivsPlaybackUrl: true,
          user: { select: { avatar: true } },
        },
      },
      // 셀러가 노출을 켠 상품만(2026-12-03 — isActive 는 '지금 소개 중' 표시라 상품 고르는 기준이 아님)
      _count: { select: { products: { where: { isVisible: true } } } },
      products: {
        where: { isVisible: true },
        orderBy: { sortOrder: "asc" },
        take: 3,
        select: {
          livePrice: true,
          product: {
            select: { id: true, name: true, thumbnail: true, basePrice: true },
          },
        },
      },
    },
    orderBy: [{ startedAt: "desc" }, { createdAt: "desc" }],
  });
  // 2026-12-08 2차: 채널 방송실 방송은 채널(방송실 1) 이름·사진·샵 주소로, 진행 셀러를 함께 보여 준다
  const { channelLiveInfo } = await import("@/lib/liveChannel");
  const chMap = await channelLiveInfo(rows.map((l) => ({ id: l.id, sellerId: l.sellerId }))).catch(() => new Map());
  return rows.flatMap((l) => {
    const playbackUrl = publicPlayback(l.seller.ivsPlaybackUrl) ?? (playableOnly ? null : "");
    if (playbackUrl === null) return [];
    const ch = chMap.get(l.id);
    return [
      {
        id: l.id,
        code: l.shareCode,
        title: l.title,
        description: l.description?.slice(0, 500) ?? null,
        thumbnail:
          l.thumbnailImage ??
          l.seller.shopBanner ??
          l.products[0]?.product.thumbnail ??
          null,
        startedAt: l.startedAt?.toISOString() ?? null,
        viewerCount: Math.max(0, l.viewerCount),
        seller: {
          name: ch?.root.shopName || l.seller.shopName,
          slug: ch?.root.slug || l.seller.slug,
          logo: ch ? ch.root.shopLogo || sellerProfileImage(l.seller) : sellerProfileImage(l.seller),
          category: l.seller.category || "라이프스타일",
        },
        appear: ch?.appear ? { name: ch.appear.shopName, image: ch.appear.image, slug: ch.appear.slug } : null,
        playbackUrl,
        productCount: l._count.products,
        products: l.products.map((p) => ({
          id: p.product.id,
          name: p.product.name,
          thumbnail: p.product.thumbnail,
          price: shownLivePrice("LIVE", p.livePrice, p.product.basePrice) ?? Number(p.product.basePrice),
        })),
      },
    ];
  });
}
/**
 * 예시 라이브를 보여줄지.
 * - 로컬 미리보기: 항상(실제 방송 뒤에 붙임)
 * - 그 밖: 몰에 실제 진열 상품이 하나도 없는 오픈 준비 기간 + 실제 방송이 없을 때만
 */
export async function liveDemoActive(): Promise<boolean> {
  if (isLiveDemoEnabled()) return true;
  try {
    const { mallCatalogDemo } = await import("./server");
    return await mallCatalogDemo();
  } catch {
    return false;
  }
}

export const isDemoLiveId = (id: string) => id.startsWith("demo-live-");

export async function getMallLiveFeed(opts: { includeUnplayable?: boolean } = {}): Promise<MallLiveFeed> {
  const all = !!opts.includeUnplayable;
  const demo = (await liveDemoActive()) ? demoLives() : [];
  const join = (real: MallLiveView[]) => (isLiveDemoEnabled() ? [...real, ...demo] : real.length ? real : demo);
  try {
    return {
      lives: join(all ? await hotCached("klivebox-live-now", 5000, () => load(false)) : await hotCached("mall-ivs-live-feed", 5000, () => load(true))),
      updatedAt: new Date().toISOString(),
      unavailable: false,
      readonlyPreview: isReadonlyPreview(),
    };
  } catch {
    console.error("[mall/live] 자체 송출 목록 조회 실패");
    return {
      lives: demo,
      updatedAt: new Date().toISOString(),
      unavailable: demo.length === 0,
      readonlyPreview: isReadonlyPreview(),
    };
  }
}
