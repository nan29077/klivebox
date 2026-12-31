import { transactionWithRetry } from "@/lib/txRetry";
import { invalidateHotCache } from "@/lib/hotCache";
import {notifyShow} from "@/lib/klive/events";
import { prisma } from "@/lib/prisma";
import { COUNTDOWN_CANCEL, countdownEnd, nextEffectAt } from "./chatEffects";

// 같은 서버의 시청 화면에 방송 변경 사실을 바로 알린다(다른 서버의 시청 화면은 8초 주기 조회로 받는다). 상품·가격은 기존 공개 조회에서 다시 받는다.
//  - data: products  → 상품·방송 정보가 바뀜(다시 읽기)
//  - data: pause     → 일시정지·재개(다시 읽고 영상·소리를 바로 끈다/켠다) — 2026-12-16
//  - event: chat        → 새 채팅(내용을 함께 보낸다) — 2026-12-22
//  - event: game        → 게임 상태가 바뀜(다시 읽기) — 2026-12-22
//  - event: chat-effect → 진행자가 고른 방송 효과(내용을 함께 보낸다) — 2026-12-16
type Listener = (message: string) => void;
const scope = globalThis as typeof globalThis & {
  liveProductListeners?: Map<string, Set<Listener>>;
  liveRecentEffects?: Map<string, LiveChatEffectEvent[]>;
};
const listeners = scope.liveProductListeners ??= new Map<string, Set<Listener>>();
const encoder = new TextEncoder();

export type LiveChatEffectEvent = {
  id: string;        // 효과 한 번의 고유 값(같은 효과를 두 번 재생하지 않게)
  effect: string;    // 효과 종류 id
  text: string;      // 진행자 문구(없으면 빈 값)
  intensity: "normal" | "soft";
  at: number;        // 보낸 시각(ms)
  seconds?: number;
  /** effect가 countdown-cancel일 때 멈출 카운트다운의 id */
  cancels?: string;
};

/** 연결이 끊긴 시청 화면도 주기 조회로 받을 수 있게 최근 효과를 잠시 들고 있는다 */
const RECENT_EFFECT_MS = 20_000;
const RECENT_EFFECT_MAX = 4;
const recentEffects = scope.liveRecentEffects ??= new Map<string, LiveChatEffectEvent[]>();

function broadcast(liveId: string, message: string) {
  listeners.get(liveId)?.forEach(send => send(message));
}

/** 이 방송을 실시간 연결로 보고 있는 화면이 있는지 */
export const hasLiveListeners = (liveId: string) => !!listeners.get(liveId)?.size;

/** 새 채팅 내용을 바로 보낸다(lib/live/chatPush.ts) — 2026-12-22 */
export function publishLiveChat(liveId: string, messages: unknown[]) {
  broadcast(liveId, `event: chat\ndata: ${JSON.stringify(messages)}\n\n`);
}

/** 게임이 시작·마감·발표·종료됐다. 시청 화면이 게임을 바로 다시 읽는다 — 2026-12-22 */
export function publishLiveGame(liveId: string) {
  broadcast(liveId, "event: game\ndata: 1\n\n");
}

export function notifyRoomEffect(liveId: string) {
  broadcast(liveId, "data: room-effect\n\n");
}

export function notifyLiveProducts(liveId: string) {
  notifyShow(liveId,"products");
  invalidateHotCache("live-detail:");
  broadcast(liveId, "data: products\n\n");
}

/** 일시정지·재개를 열린 시청 화면에 바로 알린다 */
export function publishLivePause(liveId: string) {
  invalidateHotCache("live-detail:");
  broadcast(liveId, "data: pause\n\n");
}

// 2026-12-17: 최근 효과와 "4초에 한 번" 제한을 DB 설정 표(settings, live.effects.{방송 id})에 둔다.
//  서버를 여러 대로 늘려도 다른 서버에 붙은 시청 화면이 주기 조회(8초)로 같은 효과를 받는다.
//  실시간 연결(같은 서버)은 예전처럼 바로 보낸다.
const effectKey = (liveId: string) => `live.effects.${liveId}`;
const EFFECT_READ_TTL_MS = 1000;

const isRecent = (item: LiveChatEffectEvent, now: number) =>
  now - item.at < RECENT_EFFECT_MS || countdownEnd(item) > now;

function parseEffects(text: string | null | undefined, now: number): LiveChatEffectEvent[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter(e => e && typeof e.id === "string" && typeof e.at === "number" && isRecent(e, now)) : [];
  } catch { return []; }
}

/**
 * 효과 하나를 보낸다. 같은 방송에서 cooldownMs 안에 이미 보냈으면 보내지 않고 남은 시간을 돌려준다.
 * 두 기기·두 서버에서 동시에 눌러도 한 번만 나가게 설정 줄을 잠그고 확인한다.
 */
export async function sendChatEffect(
  liveId: string, make: () => LiveChatEffectEvent, cooldownMs: number,
): Promise<{ effect: LiveChatEffectEvent; waitMs: 0 } | { effect: null; waitMs: number }> {
  const key = effectKey(liveId);
  // 줄이 없으면 먼저 만든다. 두 곳에서 동시에 만들어도 한쪽은 조용히 넘어간다(INSERT IGNORE, 2026-12-17)
  await prisma.$executeRaw`INSERT IGNORE INTO settings (\`key\`, value, updatedAt) VALUES (${key}, '[]', NOW(3))`;
  const result = await transactionWithRetry(prisma, async tx => {
    const [row] = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM settings WHERE \`key\` = ${key} FOR UPDATE`;
    const now = Date.now();
    const list = parseEffects(row?.value, now);
    const waitMs = nextEffectAt(list, cooldownMs) - now;
    if (waitMs > 0) return { effect: null, waitMs };
    const effect = make();
    await tx.setting.update({ where: { key }, data: { value: JSON.stringify([...list, effect].slice(-RECENT_EFFECT_MAX)) } });
    return { effect, waitMs: 0 as const };
  });
  if (result.effect) {
    const now = Date.now();
    const local = (recentEffects.get(liveId) ?? []).filter(e => isRecent(e, now));
    recentEffects.set(liveId, [...local, result.effect].slice(-RECENT_EFFECT_MAX));
    effectReadCache.delete(liveId);
    broadcast(liveId, `event: chat-effect\ndata: ${JSON.stringify(result.effect)}\n\n`);
  }
  return result;
}

/** 진행 중인 카운트다운을 멈춘다. 멈춘 기록을 남겨 다른 서버의 시청 화면에서도 사라지게 한다. */
export async function cancelCountdown(liveId: string): Promise<LiveChatEffectEvent | null> {
  const key = effectKey(liveId);
  const cancelled = await transactionWithRetry(prisma, async tx => {
    const [row] = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM settings WHERE \`key\` = ${key} FOR UPDATE`;
    const now = Date.now();
    const list = parseEffects(row?.value, now);
    const current = list.find(e => countdownEnd(e) > now);
    if (!current) return null;
    const item: LiveChatEffectEvent = { id: `${current.id}-cancel`, effect: COUNTDOWN_CANCEL, text: "", intensity: "normal", at: now, cancels: current.id };
    await tx.setting.update({ where: { key }, data: { value: JSON.stringify([...list.filter(e => e.id !== current.id), item].slice(-RECENT_EFFECT_MAX)) } });
    return item;
  });
  if (cancelled) relayCancel(liveId, cancelled);
  return cancelled;
}

function relayCancel(liveId: string, item: LiveChatEffectEvent) {
  const rest = (recentEffects.get(liveId) ?? []).filter(e => e.id !== item.cancels);
  recentEffects.set(liveId, [...rest, item].slice(-RECENT_EFFECT_MAX));
  effectReadCache.delete(liveId);
  broadcast(liveId, `event: chat-effect\ndata: ${JSON.stringify(item)}\n\n`);
}

const effectReadCache = new Map<string, { at: number; list: LiveChatEffectEvent[] }>();

// 3초 카운트다운은 8초 주기 상세 조회 사이에 끝날 수 있다. 다른 서버에서 보낸
// 카운트다운도 시청 연결이 있는 방송만 서버당 한 번에 모아 확인한다.
const sync = globalThis as typeof globalThis & {
  countdownSync?: { rooms: Map<string, number>; timer?: ReturnType<typeof setInterval>; reading?: boolean };
};
const relay: NonNullable<typeof sync.countdownSync> = sync.countdownSync ??= { rooms: new Map<string, number>() };
async function syncCountdowns() {
  if (relay.reading || !relay.rooms.size) return;
  relay.reading = true;
  try {
    const ids = new Map([...relay.rooms.keys()].map(id => [effectKey(id), id]));
    const rows = await prisma.setting.findMany({
      where: { key: { in: [...ids.keys()] } }, select: { key: true, value: true },
    });
    const now = Date.now();
    for (const row of rows) {
      const id = ids.get(row.key);
      if (!id || !relay.rooms.has(id)) continue;
      const list = parseEffects(row.value, now);
      const known = recentEffects.get(id) ?? [];
      const stopped = list.find(e => e.effect === COUNTDOWN_CANCEL && known.some(k => k.id === e.cancels));
      if (stopped) relayCancel(id, stopped);
      const current = list.find(e => countdownEnd(e) > now);
      if (!current || recentEffects.get(id)?.some(e => e.id === current.id)) continue;
      recentEffects.set(id, [...(recentEffects.get(id) ?? []), current].slice(-RECENT_EFFECT_MAX));
      effectReadCache.delete(id);
      broadcast(id, `event: chat-effect\ndata: ${JSON.stringify(current)}\n\n`);
    }
  } catch {
    // 일시적인 DB 오류가 있어도 기존 실시간 연결과 시청 화면 조회는 유지한다.
  } finally {
    relay.reading = false;
  }
}

function watchCountdowns(liveId: string) {
  relay.rooms.set(liveId, (relay.rooms.get(liveId) ?? 0) + 1);
  relay.timer ??= setInterval(syncCountdowns, 800);
  return () => {
    const count = (relay.rooms.get(liveId) ?? 1) - 1;
    if (count) relay.rooms.set(liveId, count);
    else relay.rooms.delete(liveId);
    if (!relay.rooms.size) {
      clearInterval(relay.timer);
      relay.timer = undefined;
    }
  };
}

/** 최근 20초 안의 효과와 진행 중인 카운트다운(최대 4개) */
export async function recentChatEffects(liveId: string): Promise<LiveChatEffectEvent[]> {
  const now = Date.now();
  const hit = effectReadCache.get(liveId);
  if (hit && now - hit.at < EFFECT_READ_TTL_MS) return hit.list.filter(e => isRecent(e, now));
  let list: LiveChatEffectEvent[];
  try {
    const row = await prisma.setting.findUnique({ where: { key: effectKey(liveId) } });
    list = parseEffects(row?.value, now);
  } catch {
    list = (recentEffects.get(liveId) ?? []).filter(e => isRecent(e, now));
  }
  effectReadCache.set(liveId, { at: now, list });
  if (effectReadCache.size > 500) effectReadCache.forEach((v, k) => { if (now - v.at > RECENT_EFFECT_MS) effectReadCache.delete(k); });
  return list;
}

/** 방송이 끝나면 효과 기록을 지운다 */
export function clearChatEffects(liveId: string) {
  recentEffects.delete(liveId);
  effectReadCache.delete(liveId);
  void prisma.setting.deleteMany({ where: { key: effectKey(liveId) } }).catch(() => {});
}

export function liveProductEvents(liveId: string, signal: AbortSignal, watchEffects = false) {
  let cleanup: () => void;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const room = listeners.get(liveId) ?? new Set<Listener>();
      listeners.set(liveId, room);
      const write = (message: string) => {
        try { controller.enqueue(encoder.encode(message)); } catch { cleanup(); }
      };
      const send: Listener = (message) => write(message);
      room.add(send);
      const unwatch = watchEffects ? watchCountdowns(liveId) : undefined;
      const heartbeat = setInterval(() => write(": ping\n\n"), 25000);
      const abort = () => {
        cleanup();
        controller.close();
      };
      cleanup = () => {
        clearInterval(heartbeat);
        signal.removeEventListener("abort", abort);
        if (room.delete(send)) unwatch?.();
        if (room.size === 0) listeners.delete(liveId);
      };
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort, { once: true });
      write(": connected\n\n");
      if (watchEffects) {
        const current = recentEffects.get(liveId)?.find(e => countdownEnd(e) > Date.now());
        if (current) write(`event: chat-effect\ndata: ${JSON.stringify(current)}\n\n`);
      }
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
