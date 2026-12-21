// 방문 통계 — 유입 경로 / 도착 페이지 / 기기 분류 (순수 함수, DB·브라우저 의존 없음)
//
// 브라우저가 알려주는 "직전 페이지 주소(referrer)" 와 접속 정보(User-Agent)만으로 판단한다.
// 네이버·구글 등에서 승인받을 것은 없다. 검색어는 브라우저가 넘기지 않으므로 여기서 알 수 없다.

export const SOURCE_LABELS = {
  NAVER_SEARCH: "네이버 검색",
  NAVER_BLOG: "네이버 블로그",
  NAVER_CAFE: "네이버 카페",
  NAVER_ETC: "네이버(기타·앱)",
  GOOGLE: "구글",
  DAUM: "다음",
  BING: "빙",
  KAKAOTALK: "카카오톡",
  INSTAGRAM: "인스타그램",
  YOUTUBE: "유튜브",
  FACEBOOK: "페이스북",
  THREADS: "스레드",
  SMS: "문자(주문서 링크)",
  CAMPAIGN: "캠페인 링크",
  OTHER_SITE: "기타 사이트",
  DIRECT: "직접 방문",
} as const;
export type SourceCode = keyof typeof SOURCE_LABELS;

export const PAGE_TYPE_LABELS = {
  MAIN: "K LIVE BOX 메인",
  SHOP: "셀러샵",
  ORDER_FORM: "셀러샵 주문서",
  PRODUCT: "상품",
  LIVE: "라이브",
  CONTENT: "콘텐츠",
  SIGNUP: "가입·입점",
  OTHER: "기타 페이지",
} as const;
export type PageType = keyof typeof PAGE_TYPE_LABELS;

export const DEVICE_LABELS = { MOBILE: "휴대폰", TABLET: "태블릿", PC: "PC" } as const;
export type DeviceType = keyof typeof DEVICE_LABELS;

export const IN_APP_LABELS: Record<string, string> = {
  KAKAOTALK: "카카오톡 앱",
  INSTAGRAM: "인스타그램 앱",
  FACEBOOK: "페이스북 앱",
  NAVER: "네이버 앱",
  DAUM: "다음 앱",
  LINE: "라인 앱",
  NONE: "일반 브라우저",
};

/** 우리 사이트 주소 (여기서 넘어온 건 외부 유입이 아님) */
export const OWN_HOSTS = ["klivebox.example", "www.klivebox.example", "localhost", "127.0.0.1"];

/** 통계에서 빼는 경로 (관리 화면·내부 도구). 앞부분이 "경로 단위"로 같을 때만 제외 → /seller-apply 는 기록됨 */
const EXCLUDED_PREFIXES = [
  "/admin", "/seller", "/brand", "/middle", "/node",
  "/api", "/overlay", "/game", "/impersonate", "/payment-test",
  "/auth/login", "/auth/reset-password", "/_next",
];

export function isExcludedPath(path: string): boolean {
  const p = (path || "/").split("?")[0];
  return EXCLUDED_PREFIXES.some((x) => p === x || p.startsWith(x + "/"));
}

const BOT_RE =
  /\bbot\b|bot\/|bot;|crawl|spider|slurp|yeti|daumoa|bingpreview|facebookexternalhit|kakaotalk-scrap|meta-externalagent|headless|lighthouse|pagespeed|python-|curl\/|wget|axios|node-fetch|go-http-client|okhttp|java\/|scrapy|preview|monitor|uptime|\+https?:\/\//i;

export function isBot(ua: string | null | undefined): boolean {
  if (!ua || ua.length < 20) return true; // 정상 브라우저는 UA 가 비어 있지 않다
  return BOT_RE.test(ua);
}

export function parseDevice(ua: string | null | undefined): { device: DeviceType; inApp: string | null } {
  const s = ua || "";
  let device: DeviceType = "PC";
  if (/iPad|Tablet|PlayBook|Silk/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s))) device = "TABLET";
  else if (/Mobi|iPhone|iPod|Android/i.test(s)) device = "MOBILE";

  let inApp: string | null = null;
  if (/KAKAOTALK/i.test(s)) inApp = "KAKAOTALK";
  else if (/Instagram/i.test(s)) inApp = "INSTAGRAM";
  else if (/FBAN|FBAV|FB_IAB/i.test(s)) inApp = "FACEBOOK";
  else if (/NAVER\(inapp|NAVER\//i.test(s)) inApp = "NAVER";
  else if (/DaumApps/i.test(s)) inApp = "DAUM";
  else if (/\bLine\//i.test(s)) inApp = "LINE";
  return { device, inApp };
}

function safeHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    // 안드로이드 앱에서 넘어오면 android-app://com.google.android.googlequicksearchbox 형태
    if (url.startsWith("android-app://")) return url.slice("android-app://".length).split("/")[0].toLowerCase() || null;
    return new URL(url).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/**
 * 간편로그인·결제창 주소. 여기서 돌아온 건 "새로 들어온 방문"이 아니라 같은 방문의 연장이므로
 * 우리 사이트 안에서 이동한 것처럼 취급한다. (카카오 로그인 후 돌아온 방문이 "카카오톡 유입"으로 잡히지 않게)
 */
const PASS_THROUGH_HOSTS = [
  "kauth.kakao.com", "accounts.kakao.com", "logins.daum.net",
  "nid.naver.com",
  "accounts.google.com", "appleid.apple.com",
];
const PASS_THROUGH_SUFFIXES = ["seedpayments.co.kr", "smartropay.co.kr", "ongi.site"];

export function isOwnHost(host: string | null): boolean {
  if (!host) return false;
  if (OWN_HOSTS.includes(host) || host.endsWith(".klivebox.example")) return true;
  if (PASS_THROUGH_HOSTS.includes(host)) return true;
  return PASS_THROUGH_SUFFIXES.some((x) => host === x || host.endsWith("." + x));
}

/** referrer 주소에서 쿼리(검색어 등)를 뗀 값. 저장용 */
export function cleanReferrerUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).slice(0, 500);
  } catch {
    return url.startsWith("android-app://") ? url.slice(0, 500) : null;
  }
}

/** utm_source / from 값을 유입 코드로. 모르는 값이면 CAMPAIGN */
function sourceFromTag(tag: string): SourceCode {
  const t = tag.toLowerCase();
  if (t === "sms" || t === "mms" || t === "lms" || t === "mt") return "SMS";
  if (t.includes("kakao")) return "KAKAOTALK";
  if (t.includes("insta")) return "INSTAGRAM";
  if (t.includes("youtube") || t === "yt") return "YOUTUBE";
  if (t.includes("facebook") || t === "fb") return "FACEBOOK";
  if (t.includes("threads")) return "THREADS";
  if (t.includes("blog")) return "NAVER_BLOG";
  if (t.includes("cafe")) return "NAVER_CAFE";
  if (t.includes("naver")) return "NAVER_ETC";
  if (t.includes("google")) return "GOOGLE";
  if (t.includes("daum")) return "DAUM";
  return "CAMPAIGN";
}

export function sourceFromHost(host: string): SourceCode {
  const h = host.replace(/^www\./, "");
  if (h === "search.naver.com" || h === "m.search.naver.com") return "NAVER_SEARCH";
  if (h === "blog.naver.com" || h === "m.blog.naver.com") return "NAVER_BLOG";
  if (h === "cafe.naver.com" || h === "m.cafe.naver.com") return "NAVER_CAFE";
  if (h === "naver.com" || h.endsWith(".naver.com") || h === "naver.me" || h.startsWith("com.nhn.android")) return "NAVER_ETC";
  if (/(^|\.)google\.[a-z.]+$/.test(h) || h.startsWith("com.google.android")) return "GOOGLE";
  if (h === "daum.net" || h.endsWith(".daum.net")) return "DAUM";
  if (h === "bing.com" || h.endsWith(".bing.com")) return "BING";
  if (h.endsWith("kakao.com") || h.startsWith("com.kakao")) return "KAKAOTALK";
  if (h.endsWith("instagram.com")) return "INSTAGRAM";
  if (h.endsWith("youtube.com") || h === "youtu.be") return "YOUTUBE";
  if (h.endsWith("facebook.com") || h === "fb.me") return "FACEBOOK";
  if (h.endsWith("threads.net") || h.endsWith("threads.com")) return "THREADS";
  return "OTHER_SITE";
}

export interface SourceInput {
  referrer?: string | null;
  utmSource?: string | null;
  from?: string | null; // K LIVE BOX 자체 채널 태그 (?from=sms 등)
  inApp?: string | null;
}

/**
 * 유입 경로 판정. 우선순위:
 *   1) 링크에 붙은 태그 (?from= / ?utm_source=)
 *   2) 직전 페이지 주소 (외부 사이트일 때)
 *   3) 앱 안 브라우저 (카톡·인스타는 직전 주소를 안 넘기는 경우가 많음)
 *   4) 직접 방문
 */
export function classifySource(input: SourceInput): { source: SourceCode; referrerHost: string | null } {
  const host = safeHost(input.referrer);
  const external = host && !isOwnHost(host) ? host : null;
  const tag = (input.from || input.utmSource || "").trim();
  if (tag) return { source: sourceFromTag(tag), referrerHost: external };
  if (external) return { source: sourceFromHost(external), referrerHost: external };
  switch (input.inApp) {
    case "KAKAOTALK": return { source: "KAKAOTALK", referrerHost: null };
    case "INSTAGRAM": return { source: "INSTAGRAM", referrerHost: null };
    case "FACEBOOK": return { source: "FACEBOOK", referrerHost: null };
    case "NAVER": return { source: "NAVER_ETC", referrerHost: null };
    case "DAUM": return { source: "DAUM", referrerHost: null };
  }
  return { source: "DIRECT", referrerHost: null };
}

/** 외부 사이트에서 새로 들어온 것인지 (같은 방문 중이라도 새 방문으로 끊는 기준) */
export function externalHostOf(referrer: string | null | undefined): string | null {
  const host = safeHost(referrer);
  return host && !isOwnHost(host) ? host : null;
}

const SLUG_OK = /^[A-Za-z0-9가-힣_.\-]{1,100}$/;

function decodeSeg(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** 경로 → 페이지 종류 + 셀러샵 slug */
export function classifyPage(path: string, query?: URLSearchParams | null): { pageType: PageType; shopSlug: string | null } {
  const p = (path || "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (p === "/") return { pageType: "MAIN", shopSlug: null };
  const seg = p.split("/").filter(Boolean);
  if (seg[0] === "shop" && seg[1]) {
    const slug = decodeSeg(seg[1]);
    const shopSlug = SLUG_OK.test(slug) ? slug : null;
    return { pageType: seg[2] === "order" ? "ORDER_FORM" : "SHOP", shopSlug };
  }
  if (seg[0] === "o" && seg[1]) {
    const slug = decodeSeg(seg[1]);
    return { pageType: "ORDER_FORM", shopSlug: SLUG_OK.test(slug) ? slug : null };
  }
  if (seg[0] === "products") {
    const ref = query?.get("ref");
    return { pageType: "PRODUCT", shopSlug: ref && SLUG_OK.test(ref) ? ref : null };
  }
  if (seg[0] === "live" || seg[0] === "live-code" || seg[0] === "live-room") return { pageType: "LIVE", shopSlug: null };
  if (seg[0] === "content") return { pageType: "CONTENT", shopSlug: null };
  if ((seg[0] === "auth" && seg[1] === "register") || seg[0] === "become-seller" || seg[0] === "seller-apply") {
    return { pageType: "SIGNUP", shopSlug: null };
  }
  return { pageType: "OTHER", shopSlug: null };
}

/** 저장할 경로: 쿼리 제거, 길이 제한 */
export function cleanPath(path: string): string {
  const p = (path || "/").split("?")[0].split("#")[0] || "/";
  return (p.startsWith("/") ? p : "/" + p).slice(0, 500);
}

/** 태그 값 정리 */
export function cleanTag(v: unknown, max = 100): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, max);
  return s ? s : null;
}

// ─── 한국 시간 날짜 계산 ───
const KST_MS = 9 * 60 * 60 * 1000;
/** Date → 한국 날짜 "YYYY-MM-DD" */
export function kstDay(d: Date = new Date()): string {
  return new Date(d.getTime() + KST_MS).toISOString().slice(0, 10);
}
/** 한국 날짜 하루의 시작·끝 (UTC Date) */
export function kstDayRange(day: string): { start: Date; end: Date } {
  const [y, m, dd] = day.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, dd) - KST_MS);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}
export function addDays(day: string, n: number): string {
  const [y, m, dd] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
}
export function isDayString(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}
