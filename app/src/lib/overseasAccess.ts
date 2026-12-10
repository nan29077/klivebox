/**
 * 해외 접속 판별.
 *
 * 국내 PG(시드페이)는 해외 IP 접속을 403 으로 막고, 국내 발급 카드만 받는다.
 * 해외에 있는 구매자가 "결제하기" 를 누르면 PG 도메인의 403 페이지만 보게 되므로
 * 그 전에 계좌이체 안내를 먼저 띄운다.
 *
 * 판별 근거 (있는 것부터 쓴다)
 *   1. CDN·프록시가 붙여 주는 국가 헤더 — 지금 운영 구성(EC2 + nginx)에는 없지만,
 *      CloudFront/Cloudflare 를 앞에 두면 코드 수정 없이 바로 정확해진다.
 *   2. 브라우저 시간대 — Asia/Seoul 이 아니면 해외로 본다.
 *      기기 시간대는 대개 자동으로 바뀌므로 해외 체류자는 거의 걸러진다.
 *
 * ★ 어느 쪽도 100% 는 아니다. 그래서 화면은 '차단' 이 아니라 '안내' 를 하고,
 *   한국 카드가 있는 사람은 그래도 카드결제를 시도할 수 있게 둔다.
 */

const COUNTRY_HEADERS = [
  "cf-ipcountry", // Cloudflare
  "cloudfront-viewer-country", // AWS CloudFront
  "x-vercel-ip-country", // Vercel
  "x-country-code", // nginx geoip 등 직접 붙이는 경우
];

/** 헤더에서 2자리 국가 코드를 찾는다. 없거나 알 수 없음("XX","T1")이면 null. */
export function countryFromHeaders(
  headers: { get(name: string): string | null } | null | undefined,
): string | null {
  if (!headers) return null;
  for (const name of COUNTRY_HEADERS) {
    const raw = String(headers.get(name) ?? "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(raw) && raw !== "XX" && raw !== "T1") return raw;
  }
  return null;
}

export const DOMESTIC_COUNTRY = "KR";
export const DOMESTIC_TIMEZONE = "Asia/Seoul";

export type OverseasBasis = "ip" | "timezone" | "unknown";

export interface OverseasJudgement {
  overseas: boolean;
  /** 무엇을 근거로 판단했는가 — 화면 문구·로그에 쓴다 */
  basis: OverseasBasis;
}

/**
 * 해외 접속인가.
 * 국가 헤더가 있으면 그것만 믿고(시간대는 보지 않는다), 없으면 시간대로 판단한다.
 * 둘 다 없으면 국내로 본다 — 모르는데 카드결제를 막으면 안 된다.
 */
export function judgeOverseas(input: {
  country?: string | null;
  timeZone?: string | null;
}): OverseasJudgement {
  const country = String(input.country ?? "").trim().toUpperCase();
  if (country) {
    return { overseas: country !== DOMESTIC_COUNTRY, basis: "ip" };
  }
  const tz = String(input.timeZone ?? "").trim();
  if (tz) {
    return { overseas: tz !== DOMESTIC_TIMEZONE, basis: "timezone" };
  }
  return { overseas: false, basis: "unknown" };
}

/** 브라우저의 시간대 (서버·구형 브라우저에서는 null) */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
