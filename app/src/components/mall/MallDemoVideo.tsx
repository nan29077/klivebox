"use client";
// 미리보기 라이브 예시 재생기 — 일반 영상 파일(mp4)을 라이브처럼 반복 재생한다.
// IvsPlayer 와 같은 조작(소리·일시정지)을 제공해 라이브 화면에서 그대로 바꿔 쓸 수 있다.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { IvsPlayerHandle } from "@/components/live/IvsPlayer";

type Props = { src: string; muted?: boolean; title?: string; poster?: string | null; onPlayingChange?: (playing: boolean) => void };

const MallDemoVideo = forwardRef<IvsPlayerHandle, Props>(function MallDemoVideo({ src, muted = true, title, poster, onPlayingChange }, ref) {
  const v = useRef<HTMLVideoElement>(null);
  useImperativeHandle(ref, () => ({
    setMuted: (m) => { if (v.current) v.current.muted = m; },
    pause: () => v.current?.pause(),
    play: () => { v.current?.play().catch(() => {}); },
  }), []);
  useEffect(() => {
    if (v.current) v.current.muted = muted;
  }, [muted]);
  useEffect(() => {
    v.current?.play().catch(() => {});
  }, [src]);
  return (
    <div className="absolute inset-0 bg-black">
      <video
        ref={v}
        src={src}
        poster={poster ?? undefined}
        className="h-full w-full object-cover"
        playsInline
        autoPlay
        loop
        muted={muted}
        title={title}
        onPlaying={() => onPlayingChange?.(true)}
        onPause={() => onPlayingChange?.(false)}
      />
    </div>
  );
});

export default MallDemoVideo;

/** 예시 영상(mp4)인지 — 라이브 화면에서 IVS 대신 이 재생기로 튼다 */
export const isDemoVideo = (url: string) => /\/mall\/live-demo\/.+\.mp4$/.test(url);
