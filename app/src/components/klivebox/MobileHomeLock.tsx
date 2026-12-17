"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";

// 모바일 건물형 메인: 화면(건물)을 완전히 고정하고, 위아래로 끌면 새로고침만 한다.
// - 문서 스크롤·고무줄 튕김(빈 공간 노출)을 막는다.
// - 문의 창처럼 안쪽에 스크롤 영역이 있으면 그 안에서는 평소처럼 스크롤된다.
const MOBILE_QUERY = "(max-width: 720px)";
const THRESHOLD = 72;
const LOCK_CLASS = "klb-home-locked";

function insideScrollable(target: EventTarget | null, stop: Element | null) {
  let el = target instanceof Element ? target : null;
  while (el && el !== stop && el !== document.body) {
    if (el.matches("dialog[open], input, textarea, select, [contenteditable='true']")) return true;
    const style = getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1) return true;
    el = el.parentElement;
  }
  return false;
}

export default function MobileHomeLock() {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullRef = useRef(0);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    const root = document.documentElement;
    let startY = 0;
    let startX = 0;
    let tracking = false;
    let vertical: boolean | null = null;

    const setPullValue = (value: number) => {
      pullRef.current = value;
      setPull(value);
    };
    const onStart = (event: TouchEvent) => {
      if (!media.matches || event.touches.length !== 1 || insideScrollable(event.target, null)) {
        tracking = false;
        return;
      }
      tracking = true;
      vertical = null;
      startY = event.touches[0].clientY;
      startX = event.touches[0].clientX;
    };
    const onMove = (event: TouchEvent) => {
      if (!media.matches) return;
      if (!tracking) {
        // 두 손가락 확대는 허용, 스크롤 영역 안은 그대로 둔다.
        if (event.touches.length === 1 && !insideScrollable(event.target, null) && event.cancelable) event.preventDefault();
        return;
      }
      if (event.touches.length !== 1) {
        tracking = false;
        setPullValue(0);
        return;
      }
      const dy = event.touches[0].clientY - startY;
      const dx = event.touches[0].clientX - startX;
      if (vertical === null && (Math.abs(dy) > 6 || Math.abs(dx) > 6)) vertical = Math.abs(dy) >= Math.abs(dx);
      if (event.cancelable) event.preventDefault();
      if (vertical) setPullValue(Math.max(-THRESHOLD * 1.6, Math.min(THRESHOLD * 1.6, dy * 0.55)));
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (Math.abs(pullRef.current) >= THRESHOLD) {
        setRefreshing(true);
        window.location.reload();
        return;
      }
      setPullValue(0);
    };

    const apply = () => {
      root.classList.toggle(LOCK_CLASS, media.matches);
      if (!media.matches) setPullValue(0);
      else window.scrollTo(0, 0);
    };
    apply();
    media.addEventListener("change", apply);
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      root.classList.remove(LOCK_CLASS);
      media.removeEventListener("change", apply);
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  const amount = refreshing ? THRESHOLD : Math.abs(pull);
  if (!amount) return null;
  const ready = refreshing || amount >= THRESHOLD;
  const fromBottom = !refreshing && pull < 0;
  const offset = Math.min(amount, THRESHOLD) * 0.7;
  return <div
    role="status"
    aria-live="polite"
    style={{
      position: "fixed", left: "50%", zIndex: 60, display: "flex", alignItems: "center", gap: 6,
      padding: "7px 12px", borderRadius: 999, background: "#fffaf2f2", color: "#3b3127",
      boxShadow: "0 4px 14px #2a221a33", fontSize: 12, fontWeight: 700, pointerEvents: "none",
      transform: `translate(-50%, ${fromBottom ? -offset : offset}px)`,
      ...(fromBottom ? { bottom: 8 } : { top: 8 }),
      opacity: Math.min(1, amount / (THRESHOLD * 0.6)),
    }}
  >
    <RotateCw size={14} style={{ transform: `rotate(${amount * 4}deg)`, transition: refreshing ? "none" : undefined }} className={refreshing ? "animate-spin" : undefined} />
    {refreshing ? "새로고침 중…" : ready ? "놓으면 새로고침" : "당겨서 새로고침"}
  </div>;
}
