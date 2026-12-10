import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Home, Store } from "lucide-react";
import MallBrandDirectory from "@/components/mall/MallBrandDirectory";
import { getViewer } from "@/lib/mall/server";
import { getBrandDirectory } from "@/lib/mall/collections";
import "@/components/mall/mall-collections.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "브랜드 셀렉션 · K 브랜드몰" },
  description: "K 브랜드몰에서 만날 수 있는 브랜드를 한눈에 둘러보세요.",
  robots: { index: false, follow: false },
};
const SPOT_COPY = [
  ["DAILY ESSENTIAL", "매일 함께하고 싶은 나만의 루틴"],
  ["YOUR OWN COLOR", "나의 취향으로 채우는 순간"],
  ["LIFE & TASTE", "일상 속 기분 좋은 발견"],
];

// 브랜드 셀렉션 — 주목 브랜드(연출 이미지 우선) + 전체 브랜드 찾기
export default async function MallBrandsPage() {
  const [{ brands, demo }, viewer] = await Promise.all([getBrandDirectory(), getViewer()]);
  const spotlight = [...brands.filter((b) => b.campaign), ...brands.filter((b) => !b.campaign)].slice(0, 3);
  const productTotal = brands.reduce((s, b) => s + b.productCount, 0);
  return (
    <>
      <div className="mall-list-hero mcl-hero">
        <div className="mall-container">
          <div className="mall-breadcrumb">
            <Link href="/mall" aria-label="몰 홈">
              <Home />
            </Link>
            <ChevronRight />
            <span>브랜드 셀렉션</span>
          </div>
          <p className="mall-eyebrow mcl-hero-eyebrow">BRAND SELECTION</p>
          <h1>좋은 브랜드, 가까이</h1>
          <p>K 브랜드몰이 엄선한 브랜드를 한곳에서 둘러보고, 마음에 드는 브랜드관으로 들어가 보세요.</p>
          {brands.length > 0 && (
            <div className="mcl-hero-stats">
              <span>
                <b>{brands.length}</b>개 브랜드
              </span>
              <span>
                <b>{productTotal.toLocaleString("ko-KR")}</b>개 상품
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
        {brands.length === 0 ? (
          <div className="mall-empty">
            <Store />
            <h2>브랜드를 준비하고 있어요</h2>
            <p>곧 좋은 브랜드로 찾아올게요.</p>
            <Link href="/mall/products" className="mall-btn">
              전체 상품 둘러보기
            </Link>
          </div>
        ) : (
          <>
            <section className="mcl-collection">
              <div className="mall-section-head">
                <div>
                  <p className="mall-eyebrow">BRAND SPOTLIGHT</p>
                  <h2>지금 주목할 브랜드</h2>
                  <p>K 브랜드몰 에디터가 먼저 소개하고 싶은 브랜드</p>
                </div>
              </div>
              <div className="mall-brand-grid">
                {spotlight.map((b, i) => (
                  <Link href={"/mall/brands/" + b.slug} className="mall-brand-card" key={b.name}>
                    <div className={"mall-brand-picture" + (b.campaign ? " mall-brand-campaign" : "")}>
                      {(b.campaign || b.thumbnails[0]) && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={b.campaign ?? b.thumbnails[0]}
                          alt={b.name + (b.campaign ? " 브랜드 연출 이미지" : " 대표 상품")}
                          loading="lazy"
                        />
                      )}
                    </div>
                    <div className="mall-brand-copy">
                      <p className="mall-eyebrow">{SPOT_COPY[i][0]}</p>
                      <h3>{b.name}</h3>
                      <p>{SPOT_COPY[i][1]}</p>
                      <span className="mall-more">
                        브랜드관 가기 · 상품 {b.productCount}개
                        <ChevronRight />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
            <section className="mcl-collection" id="all-brands">
              <div className="mall-section-head">
                <div>
                  <p className="mall-eyebrow">ALL BRANDS</p>
                  <h2>전체 브랜드</h2>
                  <p>이름이나 첫 글자로 원하는 브랜드를 빠르게 찾아보세요</p>
                </div>
              </div>
              <MallBrandDirectory brands={brands} rate={viewer.discountRate} />
            </section>
          </>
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
