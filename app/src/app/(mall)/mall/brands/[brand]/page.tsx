import { firstParams } from "@/lib/firstParams";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Home, LockKeyhole, PackageSearch } from "lucide-react";
import ProductCard from "@/components/mall/ProductCard";
import MallBrandTile from "@/components/mall/MallBrandTile";
import { getCategories, getViewer } from "@/lib/mall/server";
import { BRAND_SORTS, getBrandDirectory, getBrandProducts } from "@/lib/mall/collections";
import { mallBrandCampaign } from "@/lib/mall/brand-photos";
import { memberPrice, won } from "@/lib/mall/format";
import "@/components/mall/mall-collections.css";
export const dynamic = "force-dynamic";

const decode = (raw: string) => {
  try {
    return decodeURIComponent(raw).trim().slice(0, 80);
  } catch {
    return raw.trim().slice(0, 80);
  }
};

export function generateMetadata({ params }: { params: { brand: string } }): Metadata {
  const name = decode(params.brand);
  return {
    title: { absolute: `${name} 브랜드관 · K 브랜드몰` },
    description: `K 브랜드몰에서 만나는 ${name}의 상품`,
    robots: { index: false, follow: false },
  };
}

// 브랜드관 — 한 브랜드의 상품 전체(카테고리·정렬), 다른 브랜드 추천
export default async function MallBrandPage({
  params,
  searchParams,
}: {
  params: { brand: string };
  searchParams: Record<string, string | undefined>;
}) {
  searchParams = firstParams(searchParams);
  const name = decode(params.brand);
  const sort = BRAND_SORTS.some((s) => s.key === searchParams.sort) ? (searchParams.sort ?? "") : "";
  const cat = (searchParams.cat ?? "").slice(0, 40);
  const [{ products: all, demo }, { categories }, viewer, { brands }] = await Promise.all([
    getBrandProducts(name, sort),
    getCategories(),
    getViewer(),
    getBrandDirectory(),
  ]);
  if (all.length === 0) notFound();

  const rootOf = (id: string | null) => {
    const c = categories.find((x) => x.id === id);
    return c?.parentId ? categories.find((x) => x.id === c.parentId) : c;
  };
  const cats = [...new Map(all.map((p) => rootOf(p.categoryId)).filter(Boolean).map((c) => [c!.id, c!])).values()];
  const products = cat ? all.filter((p) => rootOf(p.categoryId)?.id === cat) : all;
  const minPrice = Math.min(...all.map((p) => p.listPrice));
  const campaign = mallBrandCampaign(name);
  const visuals = campaign ? [campaign] : all.map((p) => p.thumbnail).filter((t): t is string => !!t).slice(0, 3);
  const others = brands.filter((b) => b.name !== name).slice(0, 4);
  const href = (p: { sort?: string; cat?: string }) => {
    const s = new URLSearchParams();
    const next = { sort, cat, ...p };
    if (next.sort) s.set("sort", next.sort);
    if (next.cat) s.set("cat", next.cat);
    return "/mall/brands/" + encodeURIComponent(name) + (s.size ? "?" + s.toString() : "");
  };

  return (
    <>
      <div className="mcl-brand-hero">
        <div className="mall-container mcl-brand-hero-inner">
          <div className="mcl-brand-hero-copy">
            <div className="mall-breadcrumb">
              <Link href="/mall" aria-label="몰 홈">
                <Home />
              </Link>
              <ChevronRight />
              <Link href="/mall/brands">브랜드 셀렉션</Link>
              <ChevronRight />
              <span>{name}</span>
            </div>
            <p className="mall-eyebrow mcl-hero-eyebrow">BRAND STORE</p>
            <h1>{name}</h1>
            <p>K 브랜드몰에서 만나는 {name}의 상품 {all.length}개를 모았어요.</p>
            <div className="mcl-hero-stats">
              <span>
                상품 <b>{all.length}</b>개
              </span>
              <span>
                {viewer.member ? (
                  <>
                    회원가 <b>{won(memberPrice(minPrice, viewer.discountRate))}</b>부터
                  </>
                ) : (
                  <>
                    <b>{won(minPrice)}</b>부터
                  </>
                )}
              </span>
              {viewer.member ? (
                <span className="mcl-hero-member">
                  내 회원가 <b>{viewer.discountRate}%</b> 적용 중
                </span>
              ) : (
                <Link href="/mall/join" className="mcl-hero-join">
                  <LockKeyhole /> 초대 코드 등록하고 회원가 보기
                </Link>
              )}
            </div>
          </div>
          <div className={"mcl-brand-hero-visual" + (campaign ? " campaign" : "")}>
            {visuals.map((v, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={v + i} src={v} alt={i === 0 ? name + (campaign ? " 브랜드 연출 이미지" : " 대표 상품") : ""} />
            ))}
          </div>
        </div>
      </div>

      <div className="mall-container mcl-page">
        {cats.length > 1 && (
          <div className="mall-tabs" aria-label="카테고리 선택">
            <Link href={href({ cat: "" })} className={!cat ? "active" : ""}>
              전체
            </Link>
            {cats.map((c) => (
              <Link key={c.id} href={href({ cat: c.id })} className={cat === c.id ? "active" : ""}>
                {c.name}
              </Link>
            ))}
          </div>
        )}
        <div className="mall-list-toolbar mcl-toolbar">
          <span>
            총 <b className="text-[#14223c]">{products.length.toLocaleString("ko-KR")}</b>개의 상품
          </span>
          <nav className="mall-sort" aria-label="상품 정렬">
            {BRAND_SORTS.map((s) => (
              <Link
                key={s.key}
                href={href({ sort: s.key })}
                className={sort === s.key ? "active" : ""}
                aria-current={sort === s.key ? "true" : undefined}
              >
                {s.label}
              </Link>
            ))}
          </nav>
        </div>
        {products.length === 0 ? (
          <div className="mall-empty">
            <PackageSearch />
            <h2>이 카테고리에는 상품이 없어요</h2>
            <p>다른 카테고리를 골라 보세요.</p>
            <Link href={href({ cat: "" })} className="mall-btn">
              {name} 전체 상품 보기
            </Link>
          </div>
        ) : (
          <div className="mall-product-grid mcl-brand-products">
            {products.map((p) => (
              <ProductCard p={p} rate={viewer.discountRate} key={p.id} />
            ))}
          </div>
        )}

        {others.length > 0 && (
          <section className="mcl-collection">
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">MORE BRANDS</p>
                <h2>다른 브랜드도 둘러보세요</h2>
              </div>
              <Link href="/mall/brands" className="mall-more">
                전체 브랜드
                <ChevronRight />
              </Link>
            </div>
            <div className="mcl-brand-grid four">
              {others.map((b) => (
                <MallBrandTile b={b} rate={viewer.discountRate} key={b.name} />
              ))}
            </div>
          </section>
        )}
        {demo && (
          <p className="mall-demo-note">
            실제 브랜드의 상품명·이미지를 활용한 미리보기입니다. 실제 판매·제휴를 의미하지 않습니다.
          </p>
        )}
      </div>
    </>
  );
}
