"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** 옵션 안내, 줄바꿈과 기기 안전 영역을 포함한 실제 하단 바 높이만큼만 본문 끝을 비운다. */
export default function ProductActionBar({ children, className, catalog = false }: {
  children: ReactNode;
  className: string;
  catalog?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = ref.current;
    const surface = bar?.closest<HTMLElement>(".public-app-surface, .hq-legacy");
    if (!bar || !surface) return;
    const syncHeight = () => surface.style.setProperty("--product-buy-height", bar.offsetHeight + "px");
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      surface.style.removeProperty("--product-buy-height");
    };
  }, []);

  return (
    <div ref={ref} data-product-action-bar data-product-buy-bar={catalog ? undefined : true} className={className}>
      {children}
    </div>
  );
}
