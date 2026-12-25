"use client";

import { useEffect, useRef } from "react";
import type { LiveChatEffectEvent } from "@/lib/live/productEvents";

type Handlers = {
  /** 일시정지·재개 신호(받은 즉시 다시 읽는다) */
  onPause?: () => void;
  /** 진행자가 보낸 방송 효과 */
  onChatEffect?: (effect: LiveChatEffectEvent) => void;
  /** 새 채팅(2026-12-22) — 화면에 그릴 내용이 그대로 온다 */
  onChat?: (messages: any[]) => void;
  /** 게임 상태가 바뀜(2026-12-22) */
  onGame?: () => void;
};

/** 등록한 기기 외의 시청 화면과 방송 카드도 새로고침 없이 함께 바꾼다. */
export function useLiveProductEvents(code: string | undefined, refresh: () => void, handlers?: Handlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const watchEffects = !!handlers?.onChatEffect;
  useEffect(() => {
    if (!code || typeof EventSource === "undefined") return;
    const events = new EventSource(`/api/live?mode=product_events&code=${encodeURIComponent(code)}${watchEffects ? "&effects=1" : ""}`);
    events.onmessage = (e) => {
      if (e.data === "pause") handlersRef.current?.onPause?.();
      refresh();
    };
    const onEffect = (e: MessageEvent) => {
      try { handlersRef.current?.onChatEffect?.(JSON.parse(e.data)); } catch {}
    };
    const onChat = (e: MessageEvent) => {
      try {
        const list = JSON.parse(e.data);
        if (Array.isArray(list)) handlersRef.current?.onChat?.(list);
      } catch {}
    };
    const onGame = () => handlersRef.current?.onGame?.();
    events.addEventListener("chat-effect", onEffect as EventListener);
    events.addEventListener("chat", onChat as EventListener);
    events.addEventListener("game", onGame);
    return () => {
      events.removeEventListener("chat-effect", onEffect as EventListener);
      events.removeEventListener("chat", onChat as EventListener);
      events.removeEventListener("game", onGame);
      events.close();
    };
  }, [code, refresh, watchEffects]);
}
