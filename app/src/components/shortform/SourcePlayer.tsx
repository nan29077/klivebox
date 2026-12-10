"use client";
// 편집 화면용 원본 플레이어 — mp4 는 기본 video, 녹화 VOD(HLS)는 IVS 플레이어(사파리는 기본 재생)로 연다.
// 부모가 seek/play/pause 를 직접 제어하고, 현재 위치를 계속 알려 준다.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

const IVS_SRC = `https://player.live-video.net/${process.env.NEXT_PUBLIC_IVS_PLAYER_VERSION || "1.40.0"}/amazon-ivs-player.min.js`;
let sdk: Promise<any> | null = null;
function loadSdk() {
  const w = window as any;
  if (w.IVSPlayer) return Promise.resolve(w.IVSPlayer);
  if (sdk) return sdk;
  sdk = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = IVS_SRC;
    s.async = true;
    s.onload = () => (w.IVSPlayer ? resolve(w.IVSPlayer) : reject(new Error("no IVSPlayer")));
    s.onerror = () => ((sdk = null), reject(new Error("IVS SDK 로드 실패")));
    document.head.appendChild(s);
  });
  return sdk;
}

export type SourcePlayerHandle = { seek: (t: number) => void; play: () => void; pause: () => void; time: () => number; playing: () => boolean };

const SourcePlayer = forwardRef<SourcePlayerHandle, {
  src: string;
  className?: string;
  style?: React.CSSProperties;
  muted?: boolean;
  onTime?: (t: number) => void;
  onDuration?: (d: number) => void;
  onPlayingChange?: (p: boolean) => void;
}>(function SourcePlayer({ src, className, style, muted, onTime, onDuration, onPlayingChange }, ref) {
  const video = useRef<HTMLVideoElement>(null);
  const player = useRef<any>(null);
  const [error, setError] = useState("");
  const isHls = /\.m3u8(\?|$)/i.test(src);

  useImperativeHandle(ref, () => ({
    seek: (t) => {
      if (player.current) player.current.seekTo(Math.max(0, t));
      else if (video.current) video.current.currentTime = Math.max(0, t);
    },
    play: () => {
      if (player.current) player.current.play();
      else video.current?.play().catch(() => {});
    },
    pause: () => (player.current ? player.current.pause() : video.current?.pause()),
    time: () => (player.current ? player.current.getPosition() : video.current?.currentTime ?? 0),
    playing: () => (player.current ? !player.current.isPaused() : !!video.current && !video.current.paused),
  }));

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    setError("");
    let disposed = false;
    if (!isHls || v.canPlayType("application/vnd.apple.mpegurl")) {
      v.src = src;
      return () => {
        v.removeAttribute("src");
        v.load();
      };
    }
    loadSdk()
      .then((IVS) => {
        if (disposed) return;
        if (!IVS.isPlayerSupported) return setError("이 브라우저는 녹화 영상 재생을 지원하지 않아요. 크롬·사파리 최신 버전을 써 주세요.");
        const p = IVS.create();
        p.attachHTMLVideoElement(v);
        p.load(src);
        player.current = p;
      })
      .catch(() => setError("영상 플레이어를 불러오지 못했어요."));
    return () => {
      disposed = true;
      try {
        player.current?.delete();
      } catch {}
      player.current = null;
    };
  }, [src, isHls]);

  useEffect(() => {
    if (video.current) video.current.muted = !!muted;
  }, [muted]);

  return (
    <div className="relative h-full w-full">
      <video
        ref={video}
        className={className}
        style={style}
        playsInline
        preload="metadata"
        onTimeUpdate={(e) => onTime?.(player.current ? player.current.getPosition() : e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => onDuration?.(player.current ? player.current.getDuration() : e.currentTarget.duration)}
        onDurationChange={(e) => {
          const d = player.current ? player.current.getDuration() : e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) onDuration?.(d);
        }}
        onPlay={() => onPlayingChange?.(true)}
        onPause={() => onPlayingChange?.(false)}
      />
      {error && <div className="absolute inset-0 grid place-items-center bg-black/70 p-4 text-center text-xs text-white">{error}</div>}
    </div>
  );
});

export default SourcePlayer;
