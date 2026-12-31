import { cleanChannelUrl } from "@/lib/inquirySource";

/** 주소를 담는 칸(varchar 191) 길이 */
const LINK_MAX = 191;

/**
 * 셀러가 적은 바깥 주소 정리(2026-12-31).
 *  - "instagram.com/abc"처럼 https:// 를 빼고 적으면 붙여 준다(그대로 두면 우리 사이트 안의 없는 페이지로 열린다).
 *  - 웹 주소가 아닌 값(javascript: 등)은 구매자 화면에서 실행될 수 있어 버린다.
 * internal: "/shop/..." 처럼 우리 사이트 안의 주소도 받는다.
 */
export function webHref(value: unknown, internal = false): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (internal && /^\/(?![/\\])[^\s<>"'`\\]*$/.test(s)) return s;
  return cleanChannelUrl(s);
}

/** 저장할 때 쓴다. 빈 값은 null, 주소가 아니거나 너무 길면 undefined */
export function parseWebLink(value: unknown, internal = false): string | null | undefined {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  const href = webHref(value, internal);
  return href && href.length <= LINK_MAX ? href : undefined;
}

export const webLinkError = (label: string) => `${label} 주소를 확인해 주세요. https:// 로 시작하는 주소를 넣어 주세요.`;

export const SOCIAL_LINK_LABELS = {
  instagramUrl: "인스타그램", youtubeUrl: "유튜브", tiktokUrl: "틱톡", facebookUrl: "페이스북", twitterUrl: "X(트위터)",
} as const;

/** 보낸 칸만 골라 정리한다. 잘못된 칸이 있으면 error */
export function parseSocialLinks(body: Record<string, unknown>): { data: Record<string, string | null>; error?: string } {
  const data: Record<string, string | null> = {};
  for (const [key, label] of Object.entries(SOCIAL_LINK_LABELS)) {
    if (body[key] === undefined) continue;
    const link = parseWebLink(body[key]);
    if (link === undefined) return { data, error: webLinkError(label) };
    data[key] = link;
  }
  return { data };
}
