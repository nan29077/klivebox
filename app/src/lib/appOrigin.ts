/** 공유·결제 콜백에 사용할 K 라이브 박스 주소. */
export function getAppOrigin(request: Request): string {
  return process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || new URL(request.url).origin;
}

/** 사용자가 지금 접속한 주소(Host 헤더 기준). 같은 주소로 돌려보내야 로그인 쿠키가 유지된다. */
export function getRequestOrigin(request: Request): string {
  const h = request.headers;
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host");
  if (!host) return getAppOrigin(request);
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(request.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}
