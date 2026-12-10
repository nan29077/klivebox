"use client";
import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
type Props = {
  active: boolean;
  playing: boolean;
  desktop: string;
  mobile: string;
  poster: string;
  mobilePoster: string;
  onPlay: () => void;
  /** 글자 없는 순수 영상 배너(2026-11-23): PC 에서도 선명한 세로 영상을 가운데에 두고 양옆은 흐린 배경으로 채운다 */
  pure?: boolean;
  framed?: boolean;
};
export default function HomeBannerVideo({
  active,
  playing,
  desktop,
  mobile,
  poster,
  mobilePoster,
  onPlay,
  pure = false,
  framed = false,
}: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [small, setSmall] = useState<boolean | null>(null),
    [ready, setReady] = useState(false),
    [blocked, setBlocked] = useState(false),
    [visible, setVisible] = useState(true);
  const [landscape, setLandscape] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 760px)"),
      sync = () => setSmall(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!shell.current || typeof IntersectionObserver === "undefined") return;
    const o = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.05 },
    );
    o.observe(shell.current);
    return () => o.disconnect();
  }, []);
  // 순수 영상 PC: 세로(모바일) 영상을 가운데에 — 가로 영상은 왼쪽이 글자 자리용 흐린 배경이라 글자 없이 쓰면 비어 보인다
  const centered = !framed && pure && small === false && Boolean(mobile);
  const source = small || centered ? mobile || desktop : desktop || mobile;
  useEffect(() => {
    setReady(false);
    setBlocked(false);
  }, [active, source]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!playing || !active || !visible) {
      video.pause();
      return;
    }
    video.muted = true;
    const result = video.play();
    let alive = true;
    result?.catch(() => {
      if (alive) setBlocked(true);
    });
    return () => {
      alive = false;
      video.pause();
    };
  }, [active, playing, visible, source, small]);
  const retry = () => {
    setBlocked(false);
    onPlay();
    ref.current?.play().catch(() => setBlocked(true));
  };
  return (
    <div
      className="landing-video"
      ref={shell}
      data-ready={ready}
      data-centered={centered || undefined}
      data-framed={framed || undefined}
      data-landscape={landscape || undefined}
      aria-hidden={!active}
    >
      <picture>
        <source media="(max-width: 760px)" srcSet={mobilePoster || poster} />
        <img
          src={poster}
          alt=""
          loading={active ? "eager" : "lazy"}
          fetchPriority={active ? "high" : "auto"}
        />
      </picture>
      {(centered || framed) && (
        // 영상이 뜨기 전·재생이 막혔을 때도 가운데에 선명한 장면을 보여 준다
        <img
          className="landing-video-front"
          src={small || centered ? mobilePoster || poster : poster}
          alt=""
          aria-hidden="true"
        />
      )}
      {active && small !== null && (
        <video
          key={source}
          ref={ref}
          src={source}
          poster={small || centered ? mobilePoster || poster : poster}
          muted
          playsInline
          loop
          preload="metadata"
          disablePictureInPicture
          onLoadedMetadata={(event) =>
            setLandscape(
              event.currentTarget.videoWidth / event.currentTarget.videoHeight >
                1.15,
            )
          }
          onPlaying={() => {
            setReady(true);
            setBlocked(false);
          }}
          onError={() => {
            setReady(false);
            setBlocked(true);
          }}
          aria-label="K 라이브 박스 라이브 현장 영상"
        />
      )}
      {active && blocked && (
        <button type="button" className="landing-video-retry" onClick={retry}>
          <Play size={15} aria-hidden />
          영상 재생하기
        </button>
      )}
    </div>
  );
}
