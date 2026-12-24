import { channelSlotIds } from "@/lib/liveChannel";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import SellerSearchClient from "@/components/shared/SellerSearchClient";
import { getFeatureFlags } from "@/lib/settings";
import { sellerProfileImage } from "@/lib/sellerLive";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";
import { liveStudioCodes } from "@/lib/liveStudio";

export const dynamic = "force-dynamic";

export default async function SellersPage() {
  const { seller: FEATURE_SELLER } = await getFeatureFlags();
  if (!FEATURE_SELLER) notFound();

  // 인플루언서(셀러 승인 전, 몰 전용)는 셀러 목록에 보이지 않는다 (2026-11-22)
  const hiddenUserIds = await influencerOnlyUserIds();
  const sellers = await prisma.sellerProfile.findMany({
    // 2026-12-08 파트너·에이전시 채널 방송실은 셀러 목록에 넣지 않는다
    where: { isApproved: true, groupStore: { is: null }, user: { isActive: true }, userId: { notIn: hiddenUserIds }, id: { notIn: await channelSlotIds().catch(() => [] as string[]) } },
    include: {
      user: { select: { name: true, avatar: true } },
      _count: { select: { shopProducts: { where: { product: { isLiveOnly: false } } }, fans: true } },
      // 현재 라이브 중인지 확인
      liveStreams: {
        where: { status: "LIVE" },
        select: { id: true, title: true, shareCode: true, viewerCount: true },
        take: 1,
      },
      // 셀러가 판매하는 상품 이미지를 가져옴
      shopProducts: {
        where: { isActive: true, product: { isLiveOnly: false } },
        take: 6,
        orderBy: { createdAt: "desc" },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              thumbnail: true,
              basePrice: true,
              slug: true,
              images: { take: 1, select: { url: true } },
            },
          },
        },
      },
      // 콘텐츠 포스트 이미지도 가져옴
      contentPosts: {
        where: { isPublished: true },
        take: 6,
        orderBy: { createdAt: "desc" },
        select: { images: true },
      },
    },
    orderBy: { totalFans: "desc" },
  });

  // 카드의 프로필·라이브 스튜디오 버튼이 갈 라이브 송출 입구 코드 (2026-11-24)
  const studioCodes = await liveStudioCodes(sellers.map((s) => s.id));

  const serialized = sellers.map((s) => {
    // 상품 이미지 수집
    const productImages = s.shopProducts
      .map((sp) => sp.product.thumbnail || sp.product.images[0]?.url || null)
      .filter(Boolean) as string[];

    // 콘텐츠 이미지 수집
    const contentImages = s.contentPosts
      .flatMap((cp) => parseJsonArray(cp.images))
      .filter(Boolean);

    // 합쳐서 최대 6개
    const allImages = [...new Set([...contentImages, ...productImages])].slice(
      0,
      6,
    );

    // 상품 정보
    const products = s.shopProducts.map((sp) => ({
      id: sp.product.id,
      name: sp.product.name,
      thumbnail: sp.product.thumbnail || sp.product.images[0]?.url || null,
      basePrice: Number(sp.product.basePrice),
      slug: sp.product.slug,
    }));

    // 해시태그 생성 (카테고리, 무드 기반)
    const tags: string[] = [];
    if (s.user.name) tags.push(`#${s.user.name}`);
    if (s.category) tags.push(`#${s.category}`);
    if (s.mood) {
      s.mood
        .split(/[,\s]+/)
        .filter(Boolean)
        .forEach((m) => {
          if (!m.startsWith("#")) tags.push(`#${m}`);
          else tags.push(m);
        });
    }

    return {
      slug: s.slug,
      shopName: s.shopName,
      shopLogo: sellerProfileImage(s),
      shopBanner: s.shopBanner,
      shopDescription: s.shopDescription,
      category: s.category,
      mood: s.mood,
      totalFans: s.totalFans,
      _count: {
        shopProducts: s._count.shopProducts,
        fans: s._count.fans,
      },
      displayImages: allImages,
      products,
      tags,
      isNew: s.createdAt > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // 30일 이내 신규
      isLive: s.liveStreams.length > 0,
      studioCode: studioCodes.get(s.id) ?? null,
      liveInfo: s.liveStreams[0]
        ? {
            shareCode: s.liveStreams[0].shareCode,
            title: s.liveStreams[0].title,
            viewerCount: s.liveStreams[0].viewerCount,
          }
        : null,
    };
  });

  return <SellerSearchClient sellers={serialized} />;
}
