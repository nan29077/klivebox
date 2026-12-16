import { invalidateHotCache } from "@/lib/hotCache";

// 단일 서버의 시청 화면에 방송 변경 사실을 알린다. 상품·가격은 기존 공개 조회에서 다시 받는다.
//  - data: products  → 상품·방송 정보가 바뀜(다시 읽기)
//  - data: pause     → 일시정지·재개(다시 읽고 영상·소리를 바로 끈다/켠다) — 2026-12-16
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
};

/** 연결이 끊긴 시청 화면도 주기 조회로 받을 수 있게 최근 효과를 잠시 들고 있는다 */
const RECENT_EFFECT_MS = 20_000;
const RECENT_EFFECT_MAX = 4;
const recentEffects = scope.liveRecentEffects ??= new Map<string, LiveChatEffectEvent[]>();

function broadcast(liveId: string, message: string) {
  listeners.get(liveId)?.forEach(send => send(message));
}

export function notifyLiveProducts(liveId: string) {
  invalidateHotCache("live-detail:");
  broadcast(liveId, "data: products\n\n");
}

/** 일시정지·재개를 열린 시청 화면에 바로 알린다 */
export function publishLivePause(liveId: string) {
  invalidateHotCache("live-detail:");
  broadcast(liveId, "data: pause\n\n");
}

export function publishChatEffect(liveId: string, effect: LiveChatEffectEvent) {
  const now = Date.now();
  const list = (recentEffects.get(liveId) ?? []).filter(e => now - e.at < RECENT_EFFECT_MS);
  list.push(effect);
  recentEffects.set(liveId, list.slice(-RECENT_EFFECT_MAX));
  broadcast(liveId, `event: chat-effect\ndata: ${JSON.stringify(effect)}\n\n`);
}

/** 최근 20초 안의 효과(최대 4개) — 공개 상세 응답에 함께 내려 준다 */
export function recentChatEffects(liveId: string): LiveChatEffectEvent[] {
  const now = Date.now();
  const list = (recentEffects.get(liveId) ?? []).filter(e => now - e.at < RECENT_EFFECT_MS);
  if (list.length === 0) recentEffects.delete(liveId);
  else recentEffects.set(liveId, list);
  return list;
}

export function liveProductEvents(liveId: string, signal: AbortSignal) {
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
      const heartbeat = setInterval(() => write(": ping\n\n"), 25000);
      const abort = () => {
        cleanup();
        controller.close();
      };
      cleanup = () => {
        clearInterval(heartbeat);
        signal.removeEventListener("abort", abort);
        room.delete(send);
        if (room.size === 0) listeners.delete(liveId);
      };
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort, { once: true });
      write(": connected\n\n");
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
