// 방문 통계 — 외부 연동 설정 (나중에 붙일 GA4 · 구글 서치콘솔). 비어 있으면 아무 동작도 하지 않는다.
import { prisma } from "@/lib/prisma";

export const GA4_ID_KEY = "analytics.ga4MeasurementId";
export const GSC_VERIFICATION_KEY = "analytics.googleSiteVerification";

/** "G-XXXXXXX" 형식만 허용 */
export function cleanGa4Id(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim().toUpperCase();
  return /^G-[A-Z0-9]{4,20}$/.test(s) ? s : "";
}

/** 구글 서치콘솔 인증 코드. <meta ... content="코드" /> 를 통째로 붙여넣어도 코드만 꺼낸다 */
export function cleanGscCode(v: unknown): string {
  if (typeof v !== "string") return "";
  let s = v.trim();
  const m = s.match(/content\s*=\s*["']([^"']+)["']/i);
  if (m) s = m[1].trim();
  return /^[A-Za-z0-9_\-]{10,100}$/.test(s) ? s : "";
}

export async function getAnalyticsSettings(): Promise<{ ga4Id: string; gscCode: string }> {
  try {
    const rows = await prisma.setting.findMany({ where: { key: { in: [GA4_ID_KEY, GSC_VERIFICATION_KEY] } } });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return { ga4Id: cleanGa4Id(map[GA4_ID_KEY]), gscCode: cleanGscCode(map[GSC_VERIFICATION_KEY]) };
  } catch {
    return { ga4Id: "", gscCode: "" };
  }
}
