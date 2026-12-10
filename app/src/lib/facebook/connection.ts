import "server-only";
// 셀러 Facebook 페이지 연결 정보 (2026-11-30)
//  - SERVICE: 서비스 공용 Meta 앱(서버 환경설정 FACEBOOK_APP_ID·FACEBOOK_APP_SECRET). 권한 심사를 통과하면 모든 셀러가 버튼 한 번으로 연결.
//  - OWN: 셀러가 직접 만든 Meta 앱(앱 ID·비밀 키 입력). 심사 전에도 셀러 본인 페이지에 쓸 수 있다.
//  - 표(facebook_connections)가 아직 없는 DB 에서도 앱이 멈추지 않도록 모든 조회는 실패하면 '연결 안 됨'으로 처리한다.
import { prisma } from "@/lib/prisma";
import { getAppBaseUrl } from "@/lib/appUrl";
import { decryptSecret, encryptSecret } from "@/lib/totp";
import { isMissingDbColumnError } from "@/lib/prismaErrors";

const env = (k: string) => (process.env[k] || "").trim();
const db = prisma as any;

export type FbMode = "SERVICE" | "OWN";

export function fbServiceApp(): { appId: string; appSecret: string } | null {
  const appId = env("FACEBOOK_APP_ID");
  const appSecret = env("FACEBOOK_APP_SECRET");
  return appId && appSecret ? { appId, appSecret } : null;
}

export function facebookRedirectUri() {
  return `${getAppBaseUrl()}/api/auth/facebook/callback`;
}

export const enc = (v: string) => encryptSecret(v);
export const dec = (v: string | null | undefined) => (v ? decryptSecret(v) : null);

export type FbConnectionRow = {
  sellerId: string;
  mode: string;
  ownAppId: string | null;
  ownAppSecret: string | null;
  userToken: string | null;
  userTokenExp: Date | null;
  pageId: string | null;
  pageName: string | null;
  pageToken: string | null;
  maskName: boolean;
  botSend: boolean;
  connectedAt: Date | null;
};

/** 표가 준비됐는지 */
export async function facebookTablesReady(): Promise<boolean> {
  try {
    await db.facebookConnection.findFirst({ select: { sellerId: true } });
    return true;
  } catch {
    return false;
  }
}

export async function getFbConnection(sellerId: string): Promise<FbConnectionRow | null> {
  try {
    return (await db.facebookConnection.findUnique({ where: { sellerId } })) as FbConnectionRow | null;
  } catch (e) {
    if (!isMissingDbColumnError(e)) console.error("[facebook] 연결 정보 조회 오류:", (e as Error)?.message);
    return null;
  }
}

export async function saveFbConnection(sellerId: string, data: Partial<Omit<FbConnectionRow, "sellerId">>) {
  return db.facebookConnection.upsert({ where: { sellerId }, update: data, create: { sellerId, ...data } });
}

/** 연결 방식에 맞는 Meta 앱 정보 */
export function appCredsFor(conn: Pick<FbConnectionRow, "mode" | "ownAppId" | "ownAppSecret"> | null, mode?: FbMode) {
  const m = mode || ((conn?.mode as FbMode) === "OWN" ? "OWN" : "SERVICE");
  if (m === "OWN") {
    const secret = dec(conn?.ownAppSecret);
    return conn?.ownAppId && secret ? { appId: conn.ownAppId, appSecret: secret, mode: m } : null;
  }
  const s = fbServiceApp();
  return s ? { ...s, mode: m } : null;
}

/** 연결된 페이지와 페이지 토큰(복호화) */
export async function pageAccessOf(sellerId: string): Promise<{ pageId: string; token: string; conn: FbConnectionRow } | null> {
  const conn = await getFbConnection(sellerId);
  const token = dec(conn?.pageToken);
  if (!conn?.pageId || !token) return null;
  return { pageId: conn.pageId, token, conn };
}

/** 셀러 화면에 보여 줄 연결 상태(비밀 값은 빼고) */
export async function facebookStatus(sellerId: string) {
  const tableReady = await facebookTablesReady();
  const conn = tableReady ? await getFbConnection(sellerId) : null;
  const mode: FbMode = conn?.mode === "OWN" ? "OWN" : "SERVICE";
  const serviceReady = !!fbServiceApp();
  const ownReady = !!(conn?.ownAppId && conn?.ownAppSecret);
  return {
    tableReady,
    serviceReady,
    mode,
    ownAppId: conn?.ownAppId || "",
    ownSecretSet: !!conn?.ownAppSecret,
    appReady: mode === "OWN" ? ownReady : serviceReady,
    connected: !!(conn?.pageId && conn?.pageToken),
    pageId: conn?.pageId || null,
    pageName: conn?.pageName || null,
    needsPick: !!(conn?.userToken && !conn?.pageToken),
    maskName: !!conn?.maskName,
    botSend: !!conn?.botSend,
    connectedAt: conn?.connectedAt ? new Date(conn.connectedAt).toISOString() : null,
    callbackUrl: facebookRedirectUri(),
    siteUrl: getAppBaseUrl(),
  };
}
