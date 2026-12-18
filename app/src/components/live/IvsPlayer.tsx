"use client";

// Amazon IVS 재생 플레이어 (자체 송출 라이브·녹화 다시보기 공용).
// - IVS Player SDK 를 CDN 에서 로드해 HLS 를 재생. SDK 미지원/로드 실패 시 Safari 네이티브 HLS 로 폴백.
// - 부모는 ref 로 mute/pause 를 제어한다 (시청 페이지의 소리·일시정지 버튼).
// - 방송 전/송출 끊김이면 "방송 준비 중" 안내를 덮어 보여 주고 20초마다 재접속을 시도한다.

import { useBrandAsset } from "@/components/shared/BrandProvider";
import { type ReactNode, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Radio } from "lucide-react";
import KliveboxLoader from "@/components/shared/KliveboxLoader";

const IVS_PLAYER_VERSION = process.env.NEXT_PUBLIC_IVS_PLAYER_VERSION || "1.40.0";
const IVS_PLAYER_SRC = `https://player.live-video.net/${IVS_PLAYER_VERSION}/amazon-ivs-player.min.js`;

export type IvsPlayerHandle = {
  setMuted: (muted: boolean) => void;
  pause: () => void;
  play: () => void;
};

type Props = {
  src: string;
  /** 지난 방송(녹화) 재생이면 true — 오프라인 안내 대신 종료 안내 */
  isVod?: boolean;
  muted?: boolean;
  title?: string;
  className?: string;
  bufferingIndicator?: ReactNode;
  /** 재생 위치(초)를 알려 준다 — 녹화 다시보기 채팅 동기화용 */
  onTimeUpdate?: (seconds: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onControlReady?: (ready: boolean) => void;
  /** 대문 미리보기(2026-12-16): 화질을 480p 이하로 제한하고, 잠금화면 재생 정보는 넣지 않는다 */
  preview?: boolean;
};

/** 휴대폰 잠금화면·재생 알림에 보여 줄 정사각형 로고(2026-12-16) */
function setMediaSession(title: string | undefined, artwork: string) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title || "라이브 방송",
      artist: "K-livebox",
      artwork: [{ src: artwork, sizes: "512x512", type: "image/png" }],
    });
  } catch {}
}

/** 미리보기 화질 제한 — 480p 이하 중 가장 좋은 화질로 고정한다 */
function capQuality(player: any) {
  try {
    const qualities: { height?: number }[] = player.getQualities?.() ?? [];
    const allowed = qualities.filter(q => (q.height ?? 0) > 0 && (q.height ?? 0) <= 480).sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
    if (allowed[0]) {
      player.setAutoQualityMode?.(false);
      player.setQuality?.(allowed[0]);
    }
  } catch {}
}

let sdkPromise: Promise<any> | null = null;
function loadIvsSdk(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  const w = window as any;
  if (w.IVSPlayer) return Promise.resolve(w.IVSPlayer);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = IVS_PLAYER_SRC;
    s.async = true;
    s.onload = () => (w.IVSPlayer ? resolve(w.IVSPlayer) : reject(new Error("IVSPlayer 전역 없음")));
    s.onerror = () => { sdkPromise = null; reject(new Error("IVS Player SDK 로드 실패")); };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

const IvsPlayer = forwardRef<IvsPlayerHandle, Props>(function IvsPlayer(
  { src, isVod = false, muted = false, title, className = "", bufferingIndicator, onTimeUpdate, onPlayingChange, onControlReady, preview = false },
  ref,
) {
  const artwork = useBrandAsset("media-artwork-512.png");
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<any>(null);
  const [mode, setMode] = useState<"loading" | "sdk" | "native" | "unsupported">("loading");
  const [offline, setOffline] = useState(false);
  const [buffering, setBuffering] = useState(true);
  useEffect(() => {
    if (offline || mode === "unsupported") onControlReady?.(false);
  }, [offline, mode, onControlReady]);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const titleRef = useRef(title);
  titleRef.current = title;

  // ── 초기화 ────────────────────────────────────────────────
  useEffect(() => {
    let disposed = false;
    const video = videoRef.current;
    if (!video) return;

    const startNativePlayback = () => {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src;
        video.muted = mutedRef.current;
        video.play().catch(() => {});
        setMode("native");
        setBuffering(false);
      } else {
        setMode("unsupported");
        setBuffering(false);
      }
    };

    loadIvsSdk()
      .then((IVSPlayer) => {
        if (disposed) return;
        if (!IVSPlayer.isPlayerSupported) { startNativePlayback(); return; }
        const player = IVSPlayer.create();
        playerRef.current = player;
        player.attachHTMLVideoElement(video);
        player.setAutoplay(true);
        player.setMuted(mutedRef.current);
        player.setLiveLowLatencyEnabled(true);
        const { PlayerState, PlayerEventType } = IVSPlayer;
        player.addEventListener(PlayerState.PLAYING, () => {
          setOffline(false); setBuffering(false); onPlayingChange?.(true);
          if (preview) capQuality(player); else setMediaSession(titleRef.current, artwork);
        });
        if (preview) player.addEventListener(PlayerState.READY, () => capQuality(player));
        player.addEventListener(PlayerState.BUFFERING, () => setBuffering(true));
        player.addEventListener(PlayerState.IDLE, () => onPlayingChange?.(false));
        player.addEventListener(PlayerState.ENDED, () => { onPlayingChange?.(false); if (!isVod) setOffline(true); });
        player.addEventListener(PlayerEventType.ERROR, (err: any) => {
          // 404/정지(송출 전)·네트워크 오류 → 오프라인 안내 후 재시도
          setBuffering(false);
          setOffline(true);
          if (process.env.NODE_ENV !== "production") console.warn("[IvsPlayer]", err?.type, err?.code, err?.message);
        });
        player.addEventListener(PlayerEventType.TIME_UPDATE, (t: number) => onTimeUpdate?.(t));
        player.load(src);
        player.play();
        setMode("sdk");
      })
      .catch(() => { if (!disposed) startNativePlayback(); });

    return () => {
      disposed = true;
      try { playerRef.current?.delete?.(); } catch {}
      playerRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
    // src 가 바뀌면 플레이어를 다시 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, isVod]);

  // ── 오프라인이면 20초마다 재접속 (방송 시작 대기·송출 끊김 복구) ──
  useEffect(() => {
    if (!offline || isVod) return;
    const t = setInterval(() => {
      const p = playerRef.current;
      if (p) { try { p.load(src); p.play(); } catch {} }
      else if (videoRef.current && mode === "native") { videoRef.current.src = src; videoRef.current.play().catch(() => {}); }
    }, 20000);
    return () => clearInterval(t);
  }, [offline, isVod, src, mode]);

  // ── 외부 제어 ────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    setMuted: (m) => {
      playerRef.current?.setMuted?.(m);
      if (videoRef.current) videoRef.current.muted = m;
    },
    pause: () => { playerRef.current?.pause?.(); videoRef.current?.pause(); },
    play: () => { playerRef.current?.play?.(); videoRef.current?.play().catch(() => {}); },
  }), []);

  useEffect(() => {
    playerRef.current?.setMuted?.(muted);
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  // 네이티브 재생 시 시간 콜백
  useEffect(() => {
    if (mode !== "native" || !onTimeUpdate) return;
    const v = videoRef.current;
    if (!v) return;
    const h = () => onTimeUpdate(v.currentTime);
    v.addEventListener("timeupdate", h);
    return () => v.removeEventListener("timeupdate", h);
  }, [mode, onTimeUpdate]);

  return (
    <div className={`absolute inset-0 bg-black ${className}`}>
      <video
        ref={videoRef}
        className="w-full h-full object-contain"
        onCanPlay={() => onControlReady?.(true)}
        onPlaying={() => { onControlReady?.(true); if (!preview) setMediaSession(titleRef.current, artwork); }}
        playsInline
        autoPlay
        muted={muted}
        title={title}
        controls={isVod}
      />
      {(buffering && !offline) && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          {bufferingIndicator ?? (<div className="rounded-2xl bg-white/95 px-5 py-4"><KliveboxLoader size={48} /></div>)}
        </div>
      )}
      {mode === "unsupported" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black text-white/70 text-xs px-6 text-center">
          <Radio size={36} className="text-gray-600" />
          이 브라우저에서는 재생할 수 없습니다. 최신 Chrome·Safari 를 이용해 주세요.
        </div>
      )}
      {offline && mode !== "unsupported" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-gray-900 to-black text-center px-6">
          <Radio size={40} className="text-gray-600" />
          <p className="text-white font-bold text-sm">{isVod ? "다시보기를 불러오지 못했습니다" : "방송 준비 중입니다"}</p>
          <p className="text-white/40 text-xs">{isVod ? "녹화 파일이 아직 처리 중이거나 삭제되었습니다" : "셀러가 송출을 시작하면 자동으로 연결됩니다"}</p>
        </div>
      )}
    </div>
  );
});

export default IvsPlayer;
