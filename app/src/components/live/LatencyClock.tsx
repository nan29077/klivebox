"use client";

import { useEffect, useRef } from "react";

// 왕복 시간이 가장 짧은 표본의 중간 시각으로 기기 간 시계 오차를 보정한다.
// 시계 숫자만 바꿔 초당 10번씩 영상·채팅 트리를 다시 그리지 않는다.
export default function LatencyClock() {
  const output = useRef<HTMLTimeElement>(null);
  useEffect(() => {
    let disposed = false;
    let controller: AbortController | undefined;
    let refresh: ReturnType<typeof setTimeout>;
    let offset: number | null = null;
    let syncing = false;
    const sync = async () => {
      if (disposed || syncing || document.hidden) return;
      clearTimeout(refresh);
      syncing = true;
      let best = Infinity;
      for (let i = 0; i < 3 && !disposed; i++) {
        const request = new AbortController();
        controller = request;
        const timeout = setTimeout(() => request.abort(), 4500);
        const start = performance.now();
        try {
          const response = await fetch("/api/live/clock", { cache: "no-store", signal: controller.signal });
          if (!response.ok) continue;
          const { time } = await response.json();
          const elapsed = performance.now() - start;
          if (Number.isFinite(time) && elapsed < best && elapsed < 1500) {
            offset = time - (start + elapsed / 2);
            best = elapsed;
          }
        } catch { /* 연결이 복구되면 다시 동기화한다. */ }
        finally { clearTimeout(timeout); }
      }
      syncing = false;
      // 최초 요청이 느린 기기에서도 부정확한 시각을 표시하지 않고 다시 시도한다.
      if (!disposed) refresh = setTimeout(sync, offset === null ? 3000 : 60000);
    };
    const tick = setInterval(() => {
      if (!output.current || offset === null) return;
      output.current.textContent = new Date(performance.now() + offset).toISOString().slice(14, 21);
    }, 50);
    void sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      disposed = true;
      controller?.abort();
      clearInterval(tick);
      clearTimeout(refresh);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return <time ref={output} className="font-mono tabular-nums tracking-tight">--:--.-</time>;
}
