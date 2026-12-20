"use client";

import { Heart, Pause, Play, PictureInPicture2, Radio, Rewind, Volume2, VolumeX } from "lucide-react";

type PlaybackProps = {
  muted: boolean;
  paused: boolean;
  onMute?: () => void;
  onPause?: () => void;
  /** 자체 송출 방송 중 돌려보기(2026-12-20) — 녹화 주소가 있을 때만 넘어온다 */
  onRewind?: () => void;
  rewinding?: boolean;
  /** 휴대폰 홈·다른 앱 위 작은 창(화면 속 화면) — 지원하는 브라우저의 자체 송출만(2026-12-20) */
  onPip?: () => void;
};

export function PlaybackControls({ muted, paused, onMute, onPause, onRewind, rewinding = false, onPip }: PlaybackProps) {
  if (!onMute || !onPause) return null;
  const button = "inline-flex h-9 w-9 items-center justify-center rounded-full text-white hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:h-10 lg:w-10";
  return (
    <div role="group" aria-label="영상 재생 조작" className="inline-flex shrink-0 items-center rounded-full bg-black/60 ring-1 ring-inset ring-white/20 backdrop-blur-sm">
      {onRewind && (
        <>
          {rewinding ? (
            <button type="button" onClick={onRewind} data-testid="live-go-live" aria-label="실시간 보기" title="실시간 보기"
              className="inline-flex h-9 items-center gap-1 rounded-full bg-[#dd2448] px-2.5 text-[11px] font-bold text-white lg:h-10 lg:px-3 lg:text-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />실시간
            </button>
          ) : (
            <button type="button" onClick={onRewind} data-testid="live-rewind" aria-label="돌려보기" title="돌려보기 (지난 장면 다시 보기)"
              className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-white hover:bg-white/15 lg:h-10 lg:px-3 lg:text-xs">
              <Rewind size={15} />돌려보기
            </button>
          )}
          <span className="h-3.5 w-px bg-white/20" />
        </>
      )}
      <button className={button} type="button" onClick={onPause} aria-label={paused ? "재생" : "일시정지"} title={paused ? "재생" : "일시정지"}>
        {paused ? <Play size={17} fill="currentColor" /> : <Pause size={17} />}
      </button>
      <span className="h-3.5 w-px bg-white/20" />
      <button className={button} type="button" onClick={onMute} aria-label={muted ? "소리 켜기" : "소리 끄기"} title={muted ? "소리 켜기" : "소리 끄기"}>
        {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
      </button>
      {onPip && (
        <>
          <span className="h-3.5 w-px bg-white/20" />
          <button className={button} type="button" onClick={onPip} data-testid="live-system-pip" aria-label="작은 창으로 보기" title="작은 창으로 보기 (다른 앱을 써도 방송이 떠 있어요)">
            <PictureInPicture2 size={17} />
          </button>
        </>
      )}
    </div>
  );
}

export function LiveHeart({ count, liked, onLike, animations }: {
  count: string; liked: boolean; onLike?: () => void; animations: number[];
}) {
  return (
    <button type="button" aria-label={`좋아요 보내기, 현재 ${count}개`} title="좋아요 보내기" onClick={onLike}
      className="relative inline-flex min-h-10 min-w-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-full bg-black/50 px-1 text-white backdrop-blur-sm hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white lg:flex-row lg:gap-2 lg:px-3.5 lg:ring-1 lg:ring-inset lg:ring-white/15">
      <Heart size={18} className={liked ? "text-rose-400" : "text-white"} fill={liked ? "currentColor" : "none"} />
      <span className="text-[10px] font-semibold leading-tight tabular-nums lg:text-xs">{count}</span>
      {animations.map(id => (
        <Heart key={id} size={14} fill="currentColor" className="pointer-events-none absolute text-rose-400" style={{ animation: "float-up 1.4s ease-out forwards" }} />
      ))}
    </button>
  );
}

export function WaitingForVideo() {
  return (
    <div role="status" className="klb-waiting-for-video absolute inset-0 flex flex-col items-center justify-center gap-4 text-center text-white">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-400/10 text-blue-300 ring-1 ring-blue-300/20">
        <Radio aria-hidden size={30} strokeWidth={1.6} />
      </div>
      <p className="text-sm font-semibold text-white/85">방송 영상 연결을 기다리고 있어요</p>
    </div>
  );
}
