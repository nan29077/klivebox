import { invalidateHotCache } from "@/lib/hotCache";

// 단일 서버의 시청 화면에 상품 변경 사실만 알린다. 상품·가격은 기존 공개 조회에서 다시 받는다.
type Listener = () => void;
const scope = globalThis as typeof globalThis & { liveProductListeners?: Map<string, Set<Listener>> };
const listeners = scope.liveProductListeners ??= new Map<string, Set<Listener>>();
const encoder = new TextEncoder();

export function notifyLiveProducts(liveId: string) {
  invalidateHotCache("live-detail:");
  listeners.get(liveId)?.forEach(send => send());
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
      const send = () => write("data: products\n\n");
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
