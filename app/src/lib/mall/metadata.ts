import "server-only";
import { headers } from "next/headers";
import { buildMallShareMetadata } from "./share";
export function getMallShareMetadata() {
  let host: string | null = null,
    forwardedHost: string | null = null,
    forwardedProto: string | null = null;
  try {
    const h = headers();
    host = h.get("host");
    forwardedHost = h.get("x-forwarded-host");
    forwardedProto = h.get("x-forwarded-proto");
  } catch {
    /* 빌드·도구 실행에서는 설정된 운영 주소를 사용한다. */
  }
  return buildMallShareMetadata({
    host,
    forwardedHost,
    forwardedProto,
    configuredUrl:
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.AUTH_URL ||
      process.env.NEXTAUTH_URL,
    production: process.env.NODE_ENV === "production",
  });
}
