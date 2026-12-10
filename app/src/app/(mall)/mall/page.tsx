import Link from "next/link";
import type { CSSProperties } from "react";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import MallWelcome from "@/components/klivebox/MallWelcome";
import { getSettingsMap } from "@/lib/settings";
import { mallAppearanceKey, mallTones, readMallAppearance } from "@/lib/klivebox/siteImagery";
import {
  ChevronRight,
  Gift,
  LockKeyhole,
  PackageCheck,
  TicketPercent,
  UsersRound,
} from "lucide-react";
import BannerSlider from "@/components/mall/BannerSlider";
import ProductCard from "@/components/mall/ProductCard";
import MallSelections from "@/components/mall/MallSelections";
import MallCategoryIcon from "@/components/mall/MallCategoryIcon";
import {
  getCategories,
  getHomeData,
  getMallRates,
  getViewer,
} from "@/lib/mall/server";
import { won } from "@/lib/mall/format";
import { mallBrandCampaign } from "@/lib/mall/brand-photos";
export const dynamic = "force-dynamic";
export default async function MallHome() {
  const [home, { categories }, viewer, rates, settings] = await Promise.all([
    getHomeData(),
    getCategories(),
    getViewer(),
    getMallRates(),
    getSettingsMap(),
  ]);
  const appearance = readMallAppearance(settings[mallAppearanceKey]);
  const theme = mallTones.find(tone=>tone.id===appearance.tone) ?? mallTones[0];
  const roots = categories.filter((c) => !c.parentId),
    main = home.banners.filter((b) => b.position === "MAIN"),
    strip = home.banners.find((b) => b.position === "STRIP");
  const products = [
    ...new Map(
      [...home.exhibitions.flatMap((e) => e.products), ...home.newest].map(
        (p) => [p.id, p],
      ),
    ).values(),
  ];
  const featured = home.exhibitions[0],
    more = home.exhibitions.slice(1);
  const brands = [
    ...new Set(
      products.map((p) => p.brandName).filter((b): b is string => !!b),
    ),
  ];
  const preferred = ["토리든", "롬앤", "오설록"];
  const brandNames = [
    ...preferred.filter((b) => brands.includes(b)),
    ...brands.filter((b) => !preferred.includes(b)),
  ].slice(0, 3);
  return (
    <div className="mall-home" style={{ "--mall-showroom-paper": theme.paper, "--mall-showroom-accent": theme.accent } as CSSProperties}>
      <div className="mall-container">
        <MallWelcome appearance={appearance}/>
        <div className="mall-hero-wrap" data-has-rotator={main.length > 0}>
          <BannerSlider banners={main} />
          <aside className="mall-side-benefit">
            <p className="mall-eyebrow">THE CREW PRIVILEGE</p>
            <h2>
              {viewer.member ? "나의 쇼핑에," : "크루의 쇼핑은,"}
              <br />
              {viewer.member ? "더해지는 혜택" : "조금 더 특별하게"}
            </h2>
            <div className="mall-benefit-number">
              <small>{viewer.member ? "내 회원가" : "회원가 최대"}</small>
              <span
                className="mall-benefit-value"
                aria-label={`${viewer.member ? viewer.discountRate : rates.sellerDiscountMax}% 할인`}
              >
                {viewer.member ? viewer.discountRate : rates.sellerDiscountMax}
                <span>%</span>
                <span className="mall-benefit-off">할인</span>
              </span>
            </div>
            <p>
              {viewer.member
                ? "모든 상품을 할인된 회원가로 쇼핑해요"
                : "셀러 코드 등록 시 회원 할인 혜택"}
            </p>
            <Link href="/mall/join" className="mall-btn">
              {viewer.member ? "내 회원 혜택 확인" : "초대 코드 등록하기"}
            </Link>
            <div className="mall-benefit-extra">
              <Gift />
              <span>
                셀러가 보내 준 초대로<br />
                <b>한 사람당 한 번 등록</b>
              </span>
            </div>
          </aside>
        </div>
        <nav className="mall-category-grid" aria-label="상품 카테고리">
          {roots.map((c) => (
            <Link href={"/mall/products?cat=" + c.id} key={c.id}>
              <span className="mall-category-image">
                <MallCategoryIcon category={c} />
              </span>
              {c.name}
            </Link>
          ))}
        </nav>
        <div className="mall-service-strip">
          <Link href="/mall/join">
            <LockKeyhole />
            <span>
              <strong>크루만의 회원가</strong>
              <small>초대 코드로 시작하는 혜택</small>
            </span>
          </Link>
          <Link href="/mall/join">
            <UsersRound />
            <span>
              <strong>좋아하는 셀러와 함께</strong>
              <small>셀러가 초대한 크루만의 쇼핑</small>
            </span>
          </Link>
          <Link href="/mall/products">
            <PackageCheck />
            <span>
              <strong>일상을 채우는 쇼핑</strong>
              <small>
                {rates.freeShippingThreshold > 0
                  ? won(rates.freeShippingThreshold) + " 이상 구매 시 무료배송"
                  : "나에게 맞는 브랜드 셀렉션"}
              </small>
            </span>
          </Link>
        </div>
        {featured && (
          <section className="mall-section" id="crew-picks">
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">CURATED FOR YOUR EVERYDAY</p>
                <h2>{featured.title}</h2>
                {featured.subtitle && <p>{featured.subtitle}</p>}
              </div>
              <Link href={"/mall/editors#ex-" + featured.id} className="mall-more">
                전체보기
                <ChevronRight />
              </Link>
            </div>
            {featured.bannerUrl && (
              <img
                src={featured.bannerUrl}
                alt=""
                className="mb-5 w-full rounded-xl"
              />
            )}
            <div className="mall-product-row">
              {featured.products.slice(0, 5).map((p, i) => (
                <ProductCard
                  p={p}
                  rate={viewer.discountRate}
                  rank={i + 1}
                  key={p.id}
                />
              ))}
            </div>
          </section>
        )}
        <section className="mall-section">
          <div className="mall-editorial-grid">
            {roots.slice(0, 1).map((c) => (
              <Link
                href={"/mall/products?cat=" + c.id}
                className="mall-editorial"
                key={c.id}
              >
                <div className="mall-editorial-copy">
                  <p className="mall-eyebrow">BEAUTY ROUTINE</p>
                  <h3>
                    나를 돌보는
                    <br />
                    작은 습관
                  </h3>
                  <p>매일 함께하고 싶은 뷰티 셀렉션</p>
                  <span className="mall-more">
                    스킨케어 만나보기
                    <ChevronRight />
                  </span>
                </div>
                <img
                  className="mall-editorial-art"
                  src="/mall/editorial/skincare-ritual.webp"
                  alt=""
                  width={512}
                  height={512}
                  loading="lazy"
                />
              </Link>
            ))}
            <Link
              href={
                "/mall/products?cat=" +
                (roots.find((c) => c.name.includes("푸드"))?.id ??
                  roots[1]?.id ??
                  "")
              }
              className="mall-editorial pink"
            >
              <div className="mall-editorial-copy">
                <p className="mall-eyebrow">A MOMENT FOR YOU</p>
                <h3>
                  여유를 채우는
                  <br />
                  취향 한 잔
                </h3>
                <p>일상에 기분 좋은 쉼을 더해요</p>
                <span className="mall-more">
                  라이프스타일 둘러보기
                  <ChevronRight />
                </span>
              </div>
              <img
                className="mall-editorial-art"
                src="/mall/editorial/tea-moment.webp"
                alt=""
                width={512}
                height={512}
                loading="lazy"
              />
            </Link>
          </div>
        </section>
        {products.length > 0 && (
          <section className="mall-section">
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">FIND YOUR NEXT FAVORITE</p>
                <h2>취향을 발견하는 즐거움</h2>
                <p>카테고리별로 골라 보는 오늘의 셀렉션</p>
              </div>
              <Link href="/mall/products" className="mall-more">
                전체보기
                <ChevronRight />
              </Link>
            </div>
            <MallSelections
              products={products}
              categories={categories}
              rate={viewer.discountRate}
            />
          </section>
        )}
      </div>
      {brandNames.length > 0 && (
        <section className="mall-brand-section" id="brands">
          <div className="mall-container">
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">BRAND SPOTLIGHT</p>
                <h2>좋은 브랜드, 가까이</h2>
                <p>취향 있는 일상을 위한 브랜드 셀렉션</p>
              </div>
              <Link href="/mall/brands" className="mall-more">
                전체보기
                <ChevronRight />
              </Link>
            </div>
            <div className="mall-brand-grid">
              {brandNames.map((b, i) => {
                const p = products.find((p) => p.brandName === b);
                const campaign = mallBrandCampaign(b);
                return (
                  <Link
                    href={"/mall/brands/" + encodeURIComponent(b)}
                    className="mall-brand-card"
                    key={b}
                  >
                    <div
                      className={
                        "mall-brand-picture" +
                        (campaign ? " mall-brand-campaign" : "")
                      }
                    >
                      {(campaign || p?.thumbnail) && (
                        <img
                          src={campaign ?? p?.thumbnail ?? ""}
                          alt={
                            b +
                            (campaign ? " 브랜드 연출 이미지" : " 대표 상품")
                          }
                          loading="lazy"
                        />
                      )}
                    </div>
                    <div className="mall-brand-copy">
                      <p className="mall-eyebrow">
                        {
                          ["DAILY ESSENTIAL", "YOUR OWN COLOR", "LIFE & TASTE"][
                            i
                          ]
                        }
                      </p>
                      <h3>{b}</h3>
                      <p>
                        {
                          [
                            "매일 함께하고 싶은 나만의 루틴",
                            "나의 취향으로 채우는 순간",
                            "일상 속 기분 좋은 발견",
                          ][i]
                        }
                      </p>
                      <span className="mall-more">
                        브랜드관 가기
                        <ChevronRight />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}
      <div className="mall-container">
        {more.map((ex) => (
          <section className="mall-section" key={ex.id}>
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">THE EDITOR'S COLLECTION</p>
                <h2>{ex.title}</h2>
                {ex.subtitle && <p>{ex.subtitle}</p>}
              </div>
              <Link href={"/mall/editors#ex-" + ex.id} className="mall-more">
                전체보기
                <ChevronRight />
              </Link>
            </div>
            {ex.bannerUrl && (
              <img
                src={ex.bannerUrl}
                alt=""
                className="mb-5 w-full rounded-xl"
              />
            )}
            <div className="mall-product-row">
              {ex.products.slice(0, 5).map((p) => (
                <ProductCard p={p} rate={viewer.discountRate} key={p.id} />
              ))}
            </div>
          </section>
        ))}
        {strip && (
          <Link
            href={strip.linkUrl ?? "/mall/products"}
            className="block mt-12"
          >
            <img
              src={strip.imageUrl}
              alt={strip.title}
              className="w-full rounded-xl"
            />
          </Link>
        )}
        <section className="mall-section" id="benefits">
          <div className="mall-membership-banner">
            <div className="mall-membership-icon">
              <TicketPercent />
            </div>
            <div>
              <p className="mall-eyebrow">GOOD THINGS, BETTER TOGETHER</p>
              <h2>좋은 선택은, 함께할수록 더 좋아요.</h2>
              <p>
                셀러가 보내 준 초대 코드로 회원가를 만나 보세요.
              </p>
            </div>
            <Link href="/mall/join" className="mall-btn white">
              크루 혜택 알아보기
            </Link>
          </div>
        </section>
        <ShowroomLinks current="/mall"/>
        {home.demo && (
          <p className="mall-demo-note">
            실제 브랜드의 상품명·이미지를 활용한 미리보기입니다. 표시
            가격·옵션·진열 순서는 예시이며 실제 판매·제휴를 의미하지 않습니다.
            <br />이 화면의 예시 상품으로 실제 주문·결제는 진행되지 않습니다.
          </p>
        )}
      </div>
    </div>
  );
}
