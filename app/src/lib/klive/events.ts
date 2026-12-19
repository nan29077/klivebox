// 셀러 전용 무효화 신호. 비밀 키, QR, 주문과 사용자 데이터는 전송하지 않는다.
type Listener = (kind: string) => void;
const server = globalThis as typeof globalThis & {
  studioListeners?: Map<string, Set<Listener>>;
};
const rooms = (server.studioListeners ??= new Map<string, Set<Listener>>());
export function notifyStudio(sellerId: string, kind = "update") {
  rooms.get(sellerId)?.forEach((fn) => fn(kind));
}
export const notifyShow = (liveId: string, kind: string) =>
  notifyStudio("show:" + liveId, kind);
export function studioEvents(
  sellerId: string,
  liveId: string,
  signal: AbortSignal,
) {
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const keys = [sellerId, ...(liveId ? ["show:" + liveId] : [])];
      const write = (s: string) => {
        if (!closed)
          try {
            controller.enqueue(encoder.encode(s));
          } catch {
            cleanup();
          }
      };
      const send: Listener = (kind) => write("data: " + kind + "\n\n");
      const ping = setInterval(() => write(": ping\n\n"), 20000);
      const expire = setTimeout(() => cleanup(), 5 * 60000);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(ping);
        clearTimeout(expire);
        for (const key of keys) {
          const room = rooms.get(key);
          room?.delete(send);
          if (!room?.size) rooms.delete(key);
        }
        signal.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {}
      };
      for (const key of keys) {
        const room = rooms.get(key) ?? new Set();
        rooms.set(key, room);
        room.add(send);
      }
      if (signal.aborted) return cleanup();
      signal.addEventListener("abort", cleanup, { once: true });
      send("sync");
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
