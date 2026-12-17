import PublicPageGate from "@/components/hq/PublicPageGate";
import { getHqSettings } from "@/lib/hq/settings";
import { cookies } from "next/headers";
import { Suspense } from "react";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import MobileNav from "@/components/layout/MobileNav";
import FloatingButtons from "@/components/shared/FloatingButtons";
import MainLiveFab from "@/components/shared/MainLiveFab";
import HideOnShop from "@/components/shared/HideOnShop";
import HideWhenEmbedded from "@/components/shared/HideWhenEmbedded";
import ShopChromeProvider from "@/components/shared/ShopChromeProvider";
import {
  ShopSubpageHeader,
  ShopSubpageBottomNav,
} from "@/components/shared/ShopSubpageChrome";
import {
  getFeatureFlags,
  getSocialLinks,
  getFooterSettings,
  getSideBackgroundId,
} from "@/lib/settings";
import { KLB_SHOP_COOKIE, parseShopCookie } from "@/lib/shopContext";
import SideBackground from "@/components/shared/SideBackground";

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [flags, socialLinks, footerSettings, sideBackgroundId] =
    await Promise.all([
      getFeatureFlags(),
      getSocialLinks(),
      getFooterSettings(),
      getSideBackgroundId(),
    ]);
  const { config } = await getHqSettings();
  const initialShop = parseShopCookie(cookies().get(KLB_SHOP_COOKIE)?.value);

  return (
    <ShopChromeProvider initialShop={initialShop}>
      <PublicPageGate
        config={config}
        business={footerSettings}
        legacyTop={
          <>
            <Suspense fallback={null}>
              <Header />
            </Suspense>
            <ShopSubpageHeader />
          </>
        }
        legacyBottom={
          <Footer
            flags={flags}
            socialLinks={socialLinks}
            footerSettings={footerSettings}
          />
        }
        myOutside={
          <Suspense fallback={null}>
            <MobileNav />
          </Suspense>
        }
        legacyOutside={
          <>
            <HideOnShop>
              <Suspense fallback={null}>
                <HideWhenEmbedded>
                  <FloatingButtons />
                  {/* 라이브 버튼(2026-11-23 폐쇄몰에서 본 사이트로 이동) */}
                  <MainLiveFab placement="legacy" />
                </HideWhenEmbedded>
              </Suspense>
            </HideOnShop>
            <Suspense fallback={null}>
              <MobileNav />
            </Suspense>
            <ShopSubpageBottomNav />
            <SideBackground imageId={sideBackgroundId} />
          </>
        }
      >
        {/* 화면 내용(children)은 한 번만 넘긴다. 두 군데로 넘기면 페이지 이동 때
            Next.js layout-router 오류(parallelRouterKey of null)가 난다. */}
        {children}
      </PublicPageGate>
    </ShopChromeProvider>
  );
}
