"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  X,
} from "lucide-react";
import {
  nextLiveIndex,
  swipeLiveDirection,
  type MallLiveView,
} from "@/lib/mall/live-types";
import "./mall-watch.css";
/** 몰에서 기존 채팅·상품 시청 화면으로 들어온 경우에도 자체 송출 방송 사이를 이동한다. */
export default function MallWatchNavigation({
  currentCode,
}: {
  currentCode: string;
}) {
  const router = useRouter(),
    [enabled, setEnabled] = useState(false),
    [mobile, setMobile] = useState(false),
    [lives, setLives] = useState<MallLiveView[]>([]),
    [guide, setGuide] = useState(false),
    [busy, setBusy] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null),
    navigating = useRef(false);
  useEffect(() => {
    setEnabled(new URLSearchParams(location.search).get("from") === "mall");
    const media = matchMedia("(max-width:1023px)");
    const sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    navigating.current = false;
    setBusy(false);
  }, [currentCode]);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const controller = new AbortController();
    const load = async () => {
      try {
        const r = await fetch("/api/mall/live", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (r.ok) {
          const d = await r.json();
          if (!disposed) setLives(d.lives);
        }
      } catch {}
    };
    load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 15000);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(t);
    };
  }, [enabled]);
  useEffect(() => {
    if (!enabled || !mobile || lives.length < 2) return;
    try {
      if (sessionStorage.getItem("brandmall-watch-swipe-guide")) return;
      sessionStorage.setItem("brandmall-watch-swipe-guide", "1");
    } catch {}
    setGuide(true);
    const t = setTimeout(() => setGuide(false), 5500);
    return () => clearTimeout(t);
  }, [enabled, mobile, lives.length]);
  const index = Math.max(
    0,
    lives.findIndex((l) => l.code === currentCode),
  );
  const move = (direction: number) => {
    if (lives.length < 2 || navigating.current) return;
    const next = lives[nextLiveIndex(index, direction, lives.length)];
    if (!next) return;
    navigating.current = true;
    setBusy(true);
    setGuide(false);
    router.replace(
      "/live/" + encodeURIComponent(next.code) + "/watch?from=mall",
      { scroll: false },
    );
  };
  const moveRef = useRef(move);
  moveRef.current = move;
  useEffect(() => {
    if (!enabled) return;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        el?.closest(
          "input,textarea,select,[contenteditable=true],[role=dialog]",
        )
      )
        return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        moveRef.current(-1);
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        moveRef.current(1);
      }
    };
    const start = (e: TouchEvent) => {
      if (!mobile || e.touches.length !== 1) return;
      const el = e.target as HTMLElement;
      if (
        !el.closest("[data-mall-live-video]") ||
        el.closest("button,a,input,textarea,select")
      )
        return;
      touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const moving = (e: TouchEvent) => {
      if (!touch.current || !mobile || lives.length < 2) return;
      if (Math.abs(e.touches[0].clientY - touch.current.y) > 40)
        e.preventDefault();
    };
    const end = (e: TouchEvent) => {
      if (!touch.current || !e.changedTouches[0]) return;
      const d = swipeLiveDirection(touch.current, {
        x: e.changedTouches[0].clientX,
        y: e.changedTouches[0].clientY,
      });
      touch.current = null;
      if (d) moveRef.current(d);
    };
    const cancel = () => {
      touch.current = null;
    };
    document.addEventListener("keydown", key);
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", moving, { passive: false });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", cancel);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", moving);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, [enabled, mobile, lives.length]);
  if (!enabled) return null;
  return (
    <>
      <nav className="mall-watch-nav" aria-label="자체 송출 라이브 전환">
        <button
          type="button"
          onClick={() => move(-1)}
          disabled={lives.length < 2 || busy}
          aria-label="이전 자체 송출 라이브"
          title="이전 라이브"
        >
          <ChevronLeft />
        </button>
        <button
          type="button"
          onClick={() => move(1)}
          disabled={lives.length < 2 || busy}
          aria-label="다음 자체 송출 라이브"
          title="다음 라이브"
        >
          <ChevronRight />
        </button>
      </nav>
      <Link href="/mall/live" className="mall-watch-back">
        <LayoutGrid size={14} />
        전체 라이브
        {lives.length > 0 && (
          <span>
            {index + 1}/{lives.length}
          </span>
        )}
      </Link>
      {guide &&
        createPortal(
          <div
            className="mall-watch-guide"
            role="dialog"
            aria-label="위로 넘겨 라이브 탐색"
          >
            <button
              type="button"
              className="mall-watch-guide-close"
              onClick={() => setGuide(false)}
              aria-label="안내 닫기"
            >
              <X />
            </button>
            <div className="mall-watch-gesture">
              <ArrowUp />
              <span />
            </div>
            <h2>위로 올려 보세요</h2>
            <p>
              다음 자체 송출 라이브를 바로 만나보세요.
              <br />
              방송 화면을 위아래로 넘기면 전환됩니다.
            </p>
            <button
              type="button"
              onClick={() => setGuide(false)}
              className="mall-watch-guide-confirm"
            >
              알겠어요
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
