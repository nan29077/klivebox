"use client";

import { useEffect, useRef } from "react";
import type { LiveChatEffectEvent } from "@/lib/live/productEvents";

type Handlers = {
  /** 일시정지·재개 신호(받은 즉시 다시 읽는다) */
  onPause?: () => void;
  /** 진행자가 보낸 방송 효과 */
  onChatEffect?: (effect: LiveChatEffectEvent) => void;
};

/** 등록한 기기 외의 시청 화면과 방송 카드도 새로고침 없이 함께 바꾼다. */
export function useLiveProductEvents(code: string | undefined, refresh: () => void, handlers?: Handlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  useEffect(() => {
    if (!code || typeof EventSource === "undefined") return;
    const events = new EventSource(`/api/live?mode=product_events&code=${encodeURIComponent(code)}`);
    events.onmessage = (e) => {
      if (e.data === "pause") handlersRef.current?.onPause?.();
      refresh();
    };
    const onEffect = (e: MessageEvent) => {
      try { handlersRef.current?.onChatEffect?.(JSON.parse(e.data)); } catch {}
    };
    events.addEventListener("chat-effect", onEffect as EventListener);
    return () => {
      events.removeEventListener("chat-effect", onEffect as EventListener);
      events.close();
    };
  }, [code, refresh]);
}
