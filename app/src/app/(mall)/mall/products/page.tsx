import { firstParams } from "@/lib/firstParams";
import Link from "next/link";
import { ChevronRight, Home, LockKeyhole, SearchX } from "lucide-react";
import ProductCard from "@/components/mall/ProductCard";
import MallSearchBox from "@/components/mall/MallSearchBox";
import {
  getCategories,
  getViewer,
  listProducts,
  MALL_PAGE_SIZE,
} from "@/lib/mall/server";
export const dynamic = "force-dynamic";
const SORTS = [
  { key: "", label: "추천순" },
  { key: "new", label: "신상품순" },
  { key: "price_asc", label: "낮은 가격순" },
  { key: "price_desc", label: "높은 가격순" },
];
export default async function MallProducts({
  searchParams,
}: {
  searchParams: Record<string, string | undefined>;
}) {
  searchParams = firstParams(searchParams);
  const cat = searchParams.cat || "",
    q = (searchParams.q || "").slice(0, 50),
    sort = searchParams.sort || "";
  const page = Math.max(1, Math.floor(Number(searchParams.page) || 1));
  const [{ categories }, viewer, list] = await Promise.all([
    getCategories(),
    getViewer(),
    listProducts({
      categoryId: cat || undefined,
      search: q || undefined,
      sort,
      page,
    }),
  ]);
  const current = categories.find((c) => c.id === cat),
    root = current?.parentId
      ? categories.find((c) => c.id === current.parentId)
      : current;
  const roots = categories.filter((c) => !c.parentId),
    subs = root ? categories.filter((c) => c.parentId === root.id) : [];
  const pages = Math.max(1, Math.ceil(list.total / MALL_PAGE_SIZE));
  const qs = (p: Record<string, string | number | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ cat, q, sort, ...p }))
      if (v !== undefined && v !== "" && !(k === "page" && String(v) === "1"))
        s.set(k, String(v));
    return "/mall/products" + (s.size ? "?" + s.toString() : "");
  };
  const title = q ? "‘" + q + "’ 검색 결과" : (current?.name ?? "전체 상품");
  return (
    <>
      <div className="mall-list-hero">
        <div className="mall-container">
          <div className="mall-breadcrumb">
            <Link href="/mall" aria-label="몰 홈">
              <Home />
            </Link>
            <ChevronRight />
            <span>{root?.name ?? "전체 상품"}</span>
            {current?.parentId && (
              <>
                <ChevronRight />
                <span>{current.name}</span>
              </>
            )}
          </div>
          <h1>{title}</h1>
          <p>
            {q
              ? "마음에 드는 브랜드와 상품을 찾아보세요."
              : "나의 취향과 일상을 채우는 좋은 선택을 만나보세요."}
          </p>
        </div>
      </div>
      <div className="mall-container mall-list-layout">
        <aside className="mall-list-sidebar">
          <h2>카테고리</h2>
          <Link
            href={qs({ cat: "", page: 1 })}
            className={!cat ? "active" : ""}
          >
            전체 상품
            <ChevronRight />
          </Link>
          {roots.map((c) => (
            <Link
              key={c.id}
              href={qs({ cat: c.id, page: 1 })}
              className={root?.id === c.id ? "active" : ""}
            >
              {c.name}
              <ChevronRight />
            </Link>
          ))}
          <div className="mall-list-benefit">
            <LockKeyhole />
            <b>크루 전용 쇼핑 혜택</b>
            <p>초대 코드를 등록하고 나만의 회원가를 확인하세요.</p>
            <Link href="/mall/join" className="mall-more">
              혜택 알아보기
              <ChevronRight />
            </Link>
          </div>
        </aside>
        <div className="mall-list-main">
          <div className="mall-mobile-only">
            <MallSearchBox
              initial={q}
              autoFocus={searchParams.focus === "search"}
            />
          </div>
          <div className="mall-tabs" aria-label="카테고리 선택">
            {subs.length > 0 ? (
              <>
                <Link
                  href={qs({ cat: root!.id, page: 1 })}
                  className={cat === root!.id ? "active" : ""}
                >
                  전체
                </Link>
                {subs.map((c) => (
                  <Link
                    key={c.id}
                    href={qs({ cat: c.id, page: 1 })}
                    className={cat === c.id ? "active" : ""}
                  >
                    {c.name}
                  </Link>
                ))}
              </>
            ) : (
              <>
                <Link
                  href={qs({ cat: "", page: 1 })}
                  className={!cat ? "active" : ""}
                >
                  전체
                </Link>
                {roots.map((c) => (
                  <Link
                    key={c.id}
                    href={qs({ cat: c.id, page: 1 })}
                    className={cat === c.id ? "active" : ""}
                  >
                    {c.name}
                  </Link>
                ))}
              </>
            )}
          </div>
          <div className="mall-list-toolbar">
            <span>
              총{" "}
              <b className="text-[#14223c]">
                {list.total.toLocaleString("ko-KR")}
              </b>
              개의 상품
            </span>
            <nav className="mall-sort" aria-label="상품 정렬">
              {SORTS.map((s) => (
                <Link
                  key={s.key}
                  href={qs({ sort: s.key, page: 1 })}
                  className={sort === s.key ? "active" : ""}
                  aria-current={sort === s.key ? "true" : undefined}
                >
                  {s.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="mall-product-grid">
            {list.items.map((p) => (
              <ProductCard p={p} rate={viewer.discountRate} key={p.id} />
            ))}
          </div>
          {list.items.length === 0 && (
            <div className="mall-empty">
              <SearchX />
              <h2>찾으시는 상품이 없어요</h2>
              <p>다른 검색어나 카테고리로 다시 찾아보세요.</p>
              <Link href="/mall/products" className="mall-btn">
                전체 상품 둘러보기
              </Link>
            </div>
          )}
          {pages > 1 && (
            <nav className="mall-pagination" aria-label="상품 페이지">
              {Array.from({ length: pages }, (_, i) => i + 1)
                .filter(
                  (p) => Math.abs(p - page) <= 3 || p === 1 || p === pages,
                )
                .map((p) => (
                  <Link
                    key={p}
                    href={qs({ page: p })}
                    className={p === page ? "active" : ""}
                    aria-current={p === page ? "page" : undefined}
                  >
                    {p}
                  </Link>
                ))}
            </nav>
          )}
          {list.demo && (
            <p className="mall-demo-note">
              공식 브랜드 자료를 활용한 예시 상품입니다. 가격·옵션은
              미리보기용이며 실제 판매·제휴를 의미하지 않습니다.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
