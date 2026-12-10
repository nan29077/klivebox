"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
export type PreviewViewport = "desktop" | "mobile" | "wide";
/** 와이드 모드도 실제 iframe 뷰포트를 2560×960으로 만들어 picture 선택까지 재현한다. */
export default function SitePreviewFrame({
  mode,
  frameRef,
  onLoad,
}: {
  mode: PreviewViewport;
  frameRef: RefObject<HTMLIFrameElement | null>;
  onLoad: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1024, height: 768 });
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const width =
    mode === "wide"
      ? 2560
      : mode === "mobile"
        ? Math.min(390, size.width)
        : size.width;
  const height = mode === "wide" ? 960 : size.height;
  const scale =
    mode === "wide" ? Math.min(1, size.width / width, size.height / height) : 1;
  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
      <iframe
        ref={frameRef}
        onLoad={onLoad}
        title="사이트 디자인 미리보기"
        src="/site-preview?design=E"
        className="absolute left-1/2 top-0 border-0 bg-white"
        style={{
          width,
          height,
          transform: `translateX(-50%) scale(${scale})`,
          transformOrigin: "top center",
        }}
      />
    </div>
  );
}
