import "server-only";
// 에디터 추천(기획전 전체) · 브랜드 셀렉션(브랜드 목록·브랜드별 상품) 진열 데이터.
// 몰 테이블이 아직 없으면(미리보기) 예시 데이터로 보여 준다.
import { prisma } from "@/lib/prisma";
import { DEMO_EXHIBITIONS, DEMO_PRODUCTS } from "./demo";
import { mallCatalogDemo, toProductView } from "./server";
import { visibleMallProducts } from "./server";
import { mallBrandCampaign } from "./brand-photos";
import type { MallExhibitionView, MallProductView } from "./types";

const productSelect = {
  id: true,
  name: true,
  brandName: true,
  thumbnail: true,
  images: true,
  description: true,
  options: true,
  listPrice: true,
  shippingFee: true,
  stock: true,
  isSoldOut: true,
  categoryId: true,
  createdAt: true,
} as const;

const parseIds = (s?: string | null): string[] => {
  try {
    const v = s ? JSON.parse(s) : [];
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

/** 진행 중인 기획전 전체(에디터 추천 페이지). 상품은 기획전에 담긴 순서 그대로. */
export async function getEditorCollections(): Promise<{
  demo: boolean;
  collections: MallExhibitionView[];
  newest: MallProductView[];
}> {
  if (await mallCatalogDemo())
    return {
      demo: true,
      collections: DEMO_EXHIBITIONS,
      newest: [...DEMO_PRODUCTS].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10),
    };
  const [rows, newest] = await Promise.all([
    prisma.mallExhibition.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: 30,
    }),
    prisma.mallProduct.findMany({
      where: { isActive: true },
      orderBy: [{ createdAt: "desc" }],
      take: 10,
      select: productSelect,
    }),
  ]);
  const ids = [...new Set(rows.flatMap((e) => parseIds(e.productIds)))];
  const products = ids.length
    ? await prisma.mallProduct.findMany({ where: { id: { in: ids }, isActive: true }, select: productSelect })
    : [];
  const map = new Map((await visibleMallProducts(products.map(toProductView))).map((p) => [p.id, p]));
  return {
    demo: false,
    collections: rows
      .map((e) => ({
        id: e.id,
        title: e.title,
        subtitle: e.subtitle,
        bannerUrl: e.bannerUrl,
        products: parseIds(e.productIds)
          .map((id) => map.get(id))
          .filter(Boolean) as MallProductView[],
      }))
      .filter((c) => c.products.length > 0 || !!c.bannerUrl),
    newest: await visibleMallProducts(newest.map(toProductView)),
  };
}

import type { MallBrandSummaryView } from "./brand-types";
export type MallBrandSummary = MallBrandSummaryView;

export const brandSlug = (name: string) => encodeURIComponent(name.trim());

function summarize(products: MallProductView[]): MallBrandSummary[] {
  const by = new Map<string, MallProductView[]>();
  for (const p of products) {
    const name = p.brandName?.trim();
    if (!name) continue;
    const list = by.get(name) ?? [];
    list.push(p);
    by.set(name, list);
  }
  return [...by.entries()].map(([name, list]) => ({
    name,
    slug: brandSlug(name),
    productCount: list.length,
    minPrice: Math.min(...list.map((p) => p.listPrice)),
    thumbnails: list.map((p) => p.thumbnail).filter((t): t is string => !!t).slice(0, 3),
    campaign: mallBrandCampaign(name),
    categoryIds: [...new Set(list.map((p) => p.categoryId).filter((c): c is string => !!c))],
    latestAt: list.reduce((a, p) => (p.createdAt > a ? p.createdAt : a), list[0].createdAt),
  }));
}

/** 판매 중 상품이 있는 브랜드 전체(상품 많은 순). */
export async function getBrandDirectory(): Promise<{ demo: boolean; brands: MallBrandSummary[] }> {
  if (await mallCatalogDemo())
    return { demo: true, brands: summarize(DEMO_PRODUCTS).sort(byCount) };
  const rows = await prisma.mallProduct.findMany({
    where: { isActive: true, brandName: { not: null } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    select: productSelect,
    take: 3000,
  });
  return { demo: false, brands: summarize(rows.map(toProductView)).sort(byCount) };
}
const byCount = (a: MallBrandSummary, b: MallBrandSummary) =>
  b.productCount - a.productCount || a.name.localeCompare(b.name, "ko");

export const BRAND_SORTS = [
  { key: "", label: "추천순" },
  { key: "new", label: "신상품순" },
  { key: "price_asc", label: "낮은 가격순" },
  { key: "price_desc", label: "높은 가격순" },
] as const;

/** 한 브랜드의 판매 중 상품(정확히 같은 브랜드명). */
export async function getBrandProducts(
  name: string,
  sort = "",
): Promise<{ demo: boolean; products: MallProductView[] }> {
  const brand = name.trim();
  if (!brand) return { demo: false, products: [] };
  let products: MallProductView[];
  let demo = false;
  if (await mallCatalogDemo()) {
    demo = true;
    products = DEMO_PRODUCTS.filter((p) => p.brandName?.trim() === brand);
  } else {
    const rows = await prisma.mallProduct.findMany({
      where: { isActive: true, brandName: brand },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      select: productSelect,
      take: 500,
    });
    products = await visibleMallProducts(rows.map(toProductView));
  }
  if (sort === "new") products = [...products].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else if (sort === "price_asc") products = [...products].sort((a, b) => a.listPrice - b.listPrice);
  else if (sort === "price_desc") products = [...products].sort((a, b) => b.listPrice - a.listPrice);
  // 품절 상품은 뒤로
  products = [...products].sort((a, b) => Number(a.soldOut) - Number(b.soldOut));
  return { demo, products };
}
