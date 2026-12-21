// 셀러 링크로 들어온 구매자의 '들어온 셀러' 쿠키 (2026-12-15, K 라이브 박스)
//  - 셀러 링크(/live/방송코드 · /shop/셀러주소 · ?ref=셀러주소)로 들어오면 그 셀러를 기억한다(마지막 링크 기준, 하루).
//  - 메인 셀러가 없는 구매자가 로그인·회원가입하면 셀러 선택 화면 없이 이 셀러로 자동 구독한다(/welcome).
//  - 미들웨어(edge)에서도 쓰므로 다른 모듈을 import 하지 않는다.
export const ENTRY_SELLER_COOKIE = "klb_entry_seller";
export const ENTRY_SELLER_COOKIE_OPTIONS = {
  maxAge: 60 * 60 * 24,
  path: "/",
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};
const SLUG = /^[a-z0-9][a-z0-9-_]{0,63}$/i;
const CODE = /^[a-z0-9_-]{1,40}$/i;

/** 쿠키 값: 셀러 주소(slug) 또는 "live:방송코드" */
export function entryFromSlug(slug: string | null | undefined): string | null {
  return slug && SLUG.test(slug) ? slug : null;
}
export function entryFromLiveCode(code: string | null | undefined): string | null {
  return code && CODE.test(code) ? `live:${code}` : null;
}
export function entryFromRoomId(id: string): string | null {
  return SLUG.test(id) ? `room:${id}` : null;
}
export function parseEntrySeller(value: string | null | undefined): { kind: "slug"; slug: string } | { kind: "live"; code: string } | { kind: "room"; id: string } | null {
  if (!value) return null;
  if (value.startsWith("room:")) {
    const id = value.slice(5);
    return SLUG.test(id) ? { kind: "room", id } : null;
  }
  if (value.startsWith("live:")) {
    const code = value.slice(5);
    return CODE.test(code) ? { kind: "live", code } : null;
  }
  return SLUG.test(value) ? { kind: "slug", slug: value } : null;
}
