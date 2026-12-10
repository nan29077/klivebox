"use client";

import { useEffect, useRef, type RefObject } from "react";

// 채팅 목록을 새 메시지가 오면 맨 아래로 내리되,
// 사용자가 위로 끌어올려 지난 채팅을 읽는 중이면 끌어내리지 않는다.
// latestKey 는 목록 맨 끝(최신) 메시지가 바뀔 때 달라지는 값(예: 최신 메시지 id)을 넘긴다.
export function useChatAutoScroll(ref: RefObject<HTMLElement | null>, latestKey: unknown, thresholdPx = 40) {
  const stickRef = useRef(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= thresholdPx;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [ref, thresholdPx]);

  useEffect(() => {
    const el = ref.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [ref, latestKey]);
}
