import Link from "next/link";
import ShowroomLinks, { ShowroomIntro } from "@/components/klivebox/ShowroomLinks";
import { publicProductScope, sellerProductScope } from "@/lib/partnerProducts";
import ProductImage from "@/components/shared/ProductImage";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getHqSettings, isLocalPreview } from "@/lib/hq/settings";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { catalogPrice, PRICE_SELECT, viewerOf, type CatalogPrice } from "@/lib/hq/pricing";
import { formatPrice } from "@/lib/utils";
import MarketPriceLine from "@/components/mall/MarketPriceLine";
import { productMarketMap } from "@/lib/mall/marketPrice";

export const dynamic = "force-dynamic";
export const metadata = { title: "브랜드 상품" };
const PAGE = 30; // 한 줄 5개(PC)·2개(모바일) 모두 딱 떨어지는 수

const productSelect = {
  id: true,
  name: true,
  thumbnail: true,
  category: { select: { name: true } },
  brand: { select: { brandName: true } },
  ...PRICE_SELECT,
  coupangLowestPrice: true,
  naverLowestPrice: true,
} as const;

function Price({ price }: { price: CatalogPrice }) {
  if (price.kind === "public")
    return (
      <p className="hq-price">
        {price.listPrice !== null ? <strong>{formatPrice(price.listPrice)}</strong> : <span aria-hidden="true">&nbsp;</span>}
      </p>
    );
  return (
    <dl className="hq-price hq-price-seller">
      {price.listPrice !== null && (
        <div>
          <dt>정상 판매가</dt>
          <dd className="hq-price-list">{formatPrice(price.listPrice)}</dd>
        </div>
      )}
      <div>
        <dt>판매가</dt>
        <dd>
          <strong>{formatPrice(price.salePrice)}</strong>
        </dd>
      </div>
      <div>
        <dt>{price.supply.type === "supply" ? "공급가" : "수수료"}</dt>
        <dd className="hq-price-supply">
          {price.supply.type === "supply"
            ? formatPrice(price.supply.amount)
            : price.supply.rate !== null
              ? `${price.supply.rate}%`
              : formatPrice(price.supply.amount ?? 0)}
        </dd>
      </div>
    </dl>
  );
}

export default async function Products({
  searchParams,
}: {
  searchParams: { category?: string; q?: string; page?: string; view?: string };
}) {
  const category = typeof searchParams.category === "string" ? searchParams.category : "";
  const query = typeof searchParams.q === "string" ? searchParams.q.trim().slice(0, 80) : "";
  const page = Math.max(1, Math.min(10000, Math.floor(Number(searchParams.page) || 1)));
  const view: "card" | "list" = searchParams.view === "list" ? "list" : "card";
  const [session, { config }] = await Promise.all([auth(), getHqSettings()]);
  const catalog = config.catalog;
  const viewer = viewerOf(session?.user?.role);
  // 브랜드·관리자가 등록한 상품만 (셀러가 직접 만든 개인결제창·자체 상품은 제외)
  // 2026-11-26 K 라이브 박스: 파트너 상품은 공개 목록에 나오지 않는다(소속 셀러 전용)
  // 2026-12-04 로그인한 파트너 소속 셀러에게는 자기 파트너 상품도 함께 보여 준다(다른 파트너 상품·비로그인에는 그대로 안 보임)
  let myPartnerId: string | null = null;
  if (session?.user?.role === "SELLER" && session.user.id) {
    myPartnerId = await prisma.sellerProfile
      .findUnique({ where: { userId: session.user.id }, select: { middleAdminId: true } })
      .then((r) => r?.middleAdminId ?? null)
      .catch(() => null);
  }
  const scope = <T extends Record<string, any>>(w: T): T => (myPartnerId ? sellerProductScope(w, myPartnerId) : publicProductScope(w));
  const where = scope({
    isActive: true,
    isApproved: true,
    sellerId: null,
    ...(category ? { categoryId: category } : {}),
    ...(query ? { name: { contains: query } } : {}),
  } as Record<string, any>);
  const featuredIds = catalog.featuredIds;
  const filtered = Boolean(category || query);
  // 운영 DB 와 완전히 끊긴 로컬 미리보기에서만 빈 목록을 쓴다(읽기 전용 미리보기는 실제 상품을 읽는다).
  const offline = isLocalPreview() && !isReadonlyPreview();
  const result = offline
    ? { products: [], featured: [], categories: [], more: false, failed: false }
    : await (async () => {
        try {
          const categoriesPromise = prisma.category.findMany({
            where: { isActive: true },
            select: { id: true, name: true },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          });
          if (catalog.mode === "featured") {
            // 선택한 상품만: 관리자가 정한 순서대로, 검색·카테고리도 적용
            const rows = featuredIds.length
              ? await prisma.product.findMany({ where: { ...where, id: { in: featuredIds } }, select: productSelect })
              : [];
            const order = new Map(featuredIds.map((id, i) => [id, i]));
            rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
            return {
              products: rows.slice((page - 1) * PAGE, page * PAGE),
              featured: [],
              categories: await categoriesPromise,
              more: rows.length > page * PAGE,
              failed: false,
            };
          }
          const [products, featuredRows, categories] = await Promise.all([
            prisma.product.findMany({
              where,
              select: productSelect,
              orderBy: [{ createdAt: "desc" }, { id: "asc" }],
              skip: (page - 1) * PAGE,
              take: PAGE + 1,
            }),
            // 전체 노출 모드에서는 첫 페이지 맨 위에 '추천 상품'을 먼저 보여 준다.
            page === 1 && !filtered && featuredIds.length
              ? prisma.product.findMany({
                  where: scope({ isActive: true, isApproved: true, sellerId: null, id: { in: featuredIds.slice(0, 12) } } as Record<string, any>),
                  select: productSelect,
                })
              : Promise.resolve([]),
            categoriesPromise,
          ]);
          const order = new Map(featuredIds.map((id, i) => [id, i]));
          featuredRows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
          return {
            products: products.slice(0, PAGE),
            featured: featuredRows,
            categories,
            more: products.length > PAGE,
            failed: false,
          };
        } catch {
          return { products: [], featured: [], categories: [], more: false, failed: true };
        }
      })();
  // 쿠팡·네이버 최저가 (2026-11-24) — 상품가 기준. 값이 없으면 표시하지 않는다(로컬 미리보기는 '예시')
  const markets = await productMarketMap(
    [...result.products, ...result.featured].map((p) => ({ id: p.id, price: Number(p.basePrice), coupangLowestPrice: p.coupangLowestPrice, naverLowestPrice: p.naverLowestPrice })),
  ).catch(() => new Map());
  const href = (selected: string, n = 1, v: "card" | "list" = view) =>
    `/products?${new URLSearchParams({ ...(selected ? { category: selected } : {}), ...(query ? { q: query } : {}), page: String(n), ...(v === "list" ? { view: "list" } : {}) })}`;
  const tile = (product: (typeof result.products)[number]) => (
    <Link className="sub-tile" href={`/products/${product.id}`} key={product.id}>
      <ProductImage key={product.thumbnail || product.id} src={product.thumbnail} alt={product.name} className="hq-catalog-image" />
      <div className="sub-tile-copy">
        <p>{product.brand?.brandName}</p>
        <h2>{product.name}</h2>
        <Price price={catalogPrice(product, viewer, catalog.priceMode)} />
        <MarketPriceLine market={markets.get(product.id)} />
      </div>
    </Link>
  );
  return (
    <main className="sub-main" data-page="products">
      <ShowroomIntro image="brand-house" title={catalog.title} detail={catalog.lead || "상품명과 카테고리로 본사 쇼룸에서 상품을 찾아보세요."}/>
      {viewer !== "seller" && catalog.guestNotice && (
        <p className="hq-price-notice">
          {catalog.guestNotice}{" "}
          {!session?.user && (
            <Link href="/partners/seller" className="hq-price-notice-link">
              셀러로 가입
            </Link>
          )}
        </p>
      )}
      <form action="/products" className="hq-search" role="search">
        <label htmlFor="hq-product-query">상품 검색</label>
        <input id="hq-product-query" name="q" placeholder="상품명으로 검색" defaultValue={query} maxLength={80} />
        {category && <input type="hidden" name="category" value={category} />}
        {view === "list" && <input type="hidden" name="view" value="list" />}
        <button className="button primary">검색</button>
      </form>
      <nav className="filterbar" aria-label="상품 카테고리">
        <Link aria-current={!category ? "page" : undefined} href={href("")}>
          전체
        </Link>
        {result.categories.map((item) => (
          <Link key={item.id} aria-current={item.id === category ? "page" : undefined} href={href(item.id)}>
            {item.name}
          </Link>
        ))}
      </nav>
      <div className="hq-view-toggle" role="group" aria-label="보기 방식">
        <Link href={href(category, page, "card")} aria-current={view === "card" ? "true" : undefined} scroll={false}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.2" /><rect x="9" y="1.5" width="5.5" height="5.5" rx="1.2" /><rect x="1.5" y="9" width="5.5" height="5.5" rx="1.2" /><rect x="9" y="9" width="5.5" height="5.5" rx="1.2" /></svg>
          카드로 보기
        </Link>
        <Link href={href(category, page, "list")} aria-current={view === "list" ? "true" : undefined} scroll={false}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="2.4" rx="1" /><rect x="1.5" y="6.8" width="13" height="2.4" rx="1" /><rect x="1.5" y="11.6" width="13" height="2.4" rx="1" /></svg>
          리스트로 보기
        </Link>
      </div>
      {result.featured.length > 0 && (
        <section aria-labelledby="hq-featured-heading" className="hq-featured">
          <h2 id="hq-featured-heading">추천 상품</h2>
          <div className="sub-grid hq-catalog-grid" data-view={view}>{result.featured.map(tile)}</div>
        </section>
      )}
      {result.featured.length > 0 && <h2 className="hq-section-heading">전체 상품</h2>}
      <div className="sub-grid hq-catalog-grid" data-view={view}>{result.products.map(tile)}</div>
      {!result.products.length && (
        <p className="hq-empty" role="status">
          {result.failed ? "상품을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요." : "조건에 맞는 상품이 없습니다."}
        </p>
      )}
      <nav className="actions" aria-label="상품 페이지">
        {page > 1 && (
          <Link className="button primary" href={href(category, page - 1)}>
            이전
          </Link>
        )}
        {result.more && (
          <Link className="button primary" href={href(category, page + 1)}>
            다음
          </Link>
        )}
      </nav>
      <ShowroomLinks/>
    </main>
  );
}
