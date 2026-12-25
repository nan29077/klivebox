"use client";
import { useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";
import HqShell from "./HqShell";
import { isDiscoveryPath } from "@/lib/hq/discovery";
import "./directory.css";
import "./my-page.css";
import type { SiteConfig } from "@/lib/hq/config";
import type { FooterSettings } from "@/lib/settings";
export default function PublicPageGate({
  children,
  legacyTop,
  legacyBottom,
  legacyOutside,
  myOutside,
  config,
  business,
}: {
  children: React.ReactNode;
  legacyTop: React.ReactNode;
  legacyBottom: React.ReactNode;
  legacyOutside: React.ReactNode;
  /** 마이페이지(PC 틀)에서도 보일 것 — 모바일 하단 메뉴 */
  myOutside?: React.ReactNode;
  config: SiteConfig;
  business: FooterSettings;
}) {
  // 브라우저 주소(usePathname) 대신 이 레이아웃 아래의 경로 조각으로 판단한다.
  // 주소로 판단하면 /seller-apply → /auth/register 처럼 다른 화면 묶음으로 넘어가는(redirect) 순간
  // 사라지는 중인 레이아웃이 틀을 바꾸려다 Next.js 의 layout-router 오류(parallelRouterKey of null)가 난다.
  const segments = (useSelectedLayoutSegments() ?? []).filter(
    (s) => !s.startsWith("("),
  );
  const pathname = "/" + segments.join("/");
  const search = useSearchParams();
  const { subpageActive } = useShopChrome();
  // 메인에서 연 약관은 해당 콘셉트의 자체 헤더와 배경을 사용한다.
  if (search?.has("layout") && (pathname === "/support/terms" || pathname === "/support/privacy")) {
    return children;
  }
  const productDetail = /^\/products\/[^/]+$/.test(pathname);
  const catalogDetail =
    productDetail &&
    !subpageActive &&
    !search?.get("ref") &&
    search?.get("embedded") !== "true" &&
    search?.get("from") !== "live";
  const discovery = isDiscoveryPath(pathname);
  const corporate =
    discovery ||
    pathname.startsWith("/support/") ||
    pathname === "/seller-apply" ||
    pathname === "/become-seller" ||
    catalogDetail;
  // 셀러샵 첫 화면은 자체 하단 여백(h-16)을 두므로 공통 pb-20 을 빼야 하단에 빈 공간이 남지 않는다.
  const shopHome = /^\/shop\/[^/]+$/.test(pathname);
  // 2026-12-02 K 라이브 박스: 구매 회원 마이페이지(/my, /my/…)는 다른 화면처럼 넓은 틀로.
  // 모바일 하단 메뉴는 그대로 두고, PC 오른쪽 세로 메뉴·라이브 버튼은 두지 않는다. (셀러샵 안의 /shop/…/my 는 해당 없음)
  const buyerMy = pathname === "/my" || pathname.startsWith("/my/");
  if (buyerMy)
    return (
      <HqShell config={config} business={business} hideLiveFab>
        <main className="sub-main hq-my" data-testid="hq-my-main">
          {children}
        </main>
        {myOutside}
      </HqShell>
    );
  if (!corporate)
    return (
      <div className="min-h-screen supports-[height:100dvh]:min-h-[100dvh]">
        <div
          data-shop={pathname.startsWith("/shop/") ? "true" : undefined}
          className="public-app-surface relative z-10 max-w-[var(--app-w)] mx-auto min-h-screen supports-[height:100dvh]:min-h-[100dvh] shadow-[0_0_40px_rgba(0,0,0,0.08)] lg:shadow-[0_0_0_1px_rgba(20,50,110,0.08),0_16px_56px_rgba(15,35,80,0.14)] pb-[env(safe-area-inset-bottom)]"
        >
          {legacyTop}
          <main className={shopHome || productDetail ? undefined : "pb-20"}>{children}</main>
          {!productDetail && legacyBottom}
        </div>
        {legacyOutside}
      </div>
    );
  return (
    <HqShell config={config} business={business} hideFooter={productDetail}>
      <main
        className={`sub-main hq-legacy ${discovery ? "hq-directory-main" : ""} ${pathname.startsWith("/support/") ? "hq-support" : ""}`}
      >
        {children}
      </main>
    </HqShell>
  );
}
