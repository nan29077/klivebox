import "server-only";
// Facebook 라이브 댓글 ↔ 우리 채팅 (2026-11-30)
//  - 가져오기: 시청 화면이 열려 있는 동안 서버가 몇 초마다 새 댓글을 읽어 채팅에 저장(FB 배지). 동시 호출은 라이브당 한 번만.
//  - 내보내기: 우리 채팅을 셀러 페이지 이름으로 댓글로 올린다. "[홍길동] 이거 M 사이즈 있어요?"
//  - 우리가 올린 댓글이 다시 읽혀 두 번 보이지 않게 거른다. 사용량 한도에 걸리면 잠시 쉬었다 다시 한다.
//  - 실패해도 우리 채팅 저장·표시에는 영향을 주지 않는다.
import { prisma } from "@/lib/prisma";
import { pushLiveChat } from "@/lib/live/chatPush";
import { FB_MESSAGE_PREFIX, facebookVideoIdFromUrl } from "@/lib/livePlatform";
import { pageAccessOf } from "@/lib/facebook/connection";
import { findPageLiveVideo, isFbRateLimited, isFbTokenInvalid, listVideoComments, postVideoComment } from "@/lib/facebook/graph";

const db = prisma as any;
export const FB_SYNC_INTERVAL_MS = 5000;
const COMMENTS_PER_PAGE = 50;

/** "[홍길동] 내용" 형식으로 보낸 댓글인지(다시 읽혔을 때 거르기용) */
export function isForwardedFbText(text: string) {
  return /^\[[^\]]{1,30}\]\s/.test(text || "");
}

/** 이름 가리기: 홍길동 → 홍*동, 길동 → 길*, 김 → * */
export function maskNickname(name: string) {
  const s = Array.from((name || "").trim());
  if (s.length === 0) return "익명";
  if (s.length === 1) return "*";
  if (s.length === 2) return `${s[0]}*`;
  return `${s[0]}${"*".repeat(s.length - 2)}${s[s.length - 1]}`;
}

export function formatForwardText(nickname: string, message: string, mask = false) {
  const raw = (nickname || "익명").replace(/[[\]]/g, "").trim().slice(0, 20) || "익명";
  return `[${mask ? maskNickname(raw) : raw}] ${message}`;
}

async function syncRow(liveStreamId: string) {
  try {
    return await db.facebookLiveSync.findUnique({ where: { liveStreamId } });
  } catch {
    return undefined; // 표 없음
  }
}

/** 방송의 Facebook 영상 번호: 저장해 둔 값 → 링크 → 연결된 페이지의 진행 중 방송 */
async function resolveVideoId(live: { id: string; externalUrl: string | null }, page: { pageId: string; token: string } | null, row: any) {
  if (row?.videoId) return row.videoId as string;
  let videoId = facebookVideoIdFromUrl(live.externalUrl);
  if (!videoId && page) {
    const found = await findPageLiveVideo(page.pageId, page.token);
    if (found.ok && found.data) videoId = found.data.videoId;
  }
  if (videoId) await db.facebookLiveSync.update({ where: { liveStreamId: live.id }, data: { videoId } }).catch(() => {});
  return videoId;
}

const g = globalThis as unknown as { __fbSyncGate?: Map<string, number>; __fbFwd?: Map<string, { start: number; count: number }>; __fbSkip?: Map<string, Set<string>> };
// 처음 읽을 때 건너뛴(방송 전·화면을 열기 전) 댓글 번호 — 다음 조회에서 다시 넣지 않게 기억한다
const skipped: Map<string, Set<string>> = g.__fbSkip ?? (g.__fbSkip = new Map());
const lastAttempt: Map<string, number> = g.__fbSyncGate ?? (g.__fbSyncGate = new Map());
const forwardWindows: Map<string, { start: number; count: number }> = g.__fbFwd ?? (g.__fbFwd = new Map());

/** 새 댓글 가져오기 — /api/live/facebook-sync 가 부른다 */
export async function syncFacebookComments(liveId: string): Promise<{ inserted?: number; skipped?: string; error?: string }> {
  const nowMs = Date.now();
  if (nowMs - (lastAttempt.get(liveId) ?? 0) < FB_SYNC_INTERVAL_MS - 500) return { skipped: "throttled" };
  lastAttempt.set(liveId, nowMs);
  if (lastAttempt.size > 500) for (const [id, at] of Array.from(lastAttempt)) if (nowMs - at > 60_000) lastAttempt.delete(id);

  const live = await prisma.liveStream.findUnique({ where: { id: liveId }, select: { id: true, sellerId: true, status: true, platform: true, externalUrl: true } });
  if (!live) return { error: "not_found" };
  if (live.status !== "LIVE") return { skipped: "not_live" };
  if (live.platform !== "FACEBOOK") return { skipped: "not_facebook" };

  let row = await syncRow(live.id);
  if (row === undefined) return { skipped: "db_not_migrated" };
  if (!row) row = await db.facebookLiveSync.create({ data: { liveStreamId: live.id } }).catch(() => null);
  if (!row) return { skipped: "error" };
  if (row.backoffUntil && new Date(row.backoffUntil).getTime() > nowMs) return { skipped: "backoff" };

  const page = await pageAccessOf(live.sellerId);
  if (!page) return { skipped: "not_connected" };

  // 여러 시청자가 동시에 불러도 Facebook 에는 한 번만 묻는다
  const now = new Date(nowMs);
  const claim = await db.facebookLiveSync.updateMany({
    where: { liveStreamId: live.id, OR: [{ syncedAt: null }, { syncedAt: { lt: new Date(nowMs - (FB_SYNC_INTERVAL_MS - 500)) } }] },
    data: { syncedAt: now },
  });
  if (claim.count === 0) return { skipped: "throttled" };

  const videoId = await resolveVideoId(live, page, row);
  if (!videoId) {
    await db.facebookLiveSync.update({ where: { liveStreamId: live.id }, data: { lastError: "방송을 찾지 못했어요" } }).catch(() => {});
    return { skipped: "no_video" };
  }

  const last = row.lastCommentAt ? new Date(row.lastCommentAt).getTime() : null;
  const r = await listVideoComments(videoId, page.token, COMMENTS_PER_PAGE, last == null ? undefined : last - 2000);
  if (!r.ok) {
    const wait = isFbRateLimited(r) ? 60_000 : isFbTokenInvalid(r) ? 5 * 60_000 : 15_000;
    const msg = isFbTokenInvalid(r) ? "Facebook 페이지 연결이 끊겼어요. 다시 연결해 주세요." : isFbRateLimited(r) ? "Facebook 사용량 한도로 잠시 쉬어요" : r.message;
    await db.facebookLiveSync.updateMany({ where: { liveStreamId: live.id, syncedAt: now, videoId }, data: { backoffUntil: new Date(nowMs + wait), lastError: msg.slice(0, 180) } }).catch(() => {});
    return { skipped: isFbRateLimited(r) ? "rate_limited" : "poll_failed" };
  }

  const comments = (r.data.data || []).filter((c) => c?.id && typeof c.message === "string" && c.message.trim());
  const newest = comments.reduce((mx, c) => Math.max(mx, c.created_time ? Date.parse(c.created_time) : 0), 0);

  let items: { liveStreamId: string; nickname: string; message: string; ytMessageId: string; createdAt: Date }[] = [];
  if (last == null) {
    // 처음 읽을 때는 이전 댓글로 채팅이 도배되지 않게 위치만 잡는다(지금 보이는 댓글은 기억해 두고 건너뛴다)
    skipped.set(live.id, new Set(comments.map((c) => c.id)));
    if (skipped.size > 300) for (const k of Array.from(skipped.keys()).slice(0, 100)) skipped.delete(k);
  } else {
    const skip = skipped.get(live.id);
    items = comments
      .filter((c) => !skip?.has(c.id))
      .filter((c) => (c.created_time ? Date.parse(c.created_time) : nowMs) >= last - 2000)
      .filter((c) => !(c.from?.id === page.pageId && isForwardedFbText(c.message || "")))
      .reverse()
      .map((c) => ({
        liveStreamId: live.id,
        nickname: String(c.from?.name || "Facebook 시청자").slice(0, 60),
        message: String(c.message).slice(0, 2000),
        ytMessageId: `${FB_MESSAGE_PREFIX}${c.id}`.slice(0, 191),
        createdAt: c.created_time ? new Date(c.created_time) : now,
      }));
  }
  const nextLast = newest ? Math.max(last ?? 0, newest) : last ?? nowMs - 10_000;
  const inserted = await prisma.$transaction(async tx => {
    const updated = await tx.facebookLiveSync.updateMany({
      // 새 폴링이 시작됐어도 읽기 위치가 그대로면 먼저 끝난 요청이 저장할 수 있다.
      where: { liveStreamId: live.id, videoId, lastCommentAt: row.lastCommentAt ?? null },
      data: { lastCommentAt: new Date(nextLast), lastError: null, backoffUntil: null },
    });
    if (!updated.count || !items.length) return 0;
    return (await tx.liveChatMessage.createMany({ data: items, skipDuplicates: true })).count;
  });
  if (inserted > 0) pushLiveChat(live.id, items.reduce((min, m) => m.createdAt < min ? m.createdAt : min, now));
  return { inserted };
}

function underForwardLimit(liveId: string, perMin = 10) {
  const now = Date.now();
  const w = forwardWindows.get(liveId);
  if (!w || now - w.start >= 60_000) {
    forwardWindows.set(liveId, { start: now, count: 1 });
    return true;
  }
  if (w.count >= perMin) return false;
  w.count++;
  return true;
}

/** 방송이 Facebook 이고 연결돼 있으면 댓글 보낼 대상(영상·페이지 토큰) */
async function forwardTarget(liveId: string) {
  const live = await prisma.liveStream.findUnique({ where: { id: liveId }, select: { id: true, sellerId: true, status: true, platform: true, externalUrl: true } });
  if (!live || live.status !== "LIVE" || live.platform !== "FACEBOOK") return null;
  let row = await syncRow(live.id);
  if (row === undefined) return null;
  if (!row) row = await db.facebookLiveSync.create({ data: { liveStreamId: live.id } }).catch(() => null);
  if (!row) return null;
  if (row.backoffUntil && new Date(row.backoffUntil).getTime() > Date.now()) return null;
  const page = await pageAccessOf(live.sellerId);
  if (!page) return null;
  const videoId = await resolveVideoId(live, page, row);
  if (!videoId) return null;
  return { live, row, page, videoId };
}

async function noteSendError(liveId: string, r: { code: number | null; status: number; message: string }) {
  if (isFbRateLimited(r) || isFbTokenInvalid(r)) {
    await db.facebookLiveSync
      .update({ where: { liveStreamId: liveId }, data: { backoffUntil: new Date(Date.now() + (isFbRateLimited(r) ? 60_000 : 5 * 60_000)), lastError: (isFbTokenInvalid(r) ? "Facebook 페이지 연결이 끊겼어요. 다시 연결해 주세요." : "Facebook 사용량 한도로 잠시 쉬어요").slice(0, 180) } })
      .catch(() => {});
  }
}

/** 우리 채팅 → Facebook 댓글(셀러 페이지 이름). 방송별 스위치가 꺼져 있으면 보내지 않는다 */
export async function forwardSiteChatToFacebook(liveId: string, nickname: string, message: string): Promise<boolean> {
  try {
    const t = await forwardTarget(liveId);
    if (!t || t.row.forward === false) return false;
    if (!underForwardLimit(liveId)) return false;
    const r = await postVideoComment(t.videoId, t.page.token, formatForwardText(nickname, message, t.page.conn.maskName));
    if (!r.ok) await noteSendError(liveId, r);
    return r.ok;
  } catch (e) {
    console.error("[facebook] 댓글 보내기 오류:", (e as Error)?.message);
    return false;
  }
}

/** AI 챗봇 메시지 → Facebook 댓글 (셀러가 켜 둔 경우) */
export async function sendBotMessagesToFacebook(liveId: string, botName: string, messages: string[]): Promise<number> {
  if (!messages.length) return 0;
  try {
    const t = await forwardTarget(liveId);
    if (!t || !t.page.conn.botSend) return 0;
    let sent = 0;
    for (const m of messages) {
      if (!underForwardLimit(liveId)) break;
      const r = await postVideoComment(t.videoId, t.page.token, formatForwardText(botName, m, false));
      if (!r.ok) {
        await noteSendError(liveId, r);
        break;
      }
      sent++;
    }
    return sent;
  } catch {
    return 0;
  }
}

/** 방송별 댓글 보내기 켜짐 여부(여러 방송) — 표가 없으면 빈 값 */
export async function facebookForwardFlags(liveIds: string[]): Promise<Record<string, { forward: boolean; lastError: string | null }>> {
  if (!liveIds.length) return {};
  try {
    const rows = await db.facebookLiveSync.findMany({ where: { liveStreamId: { in: liveIds } }, select: { liveStreamId: true, forward: true, lastError: true } });
    return Object.fromEntries(rows.map((r: any) => [r.liveStreamId, { forward: r.forward !== false, lastError: r.lastError ?? null }]));
  } catch {
    return {};
  }
}

export async function setFacebookForward(liveId: string, enabled: boolean) {
  await db.facebookLiveSync.upsert({ where: { liveStreamId: liveId }, update: { forward: enabled }, create: { liveStreamId: liveId, forward: enabled } });
}

/** 방송 링크가 바뀌면 저장해 둔 영상 번호·읽기 위치를 비운다 */
export async function resetFacebookSync(liveId: string) {
  await db.facebookLiveSync.updateMany({ where: { liveStreamId: liveId }, data: { videoId: null, lastCommentAt: null, syncedAt: null, backoffUntil: null, lastError: null } }).catch(() => {});
}
