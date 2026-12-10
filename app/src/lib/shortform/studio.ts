import "server-only";
// 숏폼 스튜디오(편집 화면) API 공용 — 셀러(내 숏폼)와 최고관리자(몰 숏폼)가 같은 API 를 쓴다.
//   ?scope=admin → 최고관리자, 소유자 sellerId=null
import { prisma } from "@/lib/prisma";
import { workerMode, uploadMode, transcribeMode } from "./config";
import { parseEditSpec } from "./types";
import { requireAdmin, requireSellerProfile, resolveLinkedProducts, ShortformError } from "./server";

export type StudioOwner = { sellerId: string | null; admin: boolean; userId: string; sellerName: string | null };

export async function studioOwner(req: Request): Promise<StudioOwner> {
  const scope = new URL(req.url).searchParams.get("scope");
  if (scope === "admin") {
    const u = await requireAdmin();
    return { sellerId: null, admin: true, userId: u.id, sellerName: null };
  }
  const { user, seller } = await requireSellerProfile();
  return { sellerId: seller.id, admin: false, userId: user.id, sellerName: seller.shopName };
}

export const capabilities = () => ({ worker: workerMode(), upload: uploadMode(), transcribe: transcribeMode() });

export function studioListItem(sf: any) {
  return {
    id: sf.id,
    title: sf.title,
    status: sf.status,
    sourceType: sf.sourceType,
    coverUrl: sf.coverUrl,
    videoUrl: sf.videoUrl,
    durationSec: sf.durationSec,
    isPublished: sf.isPublished,
    isPinned: sf.isPinned,
    sortOrder: sf.sortOrder,
    mallStatus: sf.mallStatus,
    mallRejectReason: sf.mallRejectReason,
    shareCode: sf.shareCode,
    renderError: sf.renderError,
    stats: { views: sf.viewCount, completes: sf.completeCount, watchSeconds: sf.watchSeconds, likes: sf.likeCount, clicks: sf.clickCount, orders: sf.orderCount },
    productCount: sf._count?.products ?? sf.products?.length ?? 0,
    updatedAt: sf.updatedAt,
    createdAt: sf.createdAt,
  };
}

export async function studioDetail(sf: any) {
  return {
    ...studioListItem(sf),
    description: sf.description,
    sourceId: sf.sourceId,
    sourceUrl: sf.sourceUrl,
    sourceDuration: sf.sourceDuration,
    editSpec: parseEditSpec(sf.editSpec),
    products: await resolveLinkedProducts(sf.sellerId, sf.products ?? []),
    renderedAt: sf.renderedAt,
  };
}

/** VOD 를 가져올 셀러들 — 채널 방송실이면 그 채널의 모든 방송실 */
export async function vodOwnerIds(sellerId: string): Promise<string[]> {
  try {
    const { channelMemberIds } = await import("@/lib/liveChannel");
    return await channelMemberIds(sellerId);
  } catch {
    return [sellerId];
  }
}

/** 내가 편집할 수 있는 원본: 자체 송출 VOD + 올린 영상 */
export async function studioSources(owner: StudioOwner) {
  const [vods, media] = await Promise.all([
    owner.sellerId
      ? prisma.liveStream.findMany({
          // 2026-12-08 2차: 채널 스튜디오는 모든 방송실의 지난 방송을 편집한다
          where: { sellerId: { in: await vodOwnerIds(owner.sellerId) }, platform: "IVS", status: "ENDED" },
          orderBy: { endedAt: "desc" },
          take: 40,
          select: { id: true, title: true, thumbnailImage: true, startedAt: true, endedAt: true, vodUrl: true, peakViewerCount: true },
        })
      : Promise.resolve([]),
    prisma.shortFormMedia.findMany({ where: { sellerId: owner.sellerId }, orderBy: { createdAt: "desc" }, take: 60 }),
  ]);
  return {
    vods: vods.map((v) => ({
      id: v.id,
      title: v.title,
      thumbnail: v.thumbnailImage,
      startedAt: v.startedAt,
      endedAt: v.endedAt,
      durationSec: v.startedAt && v.endedAt ? Math.round((v.endedAt.getTime() - v.startedAt.getTime()) / 1000) : null,
      ready: !!v.vodUrl,
      peakViewers: v.peakViewerCount,
    })),
    media: media.map((m) => ({ id: m.id, title: m.title, url: m.url, status: m.status, durationSec: m.durationSec, sizeBytes: m.sizeBytes, createdAt: m.createdAt })),
  };
}

export async function activeMusic() {
  return prisma.shortFormMusic.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], select: { id: true, title: true, artist: true, mood: true, url: true, durationSec: true } });
}

export function readOnlyGuard(demo: boolean) {
  if (demo) throw new ShortformError("미리보기에서는 저장되지 않아요. DB 준비 후 이용할 수 있어요.", 409);
}
