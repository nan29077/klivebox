import { sanitizeHtml } from "@/lib/sanitizeHtml";
import { notFound } from "next/navigation";
import MarketPriceLine from "@/components/mall/MarketPriceLine";
import Link from "next/link";
import { ChevronRight, Home, LockKeyhole, PackageCheck } from "lucide-react";
import BuyBox from "@/components/mall/BuyBox";
import RecentViewTracker from "@/components/mall/RecentViewTracker";
import ProductGallery from "@/components/mall/ProductGallery";
import ProductCard from "@/components/mall/ProductCard";
import {
  getMallRates,
  getProduct,
  getViewer,
  listProducts,
} from "@/lib/mall/server";
import { memberPrice, won } from "@/lib/mall/format";
export const dynamic = "force-dynamic";
export default async function MallProductDetail({
  params,
}: {
  params: { id: string };
}) {
  const [{ product: p }, viewer, rates] = await Promise.all([
    getProduct(params.id),
    getViewer(),
    getMallRates(),
  ]);
  if (!p) notFound();
  const related = await listProducts({
    categoryId: p.categoryId ?? undefined,
    page: 1,
  });
  const images = [p.thumbnail, ...p.images].filter(
    (x, i, a): x is string => !!x && a.indexOf(x) === i,
  );
  const shipping = Math.max(rates.defaultShippingFee, p.shippingFee);
  return (
    <div className="mall-container mall-detail">
      <RecentViewTracker item={{ id: p.id, name: p.name, image: images[0] ?? null, price: p.listPrice }} />
      <nav className="mall-breadcrumb" aria-label="현재 위치">
        <Link href="/mall" aria-label="몰 홈">
          <Home />
        </Link>
        <ChevronRight />
        <Link href="/mall/products">전체 상품</Link>
        {p.brandName && (
          <>
            <ChevronRight />
            <Link href={"/mall/products?q=" + encodeURIComponent(p.brandName)}>
              {p.brandName}
            </Link>
          </>
        )}
      </nav>
      <div className="mall-detail-top">
        <ProductGallery images={images} name={p.name} />
        <div className="mall-detail-summary">
          {p.brandName && (
            <Link
              href={"/mall/products?q=" + encodeURIComponent(p.brandName)}
              className="mall-detail-brand"
            >
              {p.brandName}
            </Link>
          )}
          <h1>{p.name}</h1>
          <div className="mall-detail-price">
            {viewer.discountRate > 0 ? (
              <>
                <p>
                  일반가 <del>{won(p.listPrice)}</del>
                </p>
                <em>{viewer.discountRate}%</em>
                <strong>
                  {won(memberPrice(p.listPrice, viewer.discountRate))}
                </strong>
              </>
            ) : (
              <>
                <p>{p.preview ? "미리보기 예시 가격" : "일반가"}</p>
                <strong>{won(p.listPrice)}</strong>
              </>
            )}
          </div>
          <MarketPriceLine variant="detail" market={p.market} price={memberPrice(p.listPrice, viewer.discountRate)} />
          <Link href="/mall/join" className="mall-detail-member">
            <LockKeyhole />
            <span>
              {viewer.discountRate > 0
                ? "크루 회원가가 적용되고 있어요"
                : "셀러 코드가 있다면, 회원가로 만나보세요"}
              <small>
                {viewer.discountRate > 0
                  ? "나의 크루 혜택으로 즐기는 브랜드 쇼핑"
                  : "초대 코드 등록 시 최대 " +
                    rates.sellerDiscountMax +
                    "% 회원 할인"}
              </small>
            </span>
            <ChevronRight />
          </Link>
          <dl>
            <div>
              <dt>배송 안내</dt>
              <dd>본사(IZ:BEAU) 배송</dd>
            </div>
            <div>
              <dt>배송비</dt>
              <dd>
                {shipping ? won(shipping) : "무료"}
                {rates.freeShippingThreshold > 0 && (
                  <span className="block mt-1 text-xs text-gray-500">
                    {won(rates.freeShippingThreshold)} 이상 구매 시 무료배송
                  </span>
                )}
              </dd>
            </div>
            {viewer.member && (
              <div>
                <dt>보유 포인트</dt>
                <dd>
                  {viewer.member.pointBalance.toLocaleString("ko-KR")}P · 결제
                  시 사용 가능
                </dd>
              </div>
            )}
          </dl>
          {p.preview && (
            <p className="mt-4 text-xs leading-relaxed text-gray-500">
              브랜드 상품을 활용한 쇼핑 미리보기입니다. 가격·옵션은 예시이며
              실제 주문은 지원하지 않습니다.
            </p>
          )}
          <BuyBox product={p} rate={viewer.discountRate} />
        </div>
      </div>
      <nav className="mall-detail-tabs" aria-label="상품 상세 안내">
        <a href="#product-information">상품 정보</a>
        <a href="#shipping-information">배송·교환·반품</a>
        <Link href="/mall/my?tab=cs">상품 문의</Link>
      </nav>
      <section id="product-information" className="mall-detail-info">
        <h2>일상에 더하는 좋은 선택</h2>
        {p.description ? (
          /<[a-z][\s\S]*>/i.test(p.description) ? (
            <div
              className="prose max-w-none text-sm [&_img]:mx-auto [&_img]:max-w-full"
              dangerouslySetInnerHTML={{ __html: sanitize(p.description) }}
            />
          ) : (
            <p className="whitespace-pre-line">{p.description}</p>
          )
        ) : (
          <p>상세 정보를 준비하고 있습니다.</p>
        )}
        {p.preview && (
          <div className="mall-detail-demo">
            <b>{p.brandName} 공식 상품 자료</b>
            <p>
              상품명과 사진은 브랜드 공식 자료를 참고했습니다. 실제
              구성·용량·성분·사용 방법은 공식 상품 안내를 확인해 주세요.
            </p>
            {p.sourceUrl && (
              <a href={p.sourceUrl} target="_blank" rel="noreferrer">
                브랜드 공식 상품 정보 확인
              </a>
            )}
          </div>
        )}
      </section>
      <section
        id="shipping-information"
        className="mall-detail-info border-t border-gray-100"
      >
        <h2 className="flex items-center gap-2">
          <PackageCheck size={21} />
          배송·교환·반품 안내
        </h2>
        <details className="border-b border-gray-100 py-4" open>
          <summary className="cursor-pointer text-sm font-semibold">
            배송 안내
          </summary>
          <p className="mt-3">
            배송과 출고는 본사(IZ:BEAU)가 담당합니다. 상품별 배송 일정과
            배송비를 주문 전에 확인해 주세요. 주문 후 마이페이지에서 배송 상태를
            확인할 수 있습니다.
          </p>
        </details>
        <details className="border-b border-gray-100 py-4">
          <summary className="cursor-pointer text-sm font-semibold">
            교환·반품과 고객 문의
          </summary>
          <p className="mt-3">
            마이페이지의 주문 상세에서 취소·반품·교환을 요청해 주세요. 상품
            상태와 접수 사유를 확인한 후 처리 결과를 안내해 드립니다.
          </p>
          <Link className="mall-more mt-3" href="/mall/my?tab=cs">
            문의 내역 확인
            <ChevronRight />
          </Link>
        </details>
      </section>
      {related.items.some((x) => x.id !== p.id) && (
        <section className="mall-section">
          <div className="mall-section-head">
            <div>
              <p className="mall-eyebrow">YOU MAY ALSO LIKE</p>
              <h2>함께 둘러보면 좋은 상품</h2>
            </div>
          </div>
          <div className="mall-product-row">
            {related.items
              .filter((x) => x.id !== p.id)
              .slice(0, 5)
              .map((x) => (
                <ProductCard key={x.id} p={x} rate={viewer.discountRate} />
              ))}
          </div>
        </section>
      )}
    </div>
  );
}
function sanitize(html: string) {
  return sanitizeHtml(html); // 2026-11-26 공용 거름 함수로 교체(허용 목록 방식)
}
