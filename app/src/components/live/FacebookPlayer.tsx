"use client";

// Facebook 라이브·영상 재생 (시청 화면용, 2026-11-30)
// - Facebook 공식 삽입 플레이어(JavaScript SDK)를 써서 소리·일시정지 버튼으로 제어한다.
// - SDK 를 불러오지 못하면(차단·네트워크) 공식 삽입 주소(iframe)로 바꿔 보여 준다 — 이때는 플레이어 안 버튼으로 조작.
// - 공개 방송만 재생된다. 비공개·친구 공개 방송이면 Facebook 이 안내 화면을 띄운다.

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { facebookEmbedUrl } from "@/lib/livePlatform";
import { noGestureYet, type IvsPlayerHandle } from "./IvsPlayer";

const FB_SDK_VERSION = process.env.NEXT_PUBLIC_FACEBOOK_SDK_VERSION || "v24.0";
const FB_SDK_SRC = `https://connect.facebook.net/ko_KR/sdk.js`;

type Props = { /** 소리 있는 자동 재생이 막혀 소리를 끄고 재생했을 때 */ onSoundBlocked?: () => void; onControlReady?: (ready: boolean) => void; url: string; muted?: boolean; title?: string; className?: string };

let sdkPromise: Promise<any> | null = null;
function loadFbSdk(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  const w = window as any;
  if (w.FB?.XFBML) return Promise.resolve(w.FB);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sdkPromise = null;
      reject(new Error("timeout"));
    }, 8000);
    const prev = w.fbAsyncInit;
    w.fbAsyncInit = () => {
      try {
        w.FB.init({ xfbml: false, version: FB_SDK_VERSION });
      } catch {}
      clearTimeout(timer);
      resolve(w.FB);
      if (typeof prev === "function") prev();
    };
    if (!document.getElementById("facebook-jssdk")) {
      const s = document.createElement("script");
      s.id = "facebook-jssdk";
      s.async = true;
      s.defer = true;
      s.crossOrigin = "anonymous";
      s.src = FB_SDK_SRC;
      s.onerror = () => {
        clearTimeout(timer);
        sdkPromise = null;
        reject(new Error("load failed"));
      };
      document.body.appendChild(s);
    }
  });
  return sdkPromise;
}

const FacebookPlayer = forwardRef<IvsPlayerHandle, Props>(function FacebookPlayer({ onSoundBlocked, onControlReady, url, muted = false, title, className = "" }, ref) {
  const rawId = useId();
  const elId = `fbv-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const boxRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const [fallback, setFallback] = useState(false);
  const soundBlockedRef = useRef(onSoundBlocked);
  soundBlockedRef.current = onSoundBlocked;

  useImperativeHandle(ref, () => ({
    setMuted: (m: boolean) => {
      try {
        if (m) playerRef.current?.mute();
        else playerRef.current?.unmute();
      } catch {}
    },
    pause: () => {
      try {
        playerRef.current?.pause();
      } catch {}
    },
    play: () => {
      try {
        playerRef.current?.play();
      } catch {}
    },
  }));

  useEffect(() => {
    let cancelled = false;
    let unsub: (() => void) | null = null;
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    loadFbSdk()
      .then((FB) => {
        if (cancelled || !boxRef.current) return;
        const onReady = (msg: any) => {
          if (msg?.type !== "video" || msg?.id !== elId) return;
          if (cancelled) return;
          playerRef.current = msg.instance;
          onControlReady?.(true);
          try {
            if (mutedRef.current) msg.instance.mute();
            else msg.instance.unmute();
          } catch {}
          // 새로고침 직후 소리 있는 재생이 막히면 소리를 끄고 재생한다(2026-12-26)
          let playing = false;
          try { msg.instance.subscribe("startedPlaying", () => { playing = true; }); } catch {}
          startTimer = setTimeout(() => {
            if (cancelled || mutedRef.current || !noGestureYet()) return;
            try {
              const before = Number(msg.instance.getCurrentPosition?.() ?? 0);
              if (playing && before > 0 && !msg.instance.isMuted?.()) return;
              msg.instance.mute();
              msg.instance.play();
              soundBlockedRef.current?.();
            } catch {}
          }, 2500);
        };
        FB.Event.subscribe("xfbml.ready", onReady);
        unsub = () => {
          try {
            FB.Event.unsubscribe("xfbml.ready", onReady);
          } catch {}
        };
        FB.XFBML.parse(boxRef.current);
      })
      .catch(() => {
        if (!cancelled) setFallback(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      unsub?.();
      playerRef.current = null;
    };
  }, [url, elId, onControlReady]);

  if (fallback) {
    return (
      <iframe
        src={facebookEmbedUrl(url, { autoplay: true, mute: muted })}
        className={`absolute inset-0 w-full h-full bg-black ${className}`}
        style={{ border: "none" }}
        allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
        allowFullScreen
        title={title ?? "Facebook 라이브"}
        data-testid="fb-player-iframe"
      />
    );
  }

  return (
    <div ref={boxRef} className={`absolute inset-0 flex items-center justify-center overflow-hidden bg-black ${className}`} data-testid="fb-player">
      <div
        id={elId}
        className="fb-video w-full"
        data-href={url}
        data-width="auto"
        data-autoplay="true"
        data-allowfullscreen="true"
        data-show-text="false"
        data-show-captions="false"
      />
    </div>
  );
});

export default FacebookPlayer;
