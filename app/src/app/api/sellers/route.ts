import { webHref } from "@/lib/webLink";
import { channelSlotIds } from "@/lib/liveChannel";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category");
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1);
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get("limit") || "20") || 20));

  // 인플루언서(셀러 승인 전, 몰 전용)는 셀러 목록에 보이지 않는다 (2026-11-22)
  // 2026-12-08 파트너·에이전시 채널 방송실 제외
  const where: any = { isApproved: true, groupStore: { is: null }, user: { isActive: true }, userId: { notIn: await influencerOnlyUserIds() }, id: { notIn: await channelSlotIds().catch(() => [] as string[]) } };
  if (category) where.category = category;

  const [sellers, total] = await Promise.all([
    prisma.sellerProfile.findMany({
      where,
      include: {
        user: { select: { name: true, avatar: true } },
        _count: { select: { shopProducts: true, fans: true, followers: true } },
      },
      orderBy: { totalFans: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.sellerProfile.count({ where }),
  ]);

  return NextResponse.json({
    sellers: sellers.map((s) => ({
      id: s.id,
      slug: s.slug,
      shopName: s.shopName,
      shopDescription: s.shopDescription,
      shopBanner: s.shopBanner,
      shopLogo: s.shopLogo,
      category: s.category,
      mood: s.mood,
      instagramUrl: webHref(s.instagramUrl),
      youtubeUrl: webHref(s.youtubeUrl),
      totalFans: s.totalFans,
      _count: s._count,
    })),
    total,
    page,
    totalPages: Math.ceil(total / limit),
  });
}
