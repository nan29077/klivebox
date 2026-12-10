// 어디서 로그인했는지 표시 (2026-11-23, 2026-11-24 보완)
// - 몰(K 브랜드몰) 로그인 화면에서 로그인 → "1": 관리 화면의 로고·"메인으로"·로그아웃이 모두 폐쇄몰로
// - 본 사이트(K 라이브 박스) 로그인 화면에서 로그인 → "0": 모두 본 사이트 메인으로
//   (본 사이트에서 로그인한 뒤 폐쇄몰을 둘러봐도 바뀌지 않는다 — 로그인한 곳 기준)
// - 표시가 없으면(예전 로그인) 계정 유형으로 정한다(폐쇄몰 전용 계정은 폐쇄몰). 값은 "0"/"1" 뿐, 개인정보 없음
export const MALL_CTX_COOKIE = "mall_ctx";
export function markMallContext() {
  try {
    document.cookie = `${MALL_CTX_COOKIE}=1; path=/; max-age=2592000; samesite=lax`;
  } catch {}
}
/** 본 사이트에서 로그인했다는 표시 */
export function markMainContext() {
  try {
    document.cookie = `${MALL_CTX_COOKIE}=0; path=/; max-age=2592000; samesite=lax`;
  } catch {}
}
export function clearMallContext() {
  try {
    document.cookie = `${MALL_CTX_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch {}
}
