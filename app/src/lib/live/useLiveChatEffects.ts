"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveChatEffectEvent } from "@/lib/live/productEvents";
import { EFFECT_DURATION_MS } from "@/lib/live/chatEffects";
import type { PlayingEffect } from "@/components/live/LiveChatEffect";

/**
 * 시청 화면의 방송 효과 재생 순서(2026-12-16)
 *  - 실시간 연결(chat-effect)과 주기 조회(최근 4개·20초) 양쪽에서 받아도 같은 효과는 한 번만
 *  - 들어오기 전에 보낸 효과는 건너뛴다
 *  - 탭이 가려져 있으면 재생하지 않는다
 *  - 한 번에 하나씩 3.6초
 */
export function useLiveChatEffects(liveId: string | null) {
  const [playing, setPlaying] = useState<PlayingEffect | null>(null);
  const seen = useRef(new Set<string>());
  const queue = useRef<LiveChatEffectEvent[]>([]);
  // 처음 받은 조회 결과(들어오기 전에 보낸 효과)는 재생하지 않고 기준으로만 삼는다
  const baselined = useRef(false);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    seen.current = new Set();
    queue.current = [];
    baselined.current = false;
    setPlaying(null);
    busy.current = false;
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [liveId]);

  const next = useCallback(() => {
    if (busy.current) return;
    const item = queue.current.shift();
    if (!item) return;
    if (typeof document !== "undefined" && document.hidden) { queue.current = []; return; }
    busy.current = true;
    setPlaying({ key: item.id, effect: item.effect, text: item.text, intensity: item.intensity });
    timer.current = setTimeout(() => {
      busy.current = false;
      setPlaying(null);
      next();
    }, EFFECT_DURATION_MS);
  }, []);

  const receive = useCallback((items: LiveChatEffectEvent[] | null | undefined, source: "poll" | "live" = "poll") => {
    const first = source === "poll" && !baselined.current;
    if (source === "poll") baselined.current = true;
    if (!items?.length) return;
    for (const item of items) {
      if (!item?.id || seen.current.has(item.id)) continue;
      seen.current.add(item.id);
      // 들어오기 전의 효과는 건너뛴다 — 늦게 들어온 사람에게 예전 효과를 틀지 않는다
      if (first) continue;
      if (typeof document !== "undefined" && document.hidden) continue;
      queue.current.push(item);
    }
    if (queue.current.length > 3) queue.current = queue.current.slice(-3);
    next();
  }, [next]);

  return { playing, receive };
}
