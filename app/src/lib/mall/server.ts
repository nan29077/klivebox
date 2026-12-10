// 폐쇄몰 서버 공용 도우미 — DB 준비 여부, 로그인 사용자, 회원·비율, 진열 데이터(미리보기용 예시 포함)
import { channelPrices, channelUnitPrice } from "@/lib/klivebox/prices";
import { withMarket } from "./marketPrice";
import { withLinkedStock } from "./linkedStock";
import "server-only";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMissingDbColumnError } from "@/lib/prismaErrors";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { loadMallRates, loadSellerOverride, MallError } from "./core";
import { effectiveDiscountRate, type MallEntry } from "./pricing";
import { MALL_RATE_DEFAULTS, resolveSellerRates, type MallRates } from "./rates";
import {
  DEMO_BANNERS,
  DEMO_CATEGORIES,
  DEMO_EXHIBITIONS,
  DEMO_PRODUCTS,
} from "./demo";
import type {
  MallBannerView,
  MallCategoryView,
  MallExhibitionView,
  MallMemberView,
  MallProductView,
} from "./types";

const n = (v: unknown) => Number(v ?? 0);
const parseArr = (s?: string | null): string[] => {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

/** 폐쇄몰 테이블이 DB에 있는지. 없으면(운영 DB 미반영·읽기 전용 미리보기) 예시 데이터로 화면만 보여준다. */
export async function mallReady(): Promise<boolean> {
  try {
    await prisma.mallProduct.findFirst({ select: { id: true } });
    return true;
  } catch (e) {
    if (!isMissingDbColumnError(e)) console.error("[mall] DB 확인 실패", e);
    return false;
  }
}

export const mallPreview = () => isReadonlyPreview();

/**
 * K 브랜드몰 화면(홈·상품·카테고리·기획전·브랜드)에 예시 상품을 보여줄지.
 * K 라이브 박스(K 브랜드몰) 전용: 폐쇄몰 테이블이 없거나, 있어도 진열 중인 상품이 하나도 없으면
 * 예시 상품·배너로 화면 구성을 그대로 보여준다. 실제 상품을 1개라도 등록하면 바로 실제 데이터로 바뀐다.
 * (K 라이브 박스 K 브랜드몰에는 이 동작이 없다 — 예시 데이터 없음)
 */
export async function mallCatalogDemo(): Promise<boolean> {
  return false;
}

/**
 * 미리보기 예시 데이터를 쓸지: 개발 모드 + 로컬 미리보기 + 폐쇄몰 테이블 없음일 때만.
 * 운영(production)에서는 절대 켜지지 않는다.
 */
export async function mallDemo(): Promise<boolean> {
  if (process.env.NODE_ENV === "production" || process.env.KLIVEBOX_LOCAL_PREVIEW !== "1") return false;
  return !(await mallReady());
}

/** 공통 비율 + 화면 안내용 "셀러 회원 최대 할인율"(셀러별 지정값 중 가장 큰 값 포함) */
export type MallRatesView = MallRates & { sellerDiscountMax: number };

export async function getMallRates(): Promise<MallRatesView> {
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.KLIVEBOX_LOCAL_PREVIEW === "1" &&
    !(await mallReady())
  )
    return { ...MALL_RATE_DEFAULTS, sellerDiscountMax: MALL_RATE_DEFAULTS.captainDiscountRate };
  const rates = await loadMallRates(prisma);
  let maxOverride = 0;
  try {
    const agg = await prisma.mallSellerRate.aggregate({ _max: { discountRate: true } });
    maxOverride = n(agg._max.discountRate);
  } catch {}
  return { ...rates, sellerDiscountMax: Math.max(rates.captainDiscountRate, maxOverride) };
}

export type MallSessionUser = {
  id: string;
  name: string;
  email: string;
  role: string;
};

export async function getSessionUser(): Promise<MallSessionUser | null> {
  const session = await auth();
  const u = session?.user as
    | { id?: string; name?: string; email?: string; role?: string }
    | undefined;
  if (!u?.id) return null;
  return {
    id: u.id,
    name: u.name ?? "",
    email: u.email ?? "",
    role: u.role ?? "BUYER",
  };
}

export async function getMember(
  userId: string,
): Promise<MallMemberView | null> {
  try {
    const m = await prisma.mallMember.findUnique({ where: { userId } });
    if (!m) return null;
    const rates = await getMallRates();
    let captainShopName: string | null = null;
    if (m.captainSellerId) {
      const s = await prisma.sellerProfile.findUnique({
        where: { id: m.captainSellerId },
        select: { shopName: true },
      });
      captainShopName = s?.shopName ?? null;
    }
    return {
      userId: m.userId,
      entryType: m.entryType as MallEntry,
      captainShopName,
      inviteCode: m.inviteCode,
      pointBalance: n(m.pointBalance),
      // 주문할 때와 같은 방식: 셀러 회원·셀러 본인은 셀러별 지정값 우선, 없으면 공통값
      discountRate: effectiveDiscountRate(
        { entryType: m.entryType as MallEntry, benefitRevokedAt: m.benefitRevokedAt },
        rates,
        m.entryType === "SELLER" || m.entryType === "SELF"
          ? await loadSellerOverride(prisma, m.captainSellerId)
          : null,
      ),
      joinedAt: m.joinedAt.toISOString(),
    };
  } catch {
    return null;
  }
}

/** 화면 공용: 로그인 사용자 + 회원 정보 + 적용 할인율 */
export async function getViewer() {
  const user = await getSessionUser();
  let member = user ? await getMember(user.id) : null;
  // 셀러 계정은 가입 없이 셀러 본인 구매가로 본다(첫 주문 때 회원 정보가 자동으로 만들어짐)
  if (user && !member && user.role === "SELLER") member = await sellerSelfView(user.id);
  return { user, member, discountRate: member?.discountRate ?? 0 };
}

async function sellerSelfView(userId: string): Promise<MallMemberView | null> {
  try {
    const sp = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true, shopName: true } });
    if (!sp) return null;
    const rates = await getMallRates();
    const eff = resolveSellerRates(rates, await loadSellerOverride(prisma, sp.id));
    return {
      userId,
      entryType: "SELF",
      captainShopName: sp.shopName,
      inviteCode: "",
      pointBalance: 0,
      discountRate: eff.selfDiscountRate,
      joinedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function mallErrorResponse(e: unknown) {
  if (e instanceof MallError)
    return NextResponse.json({ error: e.message }, { status: e.status });
  // 테이블 미생성 또는 dev 서버가 이전 Prisma Client 를 들고 있는 경우(모델 없음 → TypeError)
  if (isMissingDbColumnError(e) || !(await mallReady()))
    return NextResponse.json(
      {
        error:
          "폐쇄몰 DB가 아직 준비되지 않았습니다. (개발 DB 테이블 생성 후 dev 서버 재시작 필요)",
      },
      { status: 503 },
    );
  const msg = (e as Error)?.message ?? "";
  if (msg.includes("개발 미리보기"))
    return NextResponse.json(
      {
        error:
          "지금은 읽기 전용 미리보기라 저장할 수 없습니다. 개발 DB 연결 후 사용할 수 있어요.",
      },
      { status: 503 },
    );
  console.error("[mall]", e);
  return NextResponse.json(
    { error: "처리 중 오류가 발생했습니다." },
    { status: 500 },
  );
}

export async function requireSuperAdmin() {
  const u = await getSessionUser();
  if (!u || u.role !== "SUPER_ADMIN")
    throw new MallError("권한이 없습니다.", 403);
  return u;
}

export async function requireSeller(includeGroup = false) {
  const u = await getSessionUser();
  // 쿠폰·추천 링크로 구매자를 모으는 계정은 셀러·인플루언서뿐이다(2026-11-23) — 파트너·바이어는 쓰지 않는다
  if (!u || (u.role !== "SELLER" && !(includeGroup && u.role === "GROUP_SELLER")))
    throw new MallError("셀러만 사용할 수 있습니다.", 403);
  const sp = await prisma.sellerProfile.findUnique({
    where: { userId: u.id },
    select: { id: true, shopName: true, isApproved: true },
  });
  if (u.role === "GROUP_SELLER" && !sp?.isApproved) throw new MallError("판매 승인이 필요합니다.", 403);
  if (!sp) throw new MallError("셀러 정보를 찾을 수 없습니다.", 404);
  return { user: u, seller: sp };
}

// ── 진열 데이터 ────────────────────────────────
type ProductRow = {
  id: string;
  name: string;
  brandName: string | null;
  thumbnail: string | null;
  images: string | null;
  description: string | null;
  options: string | null;
  listPrice: unknown;
  shippingFee: unknown;
  stock: number | null;
  isSoldOut: boolean;
  categoryId: string | null;
  createdAt: Date;
};

export function toProductView(p: ProductRow): MallProductView {
  let options: MallProductView["options"] = [];
  try {
    const v = p.options ? JSON.parse(p.options) : [];
    if (Array.isArray(v)) options = v;
  } catch {}
  return {
    id: p.id,
    name: p.name,
    brandName: p.brandName,
    thumbnail: p.thumbnail,
    images: parseArr(p.images),
    description: p.description,
    options,
    listPrice: n(p.listPrice),
    shippingFee: n(p.shippingFee),
    soldOut: p.isSoldOut || (p.stock != null && p.stock <= 0),
    categoryId: p.categoryId,
    createdAt: p.createdAt.toISOString(),
  };
}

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

export async function getCategories(): Promise<{
  demo: boolean;
  categories: MallCategoryView[];
}> {
  if (await mallCatalogDemo()) return { demo: true, categories: DEMO_CATEGORIES };
  const rows = await prisma.mallCategory.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return {
    demo: false,
    categories: rows.map((c) => ({
      id: c.id,
      parentId: c.parentId,
      name: c.name,
      imageUrl: c.imageUrl,
    })),
  };
}

export async function getHomeData() {
  if (await mallCatalogDemo())
    return {
      demo: true,
      banners: DEMO_BANNERS,
      exhibitions: DEMO_EXHIBITIONS,
      newest: DEMO_PRODUCTS,
    };
  const now = new Date();
  const [banners, exRows, newest] = await Promise.all([
    prisma.mallBanner.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ startAt: null }, { startAt: { lte: now } }] },
          { OR: [{ endAt: null }, { endAt: { gte: now } }] },
        ],
      },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.mallExhibition.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      take: 6,
    }),
    prisma.mallProduct.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: 10,
      select: productSelect,
    }),
  ]);
  const ids = [...new Set(exRows.flatMap((e) => parseArr(e.productIds)))];
  const exProducts = ids.length
    ? await prisma.mallProduct.findMany({
        where: { id: { in: ids }, isActive: true },
        select: productSelect,
      })
    : [];
  const pmap = new Map((await visibleMallProducts(exProducts.map(toProductView))).map((p) => [p.id, p]));
  const exhibitions: MallExhibitionView[] = exRows.map((e) => ({
    id: e.id,
    title: e.title,
    subtitle: e.subtitle,
    bannerUrl: e.bannerUrl,
    products: parseArr(e.productIds)
      .map((id) => pmap.get(id))
      .filter(Boolean) as MallProductView[],
  }));
  return {
    demo: false,
    banners: banners.map(
      (b): MallBannerView => ({
        id: b.id,
        position: b.position,
        title: b.title,
        subtitle: b.subtitle,
        imageUrl: b.imageUrl,
        mobileImageUrl: b.mobileImageUrl,
        linkUrl: b.linkUrl,
      }),
    ),
    exhibitions,
    newest: await visibleMallProducts(newest.map(toProductView)),
  };
}

export const MALL_PAGE_SIZE = 24;

export async function listProducts(q: {
  categoryId?: string;
  search?: string;
  sort?: string;
  page?: number;
}) {
  const page = Math.max(1, q.page ?? 1);
  if (await mallCatalogDemo()) {
    let items = DEMO_PRODUCTS.filter(
      (p) =>
        (!q.categoryId ||
          p.categoryId === q.categoryId ||
          DEMO_CATEGORIES.find((c) => c.id === p.categoryId)?.parentId ===
            q.categoryId) &&
        (!q.search ||
          (p.name + " " + (p.brandName ?? ""))
            .toLocaleLowerCase()
            .includes(q.search.toLocaleLowerCase())),
    );
    if (q.sort === "new")
      items = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (q.sort === "price_asc")
      items = [...items].sort((a, b) => a.listPrice - b.listPrice);
    if (q.sort === "price_desc")
      items = [...items].sort((a, b) => b.listPrice - a.listPrice);
    return {
      demo: true,
      total: items.length,
      page,
      items: items.slice((page - 1) * MALL_PAGE_SIZE, page * MALL_PAGE_SIZE),
    };
  }
  let categoryIds: string[] | undefined;
  if (q.categoryId) {
    const kids = await prisma.mallCategory.findMany({
      where: { parentId: q.categoryId },
      select: { id: true },
    });
    categoryIds = [q.categoryId, ...kids.map((k) => k.id)];
  }
  const where = {
    isActive: true,
    ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
    ...(q.search
      ? {
          OR: [
            { name: { contains: q.search } },
            { brandName: { contains: q.search } },
          ],
        }
      : {}),
  };
  const orderBy =
    q.sort === "price_asc"
      ? [{ listPrice: "asc" as const }]
      : q.sort === "price_desc"
        ? [{ listPrice: "desc" as const }]
        : q.sort === "new"
          ? [{ createdAt: "desc" as const }]
          : [{ sortOrder: "asc" as const }, { createdAt: "desc" as const }];
  const [total, rows] = await Promise.all([
    prisma.mallProduct.count({ where }),
    prisma.mallProduct.findMany({
      where,
      orderBy,
      skip: (page - 1) * MALL_PAGE_SIZE,
      take: MALL_PAGE_SIZE,
      select: productSelect,
    }),
  ]);
  return { demo: false, total, page, items: await visibleMallProducts(rows.map(toProductView)) };
}

export async function getProduct(
  id: string,
): Promise<{ demo: boolean; product: MallProductView | null }> {
  if (await mallCatalogDemo())
    return {
      demo: true,
      product: DEMO_PRODUCTS.find((p) => p.id === id) ?? null,
    };
  const p = await prisma.mallProduct.findFirst({
    where: { id, isActive: true },
    select: productSelect,
  });
  return { demo: false, product: p ? (await visibleMallProducts([toProductView(p)]))[0] : null };
}

/** 장바구니에 담긴 상품의 최신 정보(가격·품절). 미리보기에서는 예시 상품. */
export async function getProductsByIds(
  ids: string[],
): Promise<MallProductView[]> {
  const uniq = [...new Set(ids)].slice(0, 100);
  if (!uniq.length) return [];
  if (await mallCatalogDemo())
    return DEMO_PRODUCTS.filter((p) => uniq.includes(p.id));
  const rows = await prisma.mallProduct.findMany({
    where: { id: { in: uniq }, isActive: true },
    select: productSelect,
  });
  return visibleMallProducts(rows.map(toProductView));
}

/** 상품 카드·상세·장바구니·견적에 같은 기준 가격을 돌려준다. */
export async function visibleMallProducts(items: MallProductView[]): Promise<MallProductView[]> {
  if (!items.length) return [];
  const refs = await prisma.mallProduct.findMany({ where: { id: { in: items.map(p => p.id) } }, select: { id: true, linkedProductId: true } });
  const [facts, rates, viewer, enriched] = await Promise.all([channelPrices(prisma, refs), getMallRates(), getViewer(), withMarket(items)]);
  return enriched.map(item => {
    const tiers = facts.get(item.id);
    const available = channelUnitPrice(tiers, viewer.discountRate || rates.captainDiscountRate, viewer.discountRate > 0);
    return { ...item, listPrice: tiers?.regular ?? item.listPrice, soldOut: item.soldOut || available === null };
  });
}
