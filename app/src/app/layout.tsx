import { brandIcons, brandTone } from "@/lib/klivebox/brand";
import { mainConceptKey, parseMainConcept } from "@/lib/klivebox/mainConcept";
import { BrandProvider } from "@/components/shared/BrandProvider";
import type { Metadata, Viewport } from "next";
import { BackNavTracker } from "@/components/shared/BackLink";
import { Suspense } from "react";
import "./globals.css";
import "./season.css";
import { readSeason } from "@/lib/season";
import "./mobile-lists.css";
import MobileLists from "@/components/klivebox/MobileLists";
import "./brand-icons.css";
import "./brand-unify.css";
// 버튼 색 통일(연한 파랑·분홍) — brand-unify 뒤에 둔다 (2026-11-24)
import "./button-tone.css";
import Providers from "@/components/shared/Providers";
import NavigationProgress from "@/components/shared/NavigationProgress";
import { getFeatureFlags, getSettingsMap } from "@/lib/settings";
import AnalyticsBeacon from "@/components/shared/AnalyticsBeacon";
import { GA4_ID_KEY, GSC_VERIFICATION_KEY, cleanGa4Id, cleanGscCode } from "@/lib/analytics/settings";
import { platformShareSlogan, shareCard } from "@/lib/klivebox/shareMetadata";
import ThemeEffect from "@/components/shared/ThemeEffect";
import MiniLivePlayer from "@/components/live/MiniLivePlayer";

export const dynamic = "force-dynamic";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };
const defaultMetadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099"),
  title: { default: "K 라이브 박스 | 라이브 커머스와 공동구매 셀러 플랫폼", template: "%s | K 라이브 박스" },
  description: "라이브 방송과 셀러 전용 공동구매 몰을 한곳에서 운영하세요.",
  robots: { index: false, follow: false }
};

export async function generateMetadata():Promise<Metadata> {
  const settings = await getSettingsMap();
  const tone = brandTone(parseMainConcept(settings[mainConceptKey]));
  return {
    ...defaultMetadata,
    ...shareCard("K 라이브 박스", platformShareSlogan),
    icons: brandIcons(tone, settings["site.faviconUrl"]),
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const flags = await getFeatureFlags();
  const settings = await getSettingsMap();
  const gaId = cleanGa4Id(settings[GA4_ID_KEY]);
  return (
    <html lang="ko">
      <body className="min-h-screen">
        <BrandProvider tone={brandTone(parseMainConcept(settings[mainConceptKey]))}>
          <Providers flags={flags}>
            <MobileLists />
            {/* 뒤로 가기: 앱 안 이동 기록 (2026-11-25) */}
            <BackNavTracker />
            <Suspense fallback={null}>
              <NavigationProgress />
            </Suspense>
            {/* 방문 통계 수집 (관리자 > 통계) */}
            <Suspense fallback={null}>
              <AnalyticsBeacon gaId={gaId || undefined} />
            </Suspense>
            <ThemeEffect initial={readSeason(settings)}>{children}</ThemeEffect>
            {/* 방송 미니 플레이어: 시청 화면을 떠나도 사이트 안에서 작은 창으로 방송을 이어 본다(2026-12-20) */}
            <MiniLivePlayer />
          </Providers>
        </BrandProvider>
      </body>
    </html>
  );
}
