"use client";

import { useEffect } from "react";

// 방송 중 휴대폰 화면이 꺼지지 않게(2026-12-16).
//  - 방송 중인 시청 화면·셀러 방송실·대문 미리보기에서 화면 유지를 자동으로 요청한다. 버튼·안내창은 만들지 않는다.
//  - 탭을 벗어나면 브라우저가 풀어 주고, 돌아오면 다시 요청한다. 방송이 끝나면(active=false) 푼다.
//  - 화면 유지 기능을 못 쓰는 휴대폰(iOS 일부)은 소리 없는 아주 작은 영상을 숨겨서 반복 재생하는 보조 방식을 쓴다.

export const LIVE_AWAKE_VIDEO = "/hq/live-awake.mp4";

type Sentinel = { release: () => Promise<void>; released?: boolean; addEventListener?: (t: string, f: () => void) => void };

export function useLiveScreenWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    let disposed = false;
    let sentinel: Sentinel | null = null;
    let video: HTMLVideoElement | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<Sentinel> } };

    const startFallback = () => {
      if (video || disposed) return;
      video = document.createElement("video");
      video.src = LIVE_AWAKE_VIDEO;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("muted", "");
      video.setAttribute("aria-hidden", "true");
      video.dataset.liveAwake = "1";
      Object.assign(video.style, { position: "fixed", width: "1px", height: "1px", opacity: "0", pointerEvents: "none", left: "-10px", bottom: "0" });
      document.body.appendChild(video);
      void video.play().catch(() => {});
    };

    const request = async () => {
      if (disposed || document.visibilityState !== "visible") return;
      if (nav.wakeLock?.request) {
        if (sentinel && !sentinel.released) return;
        try {
          sentinel = await nav.wakeLock.request("screen");
          if (disposed) { void sentinel.release().catch(() => {}); sentinel = null; }
          return;
        } catch {
          // 요청이 거절되면(저전력 모드 등) 보조 방식으로
        }
      }
      startFallback();
      void video?.play().catch(() => {});
    };

    const onVisible = () => { if (document.visibilityState === "visible") void request(); };
    // iOS 는 사용자가 화면을 건드린 뒤에야 영상 재생이 허용될 수 있어 첫 터치 때 한 번 더 시도한다
    const onTouch = () => { if (video) void video.play().catch(() => {}); else void request(); };

    void request();
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("pointerdown", onTouch, { passive: true });
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("pointerdown", onTouch);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
      sentinel = null;
      if (video) { video.pause(); video.removeAttribute("src"); video.load(); video.remove(); video = null; }
    };
  }, [active]);
}
