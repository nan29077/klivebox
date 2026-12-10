"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import type { MallBannerView } from "@/lib/mall/types";
export default function BannerSlider({
  banners,
}: {
  banners: MallBannerView[];
}) {
  const [index, setIndex] = useState(0),
    [paused, setPaused] = useState(false),
    [hovered, setHovered] = useState(false),
    [reduced, setReduced] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const len = banners.length;
  useEffect(() => {
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(m.matches);
    const sync = () => setReduced(m.matches);
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (len < 2 || paused || hovered || reduced) return;
    const t = setInterval(() => setIndex((x) => (x + 1) % len), 6000);
    return () => clearInterval(t);
  }, [len, paused, hovered, reduced]);
  if (!len) return null;
  const i = index % len,
    b = banners[i],
    go = (d: number) => setIndex((x) => (x + d + len) % len);
  return (
    <section
      className="mall-hero"
      aria-roledescription="캐러셀"
      aria-label="추천 기획전"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setHovered(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHovered(false);
      }}
      onTouchStart={(e) => {
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const dx = e.changedTouches[0].clientX - touch.current.x,
          dy = e.changedTouches[0].clientY - touch.current.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy))
          go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <div
        className="mall-hero-slide"
        aria-live={paused || reduced ? "polite" : "off"}
      >
        <picture>
          <source
            media="(max-width:767px)"
            srcSet={b.mobileImageUrl ?? b.imageUrl}
          />
          <img
            className="mall-hero-photo"
            src={b.imageUrl}
            alt=""
            fetchPriority={i === 0 ? "high" : "auto"}
          />
        </picture>
        <div className="mall-hero-copy">
          <p className="mall-eyebrow">A LITTLE MORE, JUST FOR CREW</p>
          <h1>{b.title}</h1>
          {b.subtitle && <p>{b.subtitle}</p>}
          {b.linkUrl && (
            <Link href={b.linkUrl} className="mall-btn">
              기획전 둘러보기
            </Link>
          )}
        </div>
      </div>
      {len > 1 && (
        <div className="mall-hero-controls">
          <div className="mall-hero-track">
            {banners.map((x, n) => (
              <button
                type="button"
                key={x.id}
                aria-label={n + 1 + "번 배너 보기"}
                aria-pressed={n === i}
                className={n === i ? "active" : ""}
                onClick={() => setIndex(n)}
              />
            ))}
          </div>
          <span>
            <b>{String(i + 1).padStart(2, "0")}</b> /{" "}
            {String(len).padStart(2, "0")}
          </span>
          <button type="button" onClick={() => go(-1)} aria-label="이전 배너">
            <ChevronLeft />
          </button>
          <button type="button" onClick={() => go(1)} aria-label="다음 배너">
            <ChevronRight />
          </button>
          <button
            type="button"
            onClick={() => setPaused((x) => !x)}
            aria-label={paused ? "배너 자동 재생" : "배너 일시 정지"}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        </div>
      )}
    </section>
  );
}
