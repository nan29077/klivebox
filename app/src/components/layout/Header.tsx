"use client";

import BrandLogo from "@/components/shared/BrandLogo";


import { Icon } from '@/components/shared/Icon';
import Link from "next/link";
import { useSession, signOut } from "next-auth/react";
import { useCallback, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
;
import { useShopChrome } from "@/components/shared/ShopChromeProvider";
import NotificationBell from "@/components/shared/NotificationBell";
import InquiryModal from "@/components/shared/InquiryModal";

export default function Header() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  // 라이브 팝업(iframe, ?embedded=true) 또는 라이브 진입(?from=live) 시 상단 헤더 숨김
  const embedded = searchParams?.get("embedded") === "true" || searchParams?.get("from") === "live";

  const role = session?.user?.role;
  const loggedOut = !session && status !== "loading";
  // 구매회원(또는 비로그인 방문자)에게만 장바구니 노출. 셀러/브랜드/관리자는 숨김.
  const showCart = !role || role === "BUYER";
  // [상담 신청] [가입 신청] — 비로그인 방문자에게만 (2026-12-02 K 라이브 박스: 구매 회원 로그인 시에도 숨김)
  const showSignupCta = loggedOut;
  const [consultOpen, setConsultOpen] = useState(false);

  // 셀러샵 안에서는 글로벌 헤더를 숨기고 셀러샵 전용 헤더(SellerShopHeader)만 노출한다.
  const isSellerShop = /^\/shop\/[^/]+/.test(pathname);
  // 셀러 서브페이지(장바구니/내정보 등)에서는 공통 헤더 대신 셀러 전용 헤더가 노출된다.
  const { subpageActive } = useShopChrome();

  const handleCartClick = useCallback((e: React.MouseEvent) => {
    if (!session) {
      e.preventDefault();
      router.push("/auth/login");
    }
  }, [session, router]);

  if (isSellerShop || subpageActive || embedded) return null;

  return (
    <header className="sticky top-0 z-[60]">
      <div className="bg-white border-b border-gray-100">
        <div className="flex items-center justify-between px-4 h-14">
          <Link href={role && role !== "BUYER" ? "/?main=1" : "/"} prefetch={true} className="flex items-center gap-1.5 min-w-0 shrink" aria-label="K-livebox 홈">
            {showSignupCta ? (
              <>
                {/* 상담·가입 버튼이 함께 있을 때 좁은 폰에서는 심벌 로고만 (가로형 로고가 찌그러지지 않게) */}
                <BrandLogo seasonal
                  className={`h-8 w-auto object-contain hidden ${role === "BUYER" ? "min-[460px]:block" : "min-[420px]:block"}`}
                />
                <BrandLogo seasonal
                  symbolOnly
                  className={`h-8 w-8 object-contain ${role === "BUYER" ? "min-[460px]:hidden" : "min-[420px]:hidden"}`}
                />
              </>
            ) : (
              <BrandLogo seasonal className="h-8 w-auto object-contain" />
            )}
          </Link>

          <div className="flex items-center gap-0.5 relative z-[70] shrink-0" style={{ pointerEvents: "auto" }}>
            {showSignupCta && (
              <>
                <button
                  type="button"
                  onClick={() => setConsultOpen(true)}
                  className="inline-flex items-center justify-center h-8 px-2.5 rounded-lg border border-gray-300 bg-white text-[12px] font-bold text-gray-900 whitespace-nowrap hover:bg-gray-50 active:scale-95 transition"
                >
                  상담 신청
                </button>
                <Link
                  href="/seller-apply"
                  prefetch={false}
                  className="inline-flex items-center justify-center h-8 px-2.5 ml-1 mr-0.5 rounded-lg bg-brand-600 text-[12px] font-bold text-white whitespace-nowrap hover:bg-brand-700 active:scale-95 transition"
                >
                  가입 신청
                </Link>
              </>
            )}
            {showCart && (
              <Link
                href="/cart"
                prefetch={true}
                onClick={handleCartClick}
                className="inline-flex items-center justify-center h-10 px-2 text-gray-900 hover:opacity-60 transition-opacity relative"
                aria-label="장바구니"
              >
                <Icon name="Cart" size={22} strokeWidth={1.5} />
              </Link>
            )}
            {loggedOut ? (
              /* 로그아웃 상태: 로그인 버튼 */
              <Link
                href="/auth/login"
                prefetch={true}
                aria-label="로그인"
                title="로그인"
                className="inline-flex items-center justify-center gap-1 text-[13px] font-bold text-gray-900 h-10 px-2 active:scale-95 transition-transform"
              >
                {/* 상담·가입 버튼이 함께 있어 폭이 좁으므로 아이콘만 */}
                <Icon name="Login" size={22} />
              </Link>
            ) : (
              /* 로그인 상태: 알림 버튼 + 로그아웃 버튼 */
              <>
                <NotificationBell size={22} buttonClassName="inline-flex items-center justify-center h-10 px-2" />
                <button
                  type="button"
                  onClick={() => signOut({ callbackUrl: "/" })}
                  className="inline-flex items-center justify-center gap-1 text-[13px] font-bold text-gray-900 h-10 px-2 active:scale-95 transition-transform"
                  aria-label="로그아웃"
                  title="로그아웃"
                >
                  <Icon name="Logout" size={22} />
                  {!showSignupCta && "로그아웃"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {consultOpen && <InquiryModal source="HEADER" onClose={() => setConsultOpen(false)} />}
    </header>
  );
}
