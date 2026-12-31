/** 프로필 사진으로 저장할 수 있는 주소인가 — 우리 사이트 경로 또는 https 이미지 주소(DB 칸 191자) */
export function isAvatarUrl(v: unknown): v is string {
  return typeof v === "string" && v.length <= 191 && (/^\/(?!\/)\S+$/.test(v) || /^https?:\/\/\S+$/i.test(v));
}
