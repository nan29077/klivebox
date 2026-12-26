"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveChatEffectEvent } from "@/lib/live/productEvents";
import { COUNTDOWN_CANCEL, countdownEnd, EFFECT_DURATION_MS } from "@/lib/live/chatEffects";
import type { PlayingEffect } from "@/components/live/LiveChatEffect";

/**
 * 시청 화면의 방송 효과 재생 순서(2026-12-16)
 *  - 실시간 연결(chat-effect)과 주기 조회(최근 4개·20초) 양쪽에서 받아도 같은 효과는 한 번만
 *  - 입장 전이나 숨겨진 탭의 스티커는 건너뛴다.
 *  - 카운트다운은 대기열보다 우선하며 중간 입장과 화면 복귀 시에도 종료 시각을 지킨다.
 */
export function useLiveChatEffects(liveId: string | null, clockOffset = 0) {
  const [playing, setPlaying] = useState<PlayingEffect | null>(null);
  const seen = useRef(new Set<string>());
  const queue = useRef<LiveChatEffectEvent[]>([]);
  // 처음 받은 조회 결과(들어오기 전에 보낸 효과)는 재생하지 않고 기준으로만 삼는다
  const baselined = useRef(false);
  const busy = useRef(false);
  const countdownUntil = useRef(0);
  const countdownId = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    seen.current = new Set();
    queue.current = [];
    baselined.current = false;
    setPlaying(null);
    busy.current = false;
    countdownUntil.current = 0;
    countdownId.current = "";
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
    if (!liveId) return;
    const first = source === "poll" && !baselined.current;
    if (source === "poll") baselined.current = true;
    if (!items?.length) return;
    for (const item of items) {
      if (!item?.id || seen.current.has(item.id)) continue;
      seen.current.add(item.id);
      if (item.effect === COUNTDOWN_CANCEL) {
        // 시작보다 멈춤을 먼저 받아도 멈춘 카운트다운을 다시 띄우지 않는다.
        if (item.cancels) seen.current.add(item.cancels);
        if (item.cancels && item.cancels === countdownId.current) {
          countdownId.current = "";
          countdownUntil.current = 0;
          if (timer.current) clearTimeout(timer.current);
          busy.current = false;
          setPlaying(null);
        }
        continue;
      }
      if (item.at < countdownUntil.current) continue;
      if (item.effect === "countdown") {
        const end = countdownEnd(item);
        const remaining = Math.min(end - item.at, end - Date.now() - clockOffset);
        if (!end || remaining <= 0) continue;
        countdownUntil.current = end;
        countdownId.current = item.id;
        queue.current = [];
        if (timer.current) clearTimeout(timer.current);
        busy.current = true;
        setPlaying({ key: item.id, effect: item.effect, seconds: item.seconds,
          text: item.text, intensity: item.intensity, endAt: Date.now() + remaining });
        timer.current = setTimeout(() => {
          countdownId.current = "";
          busy.current = false;
          setPlaying(null);
          next();
        }, remaining);
        continue;
      }
      // 들어오기 전의 효과는 건너뛴다 — 늦게 들어온 사람에게 예전 효과를 틀지 않는다
      if (first) continue;
      if (typeof document !== "undefined" && document.hidden) continue;
      queue.current.push(item);
    }
    if (queue.current.length > 3) queue.current = queue.current.slice(-3);
    next();
  }, [liveId, clockOffset, next]);

  return { playing, receive };
}
