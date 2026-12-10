import type { Metadata, Viewport } from "next";
import { BackNavTracker } from "@/components/shared/BackLink";
import { Suspense } from "react";
import "./globals.css";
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

export const dynamic = "force-dynamic";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };
const defaultMetadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099"),
  title: { default: "K 라이브 박스 | 라이브 커머스와 공동구매 셀러 플랫폼", template: "%s | K 라이브 박스" },
  description: "라이브 방송과 셀러 전용 공동구매 분양몰을 한곳에서 운영하세요.",
  icons: { icon: "/klivebox/mark.svg?v=3", apple: "/apple-touch-icon.png?v=3" },
  robots: { index: false, follow: false }
};

export async function generateMetadata():Promise<Metadata> {
  const icon=(await getSettingsMap())["site.faviconUrl"];
  const metadata = { ...defaultMetadata, ...shareCard("K 라이브 박스", platformShareSlogan) };
  if (!icon || !/^\/uploads\/[a-zA-Z0-9_.%-]+\.(?:png|jpe?g|webp|ico)$/i.test(icon)) return metadata;
  return {...metadata,icons:{icon,apple:"/apple-touch-icon.png?v=3"}};
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const flags = await getFeatureFlags();
  const gaId = cleanGa4Id((await getSettingsMap())[GA4_ID_KEY]);
  return (
    <html lang="ko">
      <body className="min-h-screen">
        <Providers flags={flags}>
          <MobileLists />
          {/* 뒤로 가기: 앱 안 이동 기록 (2026-11-25) */}
          <BackNavTracker />
          <ThemeEffect flags={flags} />
          <Suspense fallback={null}>
            <NavigationProgress />
          </Suspense>
          {/* 방문 통계 수집 (관리자 > 통계) */}
          <Suspense fallback={null}>
            <AnalyticsBeacon gaId={gaId || undefined} />
          </Suspense>
          {children}
        </Providers>
      </body>
    </html>
  );
}
