import "server-only";
import { influencerOnlyUserIds } from "./accounts";
import { prisma } from "@/lib/prisma";
import { hotCached } from "@/lib/hotCache";
import { mallSellerPortrait } from "./seller-portrait";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import type { MallSellerFeed } from "./seller-types";

/** 목록에는 공개 프로필과 자체 송출 상태만 포함한다. 비밀 송출키·연락처는 조회하지 않는다. */
export async function getMallSellers(): Promise<MallSellerFeed> {
  try {
    const sellers = await hotCached(
      "mall-public-live-sellers-v4",
      5000,
      async () => {
        // K 라이브 박스 기능이 꺼진 인플루언서는 라이브 셀러 목록에 나오지 않는다(2026-11-22)
        const hidden = await influencerOnlyUserIds();
        const rows = await prisma.sellerProfile.findMany({
          where: { isApproved: true, user: { isActive: true }, ...(hidden.length ? { userId: { notIn: hidden } } : {}) },
          select: {
            id: true,
            slug: true,
            shopName: true,
            shopDescription: true,
            shopLogo: true,
            shopBanner: true,
            category: true,
            mood: true,
            user: { select: { avatar: true, image: true } },
            _count: { select: { followers: true } },
            liveStreams: {
              where: { status: "LIVE", platform: IVS_PLATFORM },
              select: { shareCode: true },
              orderBy: { startedAt: "desc" },
              take: 1,
            },
          },
          orderBy: [
            { isRecommended: "desc" },
            { totalFans: "desc" },
            { createdAt: "desc" },
          ],
        });
        return rows.map((s) => ({
          id: s.id,
          slug: s.slug,
          name: s.shopName,
          description: s.shopDescription?.slice(0, 240) ?? "",
          category: s.category?.trim() || "라이프스타일",
          mood: s.mood?.slice(0, 100) ?? "",
          portrait: mallSellerPortrait(
            s.id,
            s.shopLogo,
            s.user?.avatar,
            s.user?.image,
          ),
          banner: s.shopBanner,
          followers: s._count.followers,
          liveCode: s.liveStreams[0]?.shareCode ?? null,
        }));
      },
    );
    return { sellers, unavailable: false };
  } catch {
    console.error("[mall/sellers] 셀러 목록 조회 실패");
    return { sellers: [], unavailable: true };
  }
}

/** 셀러 선택 시 기존 라이브 커머스 채널로 연결한다. 신규 방송 생성 등 DB 쓰기를 하지 않는다. */
export async function getMallSellerChannel(slug: string) {
  const seller = await prisma.sellerProfile.findFirst({
    where: { slug, isApproved: true, user: { isActive: true } },
    select: { id: true, slug: true, shopName: true },
  });
  if (!seller) return null;
  const [active, scheduled, previous] = await Promise.all([
    prisma.liveStream.findFirst({
      where: { sellerId: seller.id, status: "LIVE" },
      select: { shareCode: true },
      orderBy: { startedAt: "desc" },
    }),
    prisma.liveStream.findFirst({
      where: { sellerId: seller.id, status: "SCHEDULED" },
      select: { shareCode: true },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
    }),
    prisma.liveStream.findFirst({
      where: { sellerId: seller.id, status: "ENDED" },
      select: { shareCode: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return {
    ...seller,
    code: (active ?? scheduled ?? previous)?.shareCode ?? null,
  };
}
