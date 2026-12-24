import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";

const BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099");

// 2026-12-08 사이트맵 정리
//  - 없는 페이지(/support)를 빼고, 실제로 열리는 공개 페이지만 넣는다
//  - 상품 상세는 /products/{id} 로만 열린다(slug 주소는 404)
//  - 셀러샵은 /shop/{샵 주소(slug)} — 승인된 셀러만(승인 전 샵은 안내 화면만 보인다)
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const page = (
    path: string,
    changeFrequency: "daily" | "weekly" | "monthly" | "yearly",
    priority: number,
  ): MetadataRoute.Sitemap[number] => ({ url: `${BASE_URL}${path}`, lastModified: now, changeFrequency, priority });

  const staticPages: MetadataRoute.Sitemap = [
    page("", "daily", 1.0),
    page("/products", "daily", 0.9),
    page("/sellers", "daily", 0.8),
    page("/live", "daily", 0.8),
    page("/content", "daily", 0.7),
    page("/about", "monthly", 0.6),
    page("/showroom", "weekly", 0.6),
    page("/partners", "monthly", 0.5),
    page("/become-seller", "monthly", 0.6),
    page("/support/terms", "yearly", 0.2),
    page("/support/privacy", "yearly", 0.2),
  ];

  // 2026-12-08 2차: 파트너·에이전시 채널 방송실(숨은 계정)은 사이트맵에서 뺀다
  const slotIds = await import("@/lib/liveChannel").then((m) => m.channelSlotIds()).catch(() => [] as string[]);
  const [products, sellers] = await Promise.all([
    prisma.product
      .findMany({
        where: { isApproved: true, isActive: true, isLiveOnly: false },
        select: { id: true, updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: 1000,
      })
      .catch(() => []),
    prisma.sellerProfile
      .findMany({
        where: { isApproved: true, user: { isActive: true }, ...(slotIds.length ? { id: { notIn: slotIds } } : {}) },
        select: { slug: true, updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: 500,
      })
      .catch(() => []),
  ]);

  const productPages: MetadataRoute.Sitemap = products.map((p) => ({
    url: `${BASE_URL}/products/${p.id}`,
    lastModified: p.updatedAt,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  const sellerPages: MetadataRoute.Sitemap = sellers
    .filter((s) => !!s.slug)
    .map((s) => ({
      url: `${BASE_URL}/shop/${encodeURIComponent(s.slug)}`,
      lastModified: s.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    }));

  return [...staticPages, ...productPages, ...sellerPages];
}
