// 셀러 추천인(attribution) 캡처 미들웨어
//
// 다음 경로 진입 시 셀러 slug 을 쿠키(klb_ref)에 저장한다. (last-click, 7일)
//   - /shop/[slug]                   — 셀러 페이지 직접 진입
//   - /products/[id]?ref=<slug>      — 셀러 추천 링크로 제품 페이지 진입
//   - /auth/register?ref=<slug>      — 추천 링크가 회원가입으로 바로 보낸 경우
//
// 회원가입 클라이언트는 URL ref/code 가 없을 때 이 쿠키를 fallback 으로 사용.
// 백엔드 회원가입 API 도 동일 쿠키를 안전망으로 한 번 더 본다.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { mallShareOrigin } from "@/lib/mall/share";
import {
  SELLER_REF_COOKIE,
  SELLER_REF_COOKIE_OPTIONS,
  isValidSellerSlug,
} from "@/lib/referralCookie";
import { KLB_SHOP_COOKIE } from "@/lib/shopContext";
import { ENTRY_SELLER_COOKIE, ENTRY_SELLER_COOKIE_OPTIONS, entryFromLiveCode, entryFromRoomId, entryFromSlug } from "@/lib/entrySellerCookie";

const SHOP_PATH = /^\/shop\/([^\/?#]+)$/;
const PRODUCT_PATH = /^\/products\/[^\/?#]+/;
const REGISTER_PATH = /^\/auth\/register/;
const LIVE_PATH = /^\/live\/([^\/?#]+)$/;

// ───── 2026-12-08 2차: 파트너·에이전시 채널 방송실 세션 잠그기 ─────
// 방송실(채널 방송 전용 숨은 셀러 계정)에 들어온 세션은 메뉴에 있는 화면만 연다. 주소를 직접 쳐도 다른 셀러 화면은 열리지 않는다.
//   - 모든 방송실: 라이브 커머스·주문 관리·게임 관리(방송 중 게임 진행)
//   - 방송실 1(채널 스튜디오): + 샵 관리·숏폼 스튜디오·알림톡 관리
// 화면은 (dashboard)/layout 이 한 번 더 확인한다(x-klb-pathname). 저장하는 API 는 아래 목록을 막는다.
const CH_PAGES_ALL = ["/seller/live", "/seller/orders", "/seller/games"];
const CH_PAGES_STUDIO = ["/seller/shop", "/seller/shortform", "/seller/alimtalk"];
const CH_API_DENY_ALL = [
  "/api/seller/settings", "/api/seller/bank-account", "/api/seller/business-info", "/api/seller/payment-methods", "/api/seller/payouts",
  "/api/seller/direct-products", "/api/seller/products", "/api/seller/mall", "/api/seller/mentees", "/api/seller/mentee-referral",
  "/api/seller/referral", "/api/seller/mo-number", "/api/seller/mo-messages", "/api/seller/mt", "/api/seller/shipping-settings",
  "/api/auth/change-password",
];
const CH_API_DENY_ROOMS = [
  "/api/seller/shop", "/api/seller/shop-expose", "/api/seller/shop-exposure", "/api/seller/shop-features", "/api/seller/shop-mode",
  "/api/seller/shop-products", "/api/seller/cart-discount", "/api/seller/chatbot", "/api/seller/live-site-settings", "/api/seller/facebook",
  "/api/seller/alimtalk", "/api/seller/reviews", "/api/shortform/studio",
];
const under = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + "/"));

async function channelSession(req: NextRequest): Promise<{ slotNo: number } | null> {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || !req.cookies.getAll().some((c) => c.name.startsWith("klivebox.session"))) return null;
  for (const secureCookie of [true, false]) {
    try {
      const t: any = await getToken({ req, secret, secureCookie, cookieName: "klivebox.session", salt: "klivebox.session" });
      if (t) return t.channelBack ? { slotNo: Number(t.channelSlotNo) || 0 } : null;
    } catch {
      /* 다른 쿠키 이름으로 한 번 더 */
    }
  }
  return null;
}

// Next.js의 req.url은 터널 뒤에서 내부 서버 주소가 된다. 외부 요청의 호스트와 HTTPS를 유지한다.
function requestOrigin(req: NextRequest) {
  const host = req.headers.get("host");
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const tunnel = [host, forwarded].find(value => value && /^[a-z0-9-]+\.trycloudflare\.com$/i.test(value));
  return mallShareOrigin({
    host, forwardedHost: tunnel || forwarded,
    forwardedProto: tunnel ? "https" : req.headers.get("x-forwarded-proto"),
    configuredUrl: process.env.NEXT_PUBLIC_APP_URL,
    production: process.env.NODE_ENV === "production",
  });
}

export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  if (pathname === "/group-studio" || pathname === "/group-seller" || pathname.startsWith("/group-seller/")) {
    const headers = new Headers(req.headers);
    headers.set("x-klb-pathname", pathname);
    return NextResponse.next({ request: { headers } });
  }

  // 비로그인 시청 링크 → 대문 로그인(2026-12-16, 인수인계 B11). 로그인 쿠키가 아예 없으면 화면을 그리기 전에 바로 보낸다.
  // 쿠키가 있어도 만료된 경우는 시청 화면 layout 이 한 번 더 확인한다.
  const watchMatch = pathname.match(/^\/live\/([^\/?#]+)\/watch$/);
  if (watchMatch && !req.cookies.getAll().some((c) => c.name.includes("klivebox.session"))) {
    // 프록시 뒤에서도 공유한 공개 주소에서 대문 카드와 로그인 안내를 읽는다.
    const origin = requestOrigin(req);
    const url = new URL(`/live/${watchMatch[1]}?login=watch`, origin);
    return NextResponse.redirect(url, 307);
  }

  const isSellerPage = pathname === "/seller" || pathname.startsWith("/seller/");
  if (isSellerPage || pathname.startsWith("/api/seller/") || pathname.startsWith("/api/shortform/studio") || pathname === "/api/auth/change-password") {
    const ch = await channelSession(req);
    if (ch) {
      const studio = ch.slotNo === 1;
      if (isSellerPage) {
        const ok = under(pathname, CH_PAGES_ALL) || (studio && under(pathname, CH_PAGES_STUDIO));
        if (!ok) return NextResponse.redirect(new URL(studio ? "/seller/shop" : "/seller/live", requestOrigin(req)));
      } else if (req.method !== "GET" && req.method !== "HEAD") {
        if (under(pathname, CH_API_DENY_ALL) || (!studio && under(pathname, CH_API_DENY_ROOMS))) {
          return NextResponse.json({ error: studio ? "채널 스튜디오에서는 바꿀 수 없는 설정이에요." : "채널 공통 설정은 채널 스튜디오(방송실 1)에서 바꿔요." }, { status: 403 });
        }
      }
    }
    if (isSellerPage) {
      const headers = new Headers(req.headers);
      headers.set("x-klb-pathname", pathname);
      return NextResponse.next({ request: { headers } });
    }
    return NextResponse.next();
  }

  const res = NextResponse.next();

  let capturedSlug: string | null = null;

  // 1) /shop/[slug] - 셀러 페이지 직접 진입
  const shopMatch = pathname.match(SHOP_PATH);
  if (shopMatch && isValidSellerSlug(shopMatch[1])) {
    capturedSlug = shopMatch[1];
  }

  // 2) /products/[id]?ref=<slug>
  if (!capturedSlug && PRODUCT_PATH.test(pathname)) {
    const ref = searchParams.get("ref");
    if (ref && isValidSellerSlug(ref)) capturedSlug = ref;
  }

  // 3) /auth/register?ref=<slug>
  if (!capturedSlug && REGISTER_PATH.test(pathname)) {
    const ref = searchParams.get("ref");
    if (ref && isValidSellerSlug(ref)) capturedSlug = ref;
  }

  if (capturedSlug) {
    res.cookies.set({
      name: SELLER_REF_COOKIE,
      value: capturedSlug,
      ...SELLER_REF_COOKIE_OPTIONS,
    });
  }

  // 2026-12-15 셀러 링크로 들어온 셀러 기억(lib/entrySellerCookie) — 메인 셀러가 없는 구매자가 로그인·가입하면
  // 셀러 선택 없이 이 셀러로 자동 구독한다. 라이브 방송 링크(/live/방송코드)와 대문 추천 링크(/?ref=셀러주소)도 포함.
  const liveMatch = pathname.match(LIVE_PATH);
  const roomMatch = pathname.match(/^\/live-room\/([^/]+)(?:\/watch)?$/);
  const homeRef = pathname === "/" ? searchParams.get("ref") : null;
  const entry = roomMatch ? entryFromRoomId(roomMatch[1]) : liveMatch
    ? entryFromLiveCode(liveMatch[1])
    : entryFromSlug(capturedSlug ?? (homeRef && isValidSellerSlug(homeRef) ? homeRef : null));
  if (entry) {
    res.cookies.set({ name: ENTRY_SELLER_COOKIE, value: entry, ...ENTRY_SELLER_COOKIE_OPTIONS });
  }

  // 홈·내픽·라이브·콘텐츠 진입 시 셀러샵 컨텍스트 쿠키를 서버측에서 즉시 삭제
  // → initialShop 이 null 로 전달되어 ShopSubpageBottomNav flash 원천 차단
  if (pathname === "/" || pathname === "/my" || pathname === "/my/seller" || pathname === "/live" || pathname.startsWith("/content")) {
    res.cookies.set({ name: KLB_SHOP_COOKIE, value: "", path: "/", maxAge: 0, sameSite: "lax" });
  }

  return res;
}

export const config = {
  // 정적 자산/이미지 등은 제외. Next 권장 매처에 추천 경로만 포함.
  //  2026-12-08 2차: 셀러 화면·셀러 API 는 채널 방송실 세션 잠그기용
  matcher: ["/group-studio", "/group-seller/:path*", "/", "/my", "/my/seller", "/live", "/live/:path*", "/live-room/:path*", "/shop/:path*", "/products/:path*", "/auth/register", "/content/:path*", "/seller/:path*", "/api/seller/:path*", "/api/shortform/studio/:path*", "/api/auth/change-password"],
};
