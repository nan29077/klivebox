"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import KliveboxLoader from "./KliveboxLoader";
export default function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams?.toString() ?? ""}`;
  const previous = useRef(routeKey);
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const interval = useRef<ReturnType<typeof setInterval> | null>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimers = useCallback(() => {
    if (interval.current) clearInterval(interval.current);
    for (const timer of [delay, hide, fallback])
      if (timer.current) clearTimeout(timer.current);
  }, []);
  const complete = useCallback(() => {
    clearTimers();
    setProgress(100);
    setOverlay(false);
    hide.current = setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 180);
  }, [clearTimers]);
  const start = useCallback(() => {
    clearTimers();
    setVisible(true);
    setProgress(20);
    delay.current = setTimeout(() => setOverlay(true), 160);
    interval.current = setInterval(
      () => setProgress((value) => Math.min(90, value + (90 - value) * 0.18)),
      200,
    );
    fallback.current = setTimeout(complete, 12_000);
  }, [clearTimers, complete]);
  useEffect(() => {
    if (previous.current !== routeKey) {
      previous.current = routeKey;
      complete();
    }
  }, [routeKey, complete]);
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (
        event.target as Element | null
      )?.closest<HTMLAnchorElement>("a[href]");
      if (
        !anchor ||
        anchor.hasAttribute("data-info-popup") ||
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self")
      )
        return;
      const target = new URL(anchor.href, location.href);
      if (
        target.origin !== location.origin ||
        (target.pathname === location.pathname &&
          target.search === location.search)
      )
        return;
      start();
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, [start]);
  useEffect(() => clearTimers, [clearTimers]);
  if (!visible) return null;
  return (
    <>
      <div
        className="fixed top-0 left-0 right-0 z-[9999] h-[2px]"
        aria-hidden="true"
      >
        <div
          className="h-full bg-[#0050c8] transition-all duration-200 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>
      {overlay && (
        <div className="klivebox-navigation-overlay" aria-busy="true">
          <KliveboxLoader size={84} />
        </div>
      )}
    </>
  );
}
