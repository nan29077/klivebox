"use client";

import { useEffect } from "react";

/** 등록한 기기 외의 시청 화면과 방송 카드도 새로고침 없이 함께 바꾼다. */
export function useLiveProductEvents(code: string | undefined, refresh: () => void) {
  useEffect(() => {
    if (!code || typeof EventSource === "undefined") return;
    const events = new EventSource(`/api/live?mode=product_events&code=${encodeURIComponent(code)}`);
    events.onmessage = refresh;
    return () => events.close();
  }, [code, refresh]);
}
