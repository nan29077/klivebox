import { CREW_LABEL } from "@/lib/accountLabels";
import type { ReactNode } from "react";
import SafeImage from "@/components/shared/SafeImage";
import PickSellerButton from "@/components/shared/PickSellerButton";
import { OnAirBadge } from "@/components/shared/LiveBadge";
import { DEFAULT_SHOP_BANNER, pickSellerAvatar } from "@/lib/defaults";

/**
 * 셀러샵 상단 배너 + 셀러 정보 카드(로고·이름·채널·팬/상품 수·소개·Pick 버튼).
 * 판매 방식(주문서로 받기 / 상품 진열 / 둘 다)과 상관없이 셀러샵 첫 화면에 항상 같은 모양으로 보인다.
 * Pick 버튼 아래에 들어갈 내용(주문서 버튼, 가입 유도 등)은 children 으로 받는다.
 */
export interface SellerShopProfileSeller {
  id: string;
  shopName: string;
  shopLogo: string | null;
  shopBanner: string | null;
  shopDescription: string | null;
  instagramUrl: string | null;
  youtubeUrl: string | null;
  tiktokUrl: string | null;
  facebookUrl: string | null;
  twitterUrl: string | null;
}

export default function SellerShopProfileSection({
  seller,
  themeColor,
  showProfileLive,
  profileLiveHref,
  fanCount,
  productCount,
  children,
}: {
  seller: SellerShopProfileSeller;
  themeColor: string;
  showProfileLive: boolean;
  profileLiveHref: string | null;
  fanCount: number;
  productCount: number;
  children?: ReactNode;
}) {
  return (
    <section className="relative">
      {/* 배너 with gradient overlay using theme color */}
      <div className="h-44 overflow-hidden bg-gray-200 relative">
        <SafeImage
          src={seller.shopBanner}
          placeholder={DEFAULT_SHOP_BANNER}
          alt={seller.shopName}
          width={480}
          height={200}
          fallbackText={seller.shopName}
        />
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(to top, ${themeColor}40 0%, transparent 60%)`,
          }}
        />
      </div>

      {/* 프로필 카드 */}
      <div className="relative px-4 -mt-12">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 pb-5">
          {/* 상단: 로고 + 이름 */}
          <div className="flex items-start gap-3">
            {/* 프로필 이미지 - 라이브 중이면 두근두근 + 클릭 시 라이브로 이동 */}
            <div className="flex flex-col items-center flex-shrink-0 -mt-8">
              {(() => {
                const ring = (
                  <div className={`relative w-16 h-16 rounded-full overflow-hidden ring-4 bg-white shadow-md ${
                    showProfileLive ? "ring-red-400 animate-heartbeat" : "ring-white"
                  }`}>
                    <SafeImage
                      src={seller.shopLogo}
                      placeholder={pickSellerAvatar(seller.id)}
                      alt={seller.shopName}
                      width={64}
                      height={64}
                      fallbackText={seller.shopName.charAt(0)}
                    />
                  </div>
                );
                if (!showProfileLive || !profileLiveHref) return ring;
                // 라이브 링크(인앱 시청페이지·외부)는 항상 새창으로 연다.
                return (
                  <a
                    href={profileLiveHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${seller.shopName} 라이브 보기`}
                    className="block cursor-pointer active:scale-95 transition-transform"
                  >
                    {ring}
                  </a>
                );
              })()}
              {/* 라이브 표시 뱃지 - 링크 있으면 연결(외부면 새 탭), 없으면 표시만 */}
              {showProfileLive && (() => {
                const badgeClass = "flex items-center gap-1 bg-red-500 text-white text-[9px] font-bold px-2 py-0.5 rounded-full -mt-2 relative z-10 shadow-sm transition-colors";
                const inner = (
                  <>
                    <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" />
                    LIVE
                  </>
                );
                if (!profileLiveHref) {
                  return <span className={badgeClass}>{inner}</span>;
                }
                // 라이브 링크(인앱 시청페이지·외부)는 항상 새창으로 연다.
                return (
                  <a href={profileLiveHref} target="_blank" rel="noopener noreferrer" className={`${badgeClass} hover:bg-red-600`}>
                    {inner}
                  </a>
                );
              })()}
            </div>
            <div className="flex-1 min-w-0 pt-0.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg font-bold text-gray-900 truncate">
                      {seller.shopName}
                    </h1>
                    {showProfileLive && <OnAirBadge className="w-8 h-8" />}
                  </div>
                </div>
                {/* 소셜 링크 */}
                <div className="flex items-center gap-1.5">
                  {seller.instagramUrl && (
                    <a
                      href={seller.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-full bg-gray-50 text-gray-400 hover:text-pink-500 transition-colors"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24"><defs><linearGradient id="ig-shop" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor="#FD5"/><stop offset="10%" stopColor="#FD5"/><stop offset="50%" stopColor="#FF543E"/><stop offset="100%" stopColor="#C837AB"/></linearGradient></defs><rect width="20" height="20" x="2" y="2" rx="5" fill="url(#ig-shop)"/><circle cx="12" cy="12" r="4.5" stroke="white" strokeWidth="1.5" fill="none"/><circle cx="17.5" cy="6.5" r="1.2" fill="white"/></svg>
                    </a>
                  )}
                  {seller.youtubeUrl && (
                    <a
                      href={seller.youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-full bg-gray-50 text-gray-400 hover:text-red-500 transition-colors"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" fill="#FF0000"/></svg>
                    </a>
                  )}
                  {seller.tiktokUrl && (
                    <a
                      href={seller.tiktokUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-full bg-gray-50 text-gray-400 hover:text-black transition-colors"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.36a8.16 8.16 0 0 0 4.77 1.52V6.43a4.85 4.85 0 0 1-1.84-.04z" fill="currentColor"/></svg>
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 통계 바 */}
          <div className="flex items-center justify-around mt-4 py-3 bg-gray-50 rounded-xl">
            <div className="text-center">
              <p className="text-base font-bold text-gray-900">{fanCount.toLocaleString()}</p>
              <p className="text-[10px] text-gray-400">{CREW_LABEL}</p>
            </div>
            <div className="w-px h-6 bg-gray-200" />
            <div className="text-center">
              <p className="text-base font-bold text-gray-900">{productCount}</p>
              <p className="text-[10px] text-gray-400">상품</p>
            </div>
          </div>

          {/* 설명 */}
          {seller.shopDescription && (
            <p className="text-xs text-gray-500 mt-3 leading-relaxed line-clamp-2">
              {seller.shopDescription}
            </p>
          )}

          {/* Pick 버튼 */}
          <div className="mt-4">
            <PickSellerButton
              sellerId={seller.id}
              sellerName={seller.shopName}
              sellerChannels={{
                instagram: seller.instagramUrl,
                youtube: seller.youtubeUrl,
                tiktok: seller.tiktokUrl,
                facebook: seller.facebookUrl,
                twitter: seller.twitterUrl,
              }}
              variant="large"
            />
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
