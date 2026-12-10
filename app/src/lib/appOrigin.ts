/** 공유·결제 콜백에 사용할 K 라이브 박스 주소. */
export function getAppOrigin(request: Request): string {
  return process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || new URL(request.url).origin;
}
