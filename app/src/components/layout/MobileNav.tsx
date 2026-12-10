"use client";

import { Icon } from '@/components/shared/Icon';
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect, useTransition, useCallback } from "react";
import { useSession, signOut } from "next-auth/react";
import { cn } from "@/lib/utils";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";

// 비구매자(셀러/관리자/브랜드/파트너)의 "마이페이지" 목적지는 본인 대시보드.
// /my 로 보내면 서버에서 다시 대시보드로 리다이렉트되며 플래시가 생기므로, 처음부터 대시보드로 연결한다.
function myPageHref(role?: string): string {
  switch (role) {
    case "SUPER_ADMIN": return "/admin";
    case "MIDDLE_ADMIN": return "/middle";
    case "SELLER": return "/seller";
    case "BRAND_ADMIN": return "/brand";
    default: return "/my";
  }
}

// 쿼리스트링(?main=1 등)을 뗀 경로 부분만 비교에 사용
function hrefPath(href: string): string {
  return href.split("?")[0];
}

// 하단 네비게이션을 숨길 경로 패턴
const HIDDEN_PATHS = [
  /^\/products\/[^/]+$/,
  /^\/cart$/,
  /^\/live\/[^/]+$/,
  // 셀러샵은 공통 하단 네비를 숨기고 셀러샵 전용 하단 네비(SellerShopBottomNav)를 사용.
  /^\/shop\/[^/]+/,
];

const DASHBOARD_PATHS = [
  /^\/admin(\/|$)/,
  /^\/seller(\/|$)/,
  /^\/brand(\/|$)/,
];

export default function MobileNav() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  // 라이브 팝업(iframe, ?embedded=true) 또는 라이브 진입/주문(?from=live) 시 하단 네비 숨김
  const embedded = searchParams?.get("embedded") === "true" || searchParams?.get("from") === "live";
  const flags = useFeatureFlags();
  const { data: session } = useSession();
  // 셀러 서브페이지에서는 공통 하단바 대신 셀러 전용 하단바(SellerShopBottomNav)를 사용한다.
  const { subpageActive } = useShopChrome();

  // "마이페이지"는 역할에 따라 본인 대시보드 또는 /my 로 연결 (비구매자 /my 리다이렉트 플래시 방지)
  const myHref = myPageHref(session?.user?.role);

  // 메인(구매자) 하단 메뉴: 홈 · 라이브 · 구독·알림 · 주문내역 · 마이페이지
  // (셀러 전용 진입은 빼고, 라이브는 기능 토글을 존중)
  // 비구매 계정(셀러/관리자/브랜드 등)은 "/" 진입 시 대시보드로 리다이렉트되므로
  // 홈 버튼은 ?main=1 을 붙여 메인 페이지를 그대로 보게 한다.
  const role = session?.user?.role;
  const homeHref = role && role !== "BUYER" ? "/?main=1" : "/";
  const navItems: { href: string; icon: string; label: string; matchExact?: boolean }[] = [
    { href: homeHref, icon: "Home", label: "홈", matchExact: true },
    ...(flags.liveCommerce ? [{ href: "/live", icon: "Live", label: "라이브" }] : []),
    { href: "/my/seller", icon: "MyPick", label: "구독·알림" },
    { href: "/my/orders", icon: "OrderHistory", label: "주문내역" },
    { href: myHref, icon: "MyPage", label: "마이페이지", matchExact: true },
  ];

  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [tappedHref, setTappedHref] = useState<string | null>(null);

  const handleNavClick = useCallback((e: React.MouseEvent, href: string, matchExact?: boolean) => {
    e.preventDefault();
    const path = hrefPath(href);
    const isActive = matchExact || path === "/" ? pathname === path : pathname.startsWith(path);
    if (isActive) return;
    setTappedHref(href);
    startTransition(() => {
      router.push(href);
    });
  }, [pathname, router]);

  useEffect(() => {
    if (!isPending && tappedHref) setTappedHref(null);
  }, [isPending, tappedHref]);

  // 문의하기 패널 열기 (FloatingButtons에 이벤트 전달)
  const openContact = () => {
    window.dispatchEvent(new CustomEvent("open-contact"));
  };

  const shouldHide = HIDDEN_PATHS.some((p) => p.test(pathname))
    || DASHBOARD_PATHS.some((p) => p.test(pathname))
    || subpageActive
    || embedded;
  if (shouldHide) return null;
  const onBuyerMy = pathname === "/my" || pathname.startsWith("/my/");

  return (
    <>
      {/* 모바일(lg 미만): 기존 하단 탭바 */}
      <nav
        className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 z-[60] bg-white border-t border-gray-100 w-full max-w-[var(--app-w)]"
        style={{
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
          WebkitBackfaceVisibility: "hidden",
          WebkitTransform: "translateX(-50%) translateZ(0)",
          willChange: "transform",
        }}
      >
        <div className="flex items-center justify-around h-14 px-1">
          {navItems.map((item) => {
            const isActive = tappedHref
              ? tappedHref === item.href
              : item.matchExact || hrefPath(item.href) === "/"
              ? pathname === hrefPath(item.href)
              : pathname.startsWith(hrefPath(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={(e) => handleNavClick(e, item.href, item.matchExact)}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5 flex-1 py-1 min-h-[48px]",
                  "touch-manipulation select-none",
                  "active:scale-95 transition-transform duration-75",
                  isActive ? "text-brand-800" : "text-gray-600"
                )}
                aria-current={isActive ? "page" : undefined}
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                <span className="brand-icon-tab">
                  <Icon name={item.icon} size={20} />
                </span>
                <span className={cn("text-[10px] leading-tight", isActive ? "font-semibold" : "font-normal")}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>

        {/* 로딩 인디케이터 */}
        {isPending && (
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-black to-transparent animate-pulse" />
        )}
      </nav>

      {/* 2026-12-02 K 라이브 박스: 구매 회원 마이페이지(/my…)는 넓은 화면 틀이라 PC 오른쪽 세로 메뉴를 두지 않는다(모바일 하단 메뉴는 그대로) */}
      {!onBuyerMy && (
      <>
      {/* PC(lg+): 앱 컨테이너 바로 오른쪽 세로 사이드바 */}
      {/* 앱 컨테이너 오른쪽 끝 = calc(50% + var(--app-half)). 사이드바는 그 바로 우측에 배치 */}
      <nav
        className="hidden lg:flex fixed top-1/2 -translate-y-1/2 z-[60] flex-col items-center gap-1 py-4 px-2 bg-white/90 backdrop-blur-sm border border-gray-100 rounded-2xl shadow-md"
        style={{ left: "calc(50% + var(--app-half) + 8px)" }}
      >
        {navItems.map((item) => {
          const isActive = tappedHref
            ? tappedHref === item.href
            : item.matchExact || hrefPath(item.href) === "/"
            ? pathname === hrefPath(item.href)
            : pathname.startsWith(hrefPath(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={(e) => handleNavClick(e, item.href, item.matchExact)}
              title={item.label}
              className={cn(
                "flex flex-col items-center justify-center gap-1 w-12 h-12 rounded-xl transition-colors",
                isActive ? "bg-brand-50 text-brand-800" : "text-gray-600 hover:bg-brand-50 hover:text-gray-900"
              )}
            >
              <Icon name={item.icon} size={20} />
              <span className="text-[9px] leading-tight font-medium">{item.label}</span>
            </Link>
          );
        })}

        {/* 구분선 */}
        <div className="w-6 h-px bg-gray-200 my-1" />

        {/* 문의하기 */}
        <button
          onClick={openContact}
          title="문의하기"
          className="flex flex-col items-center justify-center gap-1 w-12 h-12 rounded-xl text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
        >
          <Icon name="Message" size={20} strokeWidth={1.5} />
          <span className="text-[9px] leading-tight font-medium">문의하기</span>
        </button>

        {/* 구분선 */}
        <div className="w-6 h-px bg-gray-200 my-1" />

        {/* 로그아웃 */}
        {session && (
          <button
            onClick={async () => { await signOut({ redirect: false }); window.location.href = window.location.origin + "/"; }}
            title="로그아웃"
            className="flex flex-col items-center justify-center gap-1 w-12 h-12 rounded-xl text-gray-400 hover:bg-red-50 hover:text-red-500 transition-colors"
          >
            <Icon name="Logout" size={20} strokeWidth={1.5} />
            <span className="text-[9px] leading-tight font-medium">로그아웃</span>
          </button>
        )}
      </nav>
      </>
      )}
    </>
  );
}
