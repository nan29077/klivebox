"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Radio } from "lucide-react";
import { roomFetch } from "@/lib/live/roomClient";
import { useToast } from "@/components/ui/Toast";

// 자체 송출 방송 중 영상 신호 상태(2026-12-22)
//  예전에는 [송출 설정] 창을 열어야만 보여, 방송 중 영상이 끊겨도 셀러가 모를 수 있었다.
//  - 방송 중이면 10초마다 확인해 방송실 맨 위 경고와 방송 카드에 보여 준다.
//  - 확인할 수 없을 때(연결 준비 전·조회 오류)는 끊겼다고 단정하지 않는다.
export type StreamSignal = "unknown" | "live" | "unstable" | "none";
const POLL_MS = 10_000;

export function readSignal(info: any): StreamSignal {
  const s = info?.stream;
  if (!info?.channel || !s || s.error) return "unknown";
  if (!s.live) return "none";
  return s.health === "STARVING" ? "unstable" : "live";
}

export function useStreamSignal(liveId: string | null): StreamSignal {
  const toast = useToast();
  const [signal, setSignal] = useState<StreamSignal>("unknown");
  const last = useRef<StreamSignal>("unknown");
  const check = useCallback(async () => {
    try {
      const r = await roomFetch("/api/seller/live/ivs?state=1", { cache: "no-store" });
      return r.ok ? readSignal(await r.json()) : "unknown";
    } catch { return "unknown"; }
  }, []);
  useEffect(() => {
    last.current = "unknown";
    setSignal("unknown");
    if (!liveId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      const next = await check();
      if (stop) return;
      if (next !== "unknown") {
        const before = last.current;
        // 다른 창(채팅 관리·상품 관리)을 열어 둔 상태에서도 알 수 있게 바뀐 순간 한 번 띄운다
        if (next === "none" && (before === "live" || before === "unstable")) toast.error("방송 영상이 끊겼어요. 송출 앱과 인터넷을 확인해 주세요.");
        if (before === "none" && next !== "none") toast.success("방송 영상이 다시 들어오고 있어요.");
        last.current = next;
        setSignal(next);
      }
      timer = setTimeout(run, POLL_MS);
    };
    void run();
    const onVisible = () => { if (!document.hidden) { clearTimeout(timer); void run(); } };
    document.addEventListener("visibilitychange", onVisible);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [liveId, check, toast]);
  return signal;
}

/** 방송실 맨 위 경고 — 끊김·불안정일 때만 */
export function LiveSignalBanner({ signal, hadSignal, onSetup }: { signal: StreamSignal; hadSignal: boolean; onSetup: () => void }) {
  if (signal !== "none" && signal !== "unstable") return null;
  const lost = signal === "none";
  return (
    <div role="alert" data-testid="live-signal-alert"
      className={`mb-4 flex flex-wrap items-center gap-3 rounded-xl border-2 px-4 py-3 text-[13px] leading-relaxed break-keep ${lost ? "border-red-400 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
      <AlertTriangle size={20} className="shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <b className="block">{!lost ? "방송 영상이 불안정해요" : hadSignal ? "방송 영상이 끊겼어요" : "아직 방송 영상이 들어오지 않았어요"}</b>
        {!lost ? "인터넷 업로드 속도가 부족해 시청자 화면이 멈출 수 있어요. 와이파이를 바꾸거나 화질(비트레이트)을 낮춰 주세요."
          : hadSignal ? "방송은 끝나지 않았어요. K-LIVE 앱·PRISM·OBS에서 송출을 다시 시작하면 시청자 화면이 자동으로 이어져요."
            : "K-LIVE 앱의 [송출 연결] 또는 PRISM·OBS의 방송 시작을 눌러 주세요. 그동안 시청자에게는 준비 중 화면이 보여요."}
      </p>
      <button type="button" onClick={onSetup}
        className={`min-h-10 shrink-0 rounded-lg px-3 text-[12px] font-bold text-white ${lost ? "bg-red-600" : "bg-amber-600"}`}>송출 설정</button>
    </div>
  );
}

/** 방송 카드에 붙는 작은 상태 표시 */
export function LiveSignalBadge({ signal }: { signal: StreamSignal }) {
  if (signal === "unknown") return null;
  const [text, cls] = signal === "live" ? ["영상 정상", "bg-green-50 text-green-700 border-green-200"]
    : signal === "unstable" ? ["영상 불안정", "bg-amber-50 text-amber-800 border-amber-300"]
      : ["영상 신호 없음", "bg-red-600 text-white border-red-600"];
  return (
    <span data-testid="live-signal-badge" data-signal={signal} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${cls}`}>
      <Radio size={11} aria-hidden="true" />{text}
    </span>
  );
}
