// Edge 미들웨어와 회원가입 처리에서 공유하는 셀러 추천 쿠키 규칙.
export const SELLER_REF_COOKIE = "klb_ref";
export const SELLER_REF_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7일

export const SELLER_REF_COOKIE_OPTIONS = {
  maxAge: SELLER_REF_COOKIE_MAX_AGE,
  path: "/",
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};

/** 셀러 slug 정합성 검사. */
export function isValidSellerSlug(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.length > 64) return false;
  return /^[a-z0-9][a-z0-9-_]*$/i.test(value);
}
