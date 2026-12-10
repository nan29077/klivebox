import type { Metadata } from "next";
export const MALL_SHARE_TITLE = "K 브랜드몰 | 취향이 모이는 작은 쇼룸";
export const MALL_SHARE_DESCRIPTION =
  "뷰티부터 일상까지, 본사가 고른 상품과 초대받은 회원가를 만나 보세요.";
export const MALL_SHARE_IMAGE = "/klivebox/site-imagery/brand-share.jpg";
export const MALL_SHARE_ALT = "작은 소품과 쇼핑백이 놓인 K 브랜드몰 미니어처 쇼룸";
type ShareOrigin = {
  host?: string | null;
  forwardedHost?: string | null;
  forwardedProto?: string | null;
  configuredUrl?: string | null;
  production?: boolean;
};
const isLocalHost = (host: string) =>
  /^(localhost|127(?:\.[0-9]+){3}|\[::1\])$/i.test(host);
function configuredOrigin(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && isLocalHost(url.hostname))
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}
/** 공유하는 주소의 이미지 URL을 만든다. 미리보기 터널과 분리 운영 도메인을 모두 지원한다. */
export function mallShareOrigin(options: ShareOrigin = {}) {
  const configured = configuredOrigin(options.configuredUrl);
  if (
    options.production &&
    configured &&
    !isLocalHost(new URL(configured).hostname)
  )
    return configured;
  for (const raw of [options.forwardedHost, options.host]) {
    const host = raw?.split(",")[0].trim();
    if (!host || !/^[a-zA-Z0-9.:[\]-]+$/.test(host)) continue;
    try {
      const probe = new URL("https://" + host);
      if (!probe.hostname) continue;
      const proto = options.forwardedProto?.split(",")[0].trim();
      const scheme =
        isLocalHost(probe.hostname) || (!options.production && proto === "http")
          ? "http"
          : "https";
      return new URL(scheme + "://" + host).origin;
    } catch {}
  }
  return configured ?? (process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099");
}
export function buildMallShareMetadata(options: ShareOrigin = {}): Metadata {
  const base = new URL(mallShareOrigin(options));
  const image = new URL(MALL_SHARE_IMAGE, base);
  return {
    metadataBase: base,
    title: { absolute: MALL_SHARE_TITLE },
    description: MALL_SHARE_DESCRIPTION,
    // 부모의 사이트 홈 canonical을 물려받아 초대·상품 링크가 홈으로 묶이는 일을 막는다.
    alternates: { canonical: null },
    openGraph: {
      type: "website",
      locale: "ko_KR",
      siteName: "K 브랜드몰",
      title: MALL_SHARE_TITLE,
      description: MALL_SHARE_DESCRIPTION,
      // og:url은 홈 주소로 고정하지 않는다. 실제 공유한 코드·상품·검색 링크를 유지한다.
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          type: "image/jpeg",
          alt: MALL_SHARE_ALT,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: MALL_SHARE_TITLE,
      description: MALL_SHARE_DESCRIPTION,
      images: [{ url: image, alt: MALL_SHARE_ALT }],
    },
    robots: {
      index: false,
      follow: false,
      googleBot: { index: false, follow: false },
    },
  };
}
