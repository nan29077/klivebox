"use client";

import { useEffect, useState, type RefObject } from "react";
import type { IvsPlayerHandle } from "./IvsPlayer";
import LatencyClock from "./LatencyClock";

// 송출 설정에서 연 측정 탭에만 표시한다. 서버 지연값에는 인코딩 시간이 포함되지 않는다.
export default function DelayMonitor({ player, direct, live }: {
  player: RefObject<IvsPlayerHandle | null>; direct: boolean; live: boolean;
}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    setSeconds(null);
    if (!direct || !live || closed) return;
    const read = () => setSeconds(player.current?.liveDelay?.() ?? null);
    read();
    const timer = setInterval(read, 1000);
    return () => clearInterval(timer);
  }, [player, direct, live, closed]);
  if (closed) return null;
  return (
    <aside data-testid="live-delay" aria-label="방송 지연 측정"
      className="fixed top-[26%] left-2 z-[60] max-w-[68vw] rounded-xl bg-slate-950/90 p-3 text-xs text-white shadow-md lg:left-20">
      <div className="flex items-center justify-between gap-4">
        <strong className="text-sky-300">기준 시계</strong>
        <button type="button" className="px-1 py-1 text-xs text-white/80" onClick={() => setClosed(true)}>닫기</button>
      </div>
      <div className="text-3xl font-bold"><LatencyClock /></div>
      {!live ? <p>실시간 재생 중에 측정하세요.</p> : <>
        {direct && <p className="mt-1">서버 → 재생 {seconds === null ? "측정값 없음" : `약 ${seconds.toFixed(1)}초`}</p>}
        <p className="mt-1 text-[11px] text-white/80">전체 지연은 영상 속 시계와의 차이예요.</p>
      </>}
    </aside>
  );
}
