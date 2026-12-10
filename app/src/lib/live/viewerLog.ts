// 방송별 시청자 기록 (2026-12-06, K 라이브 박스 핵심 지표 "라방 구매 전환율")
// - 시청 화면이 20초마다 보내는 "보는 중" 신호(api/live/[code]/viewers)에서 호출한다.
// - 같은 방송·같은 브라우저(viewerKey)는 1줄. 처음 본 시각·마지막 본 시각만 남긴다.
// - DB 쓰기는 같은 시청자당 30초에 한 번만(서버 메모리로 거른다).
// - live_viewer_logs 표가 아직 없으면(SQL 실행 전) 10분 동안 쓰기를 멈춘다 — 시청 화면은 그대로 동작한다.
// - 시청 신호 응답에 쿠키(klb_vk)로 시청자 키를 심어, 이 브라우저에서 만든 주문에 같은 키를 남긴다(주문↔시청 연결).
import { prisma } from "@/lib/prisma";

export const VIEWER_COOKIE = "klb_vk";
export const VIEWER_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30일
const WRITE_GAP_MS = 30_000; // 같은 시청자는 30초에 한 번만 저장(시청 30초 이상 판정용)
const DISABLE_MS = 10 * 60_000;
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

const g = globalThis as unknown as { __liveViewerLogAt?: Map<string, number>; __liveViewerLogOffUntil?: number };
const lastWrite: Map<string, number> = g.__liveViewerLogAt ?? (g.__liveViewerLogAt = new Map());

export function isViewerKey(v: unknown): v is string {
  return typeof v === "string" && KEY_RE.test(v);
}

/** 쓰기가 필요한 신호인지(1분에 한 번). 필요하면 true 를 돌려주고 시각을 기록한다 */
export function shouldRecordViewer(liveId: string, viewerKey: string, now = Date.now()): boolean {
  if ((g.__liveViewerLogOffUntil ?? 0) > now) return false;
  const k = `${liveId}:${viewerKey}`;
  const at = lastWrite.get(k) ?? 0;
  if (now - at < WRITE_GAP_MS) return false;
  lastWrite.set(k, now);
  // 메모리가 계속 늘지 않게 오래된 항목 정리
  if (lastWrite.size > 20000) {
    for (const [key, t] of Array.from(lastWrite)) if (now - t > 10 * 60_000) lastWrite.delete(key);
  }
  return true;
}

/** 시청 기록 1줄 남기기(없으면 만들고, 있으면 마지막 본 시각만 갱신). 실패해도 예외를 던지지 않는다 */
export async function recordLiveViewer(opts: { liveId: string; sellerId: string; viewerKey: string; userId?: string | null }): Promise<void> {
  const now = new Date();
  try {
    await (prisma as any).liveViewerLog.upsert({
      where: { liveStreamId_viewerKey: { liveStreamId: opts.liveId, viewerKey: opts.viewerKey } },
      create: { liveStreamId: opts.liveId, sellerId: opts.sellerId, viewerKey: opts.viewerKey, userId: opts.userId ?? null, firstSeenAt: now, lastSeenAt: now },
      update: { lastSeenAt: now, ...(opts.userId ? { userId: opts.userId } : {}) },
    });
  } catch (e) {
    g.__liveViewerLogOffUntil = Date.now() + DISABLE_MS;
    console.error("[live/viewerLog] 시청 기록 저장 실패 — 10분 뒤 다시 시도:", (e as Error)?.message ?? e);
  }
}

/** 주문을 만든 요청의 쿠키에서 시청자 키를 읽는다(없거나 형식이 다르면 null) */
export function viewerKeyFromCookieHeader(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== VIEWER_COOKIE) continue;
    let v = part.slice(i + 1).trim();
    try { v = decodeURIComponent(v); } catch {}
    return isViewerKey(v) ? v : null;
  }
  return null;
}

/** 만든 주문(일반 주문 / 카드·간편계좌 주문서)에 시청자 키를 남긴다. 칸이 없거나 실패해도 주문에는 영향 없음 */
export async function attachViewerKey(kind: "order" | "socialOrder", id: string, viewerKey: string | null): Promise<void> {
  if (!viewerKey || !id) return;
  try {
    const db = prisma as any;
    if (kind === "order") await db.order.update({ where: { id }, data: { viewerKey } });
    else await db.socialOrder.update({ where: { id }, data: { viewerKey } });
  } catch (e) {
    console.error("[live/viewerLog] 주문 시청자 키 저장 실패(주문은 정상):", (e as Error)?.message ?? e);
  }
}

/** 방송 화면에서 담아 결제한 주문이면 그 방송 번호를 남긴다(특가 여부와 상관없이). 그 셀러 본인의 방송일 때만. 실패해도 주문에는 영향 없음 */
export async function attachLiveOrigin(orderId: string, sellerId: string, liveStreamId: string | null | undefined): Promise<void> {
  const live = typeof liveStreamId === "string" ? liveStreamId.trim().slice(0, 64) : "";
  if (!orderId || !sellerId || !live) return;
  try {
    const db = prisma as any;
    const own = await db.liveStream.findFirst({ where: { id: live, sellerId }, select: { id: true } });
    if (!own) return;
    await db.order.update({ where: { id: orderId }, data: { liveStreamId: own.id } });
  } catch (e) {
    console.error("[live/viewerLog] 주문 방송 기록 실패(주문은 정상):", (e as Error)?.message ?? e);
  }
}
