import SellerShopProfileSection from "@/components/shared/SellerShopProfileSection";
import SellerShopFooter from "@/components/shared/SellerShopFooter";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import SellerShopJoinCta from "@/components/shared/SellerShopJoinCta";
import ShopContextSync from "@/components/shared/ShopContextSync";
import ShopAddressPopup from "@/components/shared/ShopAddressPopup";
import ShopLoginGate from "@/components/shared/ShopLoginGate";
import ShopOrderForm from "@/components/shared/ShopOrderForm";
import { telHref } from "@/lib/platformInfo";
import { SHOP_SALES_MODE } from "@/lib/shopSalesMode";

/**
 * 셀러샵 판매 방식 "주문서로 받기" 의 셀러샵 첫 화면.
 *
 * 상단 배너·셀러 정보 카드(Pick·팬·상품·채널)는 다른 판매 방식과 똑같이 보이고,
 * 그 바로 아래에 주문서가 펼쳐져 있다. 상품 탭·장바구니는 없다.
 * 주문서 내용물은 팝업·주문서 전용 페이지와 같은 ShopOrderForm 을 그대로 쓴다
 * (항목·검증·결제 흐름은 한 곳에만 있어야 하므로 여기서 다시 만들지 않는다).
 */
export interface ShopOrderOnlySeller {
  id: string;
  slug: string;
  shopName: string;
  shopLogo: string | null;
  shopBanner: string | null;
  shopDescription: string | null;
  themeColor: string;
  instagramUrl: string | null;
  youtubeUrl: string | null;
  tiktokUrl: string | null;
  facebookUrl: string | null;
  twitterUrl: string | null;
  csPhone: string | null;
  csHours: string | null;
}

const STEPS = ["결제 방법 고르기", "주문서 작성", "셀러 확인 후 배송"];

export default function ShopOrderOnlyHome({
  seller,
  showLive,
  liveHref,
  fanCount,
  productCount,
  footerInfo,
  showJoinCta,
  orderFormVisible,
  againKey,
}: {
  seller: ShopOrderOnlySeller;
  showLive: boolean;
  liveHref: string | null;
  fanCount: number;
  productCount: number;
  footerInfo: React.ComponentProps<typeof SellerShopFooter>["sellerInfo"];
  showJoinCta: boolean;
  orderFormVisible: boolean;
  /** 제출 후 "하나 더 작성하기" 를 누를 때마다 1씩 올라가 주문서를 새로 그린다 */
  againKey: number;
}) {
  const shopPath = `/shop/${seller.slug}`;

  return (
    <div className="animate-fade-in min-h-screen supports-[height:100dvh]:min-h-[100dvh] bg-gray-50">
      <ShopContextSync
        shop={{ slug: seller.slug, name: seller.shopName, logo: seller.shopLogo, mode: SHOP_SALES_MODE.ORDER_FORM, orderFormVisible }}
      />
      <ShopLoginGate sellerName={seller.shopName} sellerSlug={seller.slug} />
      <ShopAddressPopup sellerSlug={seller.slug} />

      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        showLive={showLive}
        liveHref={liveHref}
        mode={SHOP_SALES_MODE.ORDER_FORM}
      />

      {/* ───── 상단 배너 + 셀러 정보 카드 (상품 진열/둘 다 방식과 같은 모양) ───── */}
      <SellerShopProfileSection
        seller={seller}
        themeColor={seller.themeColor}
        showProfileLive={showLive}
        profileLiveHref={liveHref}
        fanCount={fanCount}
        productCount={productCount}
      >
        {/* 주문 순서 — 처음 온 구매자도 무엇을 하면 되는지 한눈에 */}
        {orderFormVisible && (
          <ol className="mt-4 grid grid-cols-3 gap-1.5" aria-label="주문 순서">
            {STEPS.map((label, i) => (
              <li key={label} className="rounded-xl bg-brand-50 px-1.5 py-2.5 text-center">
                <span className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
                  {i + 1}
                </span>
                <span className="block text-[11.5px] font-semibold leading-tight text-gray-700">{label}</span>
              </li>
            ))}
          </ol>
        )}

        {seller.csPhone && (
          <a
            href={telHref(seller.csPhone)}
            className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-gray-100 px-3 py-2.5 hover:bg-gray-50 transition-colors"
          >
            <span className="min-w-0">
              <span className="block text-[12px] text-gray-500">
                주문·배송 문의{" "}
                <b className="font-semibold text-gray-800 tabular-nums">{seller.csPhone}</b>
              </span>
              {seller.csHours ? (
                <span className="block text-[11px] text-gray-400 mt-0.5">{seller.csHours}</span>
              ) : null}
            </span>
            <span className="flex-none text-[12px] font-bold text-brand-700">전화하기</span>
          </a>
        )}
      </SellerShopProfileSection>

      {/* ───── 주문서 — 셀러샵 본문에 바로 펼친다 ───── */}
      <main className="px-4 pt-3 pb-2">
        {orderFormVisible && (
          <div id="order-form" className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden flex flex-col">
            <ShopOrderForm
              key={`order-form-${againKey}`}
              sellerId={seller.id}
              sellerName={seller.shopName}
              variant="page"
              shopHref={`${shopPath}?again=${againKey + 1}`}
              shopHrefLabel="주문서 하나 더 작성하기"
            />
          </div>
        )}

        {showJoinCta && (
          <div className="mt-3">
            <SellerShopJoinCta sellerSlug={seller.slug} sellerName={seller.shopName} />
          </div>
        )}
      </main>

      <SellerShopFooter sellerInfo={footerInfo} />

      {/* 셀러샵 전용 하단 네비 높이만큼 여백 */}
      <div className="h-16" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }} />
      <SellerShopBottomNav sellerSlug={seller.slug} mode={SHOP_SALES_MODE.ORDER_FORM} orderFormVisible={orderFormVisible} />

      <style>{`
        @keyframes heartbeat {
          0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.4); }
          25% { transform: scale(1.08); box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); }
          50% { transform: scale(1); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.2); }
          75% { transform: scale(1.05); box-shadow: 0 0 0 5px rgba(239, 68, 68, 0); }
        }
        .animate-heartbeat { animation: heartbeat 1.5s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .animate-heartbeat { animation: none; } }
      `}</style>
    </div>
  );
}
