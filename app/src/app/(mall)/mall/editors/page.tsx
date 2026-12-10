import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Home, Sparkles, TicketPercent } from "lucide-react";
import ProductCard from "@/components/mall/ProductCard";
import { getCategories, getViewer } from "@/lib/mall/server";
import { getEditorCollections } from "@/lib/mall/collections";
import "@/components/mall/mall-collections.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "에디터 추천 · K 브랜드몰" },
  description: "K 브랜드몰 에디터가 고른 컬렉션을 한곳에서 만나보세요.",
  robots: { index: false, follow: false },
};
const pad = (n: number) => String(n).padStart(2, "0");

// 에디터 추천 — 관리자가 만든 기획전(컬렉션) 전체를 한 페이지에서 보여 준다.
export default async function MallEditorsPage() {
  const [{ collections, newest, demo }, { categories }, viewer] = await Promise.all([
    getEditorCollections(),
    getCategories(),
    getViewer(),
  ]);
  const roots = categories.filter((c) => !c.parentId);
  const total = new Set(collections.flatMap((c) => c.products.map((p) => p.id))).size;
  const beauty = roots[0],
    life = roots.find((c) => c.name.includes("푸드")) ?? roots[1];
  return (
    <>
      <div className="mall-list-hero mcl-hero">
        <div className="mall-container">
          <div className="mall-breadcrumb">
            <Link href="/mall" aria-label="몰 홈">
              <Home />
            </Link>
            <ChevronRight />
            <span>에디터 추천</span>
          </div>
          <p className="mall-eyebrow mcl-hero-eyebrow">THE EDITOR&apos;S PICK</p>
          <h1>에디터가 고른 좋은 선택</h1>
          <p>K 브랜드몰 에디터가 직접 써 보고 고른 컬렉션을 테마별로 모았어요.</p>
          {collections.length > 0 && (
            <div className="mcl-hero-stats">
              <span>
                <b>{collections.length}</b>개의 컬렉션
              </span>
              <span>
                <b>{total.toLocaleString("ko-KR")}</b>개의 추천 상품
              </span>
              {viewer.member && (
                <span className="mcl-hero-member">
                  내 회원가 <b>{viewer.discountRate}%</b> 적용 중
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mall-container mcl-page">
        {collections.length > 1 && (
          <nav className="mall-tabs mcl-jump" aria-label="컬렉션 바로가기">
            {collections.map((c, i) => (
              <a key={c.id} href={"#ex-" + c.id}>
                <span className="mcl-jump-no">{pad(i + 1)}</span>
                {c.title}
              </a>
            ))}
          </nav>
        )}

        {collections.length === 0 ? (
          <div className="mall-empty">
            <Sparkles />
            <h2>새로운 에디터 추천을 준비하고 있어요</h2>
            <p>곧 테마별 컬렉션으로 찾아올게요. 그동안 새로 들어온 상품을 둘러보세요.</p>
            <Link href="/mall/products?sort=new" className="mall-btn">
              신상품 둘러보기
            </Link>
          </div>
        ) : (
          collections.map((c, i) => (
            <section key={c.id} id={"ex-" + c.id} className="mcl-collection">
              <div className="mcl-collection-head">
                <div>
                  <p className="mcl-index">COLLECTION {pad(i + 1)}</p>
                  <h2>{c.title}</h2>
                  {c.subtitle && <p className="mcl-sub">{c.subtitle}</p>}
                </div>
                <span className="mcl-count">{c.products.length}개 상품</span>
              </div>
              {c.bannerUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.bannerUrl} alt="" className="mcl-banner" loading="lazy" />
              )}
              {c.products.length > 0 && (
                <div className="mall-product-grid mcl-grid">
                  {c.products.map((p, k) => (
                    <ProductCard p={p} rate={viewer.discountRate} rank={i === 0 && k < 5 ? k + 1 : undefined} key={p.id} />
                  ))}
                </div>
              )}
            </section>
          ))
        )}

        {beauty && life && (
          <section className="mcl-collection">
            <div className="mcl-collection-head">
              <div>
                <p className="mcl-index">EDITOR&apos;S NOTE</p>
                <h2>에디터가 제안하는 오늘의 무드</h2>
                <p className="mcl-sub">기분과 순간에 맞춰 골라 보는 카테고리 셀렉션</p>
              </div>
            </div>
            <div className="mall-editorial-grid">
              <Link href={"/mall/products?cat=" + beauty.id} className="mall-editorial">
                <div className="mall-editorial-copy">
                  <p className="mall-eyebrow">BEAUTY ROUTINE</p>
                  <h3>
                    나를 돌보는
                    <br />
                    작은 습관
                  </h3>
                  <p>매일 함께하고 싶은 뷰티 셀렉션</p>
                  <span className="mall-more">
                    {beauty.name} 만나보기
                    <ChevronRight />
                  </span>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="mall-editorial-art" src="/mall/editorial/skincare-ritual.webp" alt="" width={512} height={512} loading="lazy" />
              </Link>
              <Link href={"/mall/products?cat=" + life.id} className="mall-editorial pink">
                <div className="mall-editorial-copy">
                  <p className="mall-eyebrow">A MOMENT FOR YOU</p>
                  <h3>
                    여유를 채우는
                    <br />
                    취향 한 잔
                  </h3>
                  <p>일상에 기분 좋은 쉼을 더해요</p>
                  <span className="mall-more">
                    {life.name} 둘러보기
                    <ChevronRight />
                  </span>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="mall-editorial-art" src="/mall/editorial/tea-moment.webp" alt="" width={512} height={512} loading="lazy" />
              </Link>
            </div>
          </section>
        )}

        {newest.length > 0 && (
          <section className="mcl-collection">
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">NEW ARRIVALS</p>
                <h2>새로 들어온 상품</h2>
                <p>에디터의 다음 추천이 될지도 몰라요</p>
              </div>
              <Link href="/mall/products?sort=new" className="mall-more">
                신상품 전체보기
                <ChevronRight />
              </Link>
            </div>
            <div className="mall-product-row">
              {newest.slice(0, 5).map((p) => (
                <ProductCard p={p} rate={viewer.discountRate} key={p.id} />
              ))}
            </div>
          </section>
        )}

        {!viewer.member && (
          <section className="mcl-collection">
            <div className="mall-membership-banner">
              <div className="mall-membership-icon">
                <TicketPercent />
              </div>
              <div>
                <p className="mall-eyebrow">MEMBERS ONLY PRICE</p>
                <h2>에디터 추천 상품도 회원가로 만나보세요.</h2>
                <p>셀러에게 받은 초대 코드를 등록하면 모든 상품에 회원 할인이 적용돼요.</p>
              </div>
              <Link href="/mall/join" className="mall-btn white">
                초대 코드 등록하기
              </Link>
            </div>
          </section>
        )}

        {demo && (
          <p className="mall-demo-note">
            미리보기용 예시 컬렉션입니다. 실제 기획전은 관리자 → 폐쇄몰 관리 → 기획전에서 등록하면 이곳에 나타나요.
          </p>
        )}
      </div>
    </>
  );
}
