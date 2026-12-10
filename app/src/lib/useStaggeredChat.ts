"use client";

import { useEffect, useReducer, useRef } from "react";

// 폴링으로 한꺼번에 들어온 채팅(특히 YouTube 병합분)을 실시간처럼 순차 표시하는 훅.
//
// 배경: YouTube 채팅은 서버(youtube-sync)가 주기 폴링으로 DB에 병합하고, 화면은
// 5~8초 폴링(/api/live?mode=detail)으로 받아오므로 한 번에 여러 건이 도착해
// 채팅창에 일괄로 쏟아진다. 이 훅은 새로 도착한 배치를 오래된 것부터 하나씩
// 노출해 실제로 순차 입력되는 것처럼 보이게 한다.
//
// - messages 는 최신순(desc) 배열이어야 하며 id 로 식별한다 (기존 API 응답 형식 그대로)
// - 최초 로드(백로그)와 목록 전체 교체(라이브 전환)는 즉시 전부 표시
// - shouldStagger 가 false 인 메시지(예: 앱 채팅, 본인 발송)는 즉시 표시
// - 노출 간격은 배치 크기에 따라 자동 조절: windowMs 안에 큐를 소진하되 min/max 로 클램프
export interface StaggerOptions<T> {
  shouldStagger?: (msg: T) => boolean;
  windowMs?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
}

export function useStaggeredChat<T extends { id: string }>(
  messages: T[],
  options: StaggerOptions<T> = {},
): T[] {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const optsRef = useRef(options);
  optsRef.current = options;
  const visibleRef = useRef<Set<string> | null>(null);
  const queueRef = useRef<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (messages.length === 0) return;
    const { shouldStagger, windowMs = 4000, minDelayMs = 150, maxDelayMs = 700 } = optsRef.current;
    const visible = visibleRef.current;

    // 최초 로드 또는 현재 표시 목록과 전혀 겹치지 않는 전체 교체(다른 라이브로 전환)는
    // 새 메시지 배치가 아니라 화면 초기화 → 백로그를 즉시 전부 표시
    if (!visible || !messages.some((m) => visible.has(m.id))) {
      visibleRef.current = new Set(messages.map((m) => m.id));
      queueRef.current = [];
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      rerender();
      return;
    }

    // 장시간 방송에서 Set 이 무한히 커지지 않도록 현재 목록에 없는 id 정리
    if (visible.size > 400) {
      const current = new Set(messages.map((m) => m.id));
      for (const id of Array.from(visible)) if (!current.has(id)) visible.delete(id);
    }

    // messages 는 최신순(desc) — 새 메시지를 오래된 것부터 처리
    const queued = new Set(queueRef.current);
    const fresh = messages.filter((m) => !visible.has(m.id) && !queued.has(m.id)).reverse();
    if (fresh.length === 0) return;

    let instantAdded = false;
    for (const m of fresh) {
      if (shouldStagger && !shouldStagger(m)) {
        visible.add(m.id);
        instantAdded = true;
      } else {
        queueRef.current.push(m.id);
      }
    }
    if (instantAdded) rerender();

    if (!timerRef.current && queueRef.current.length > 0) {
      const nextDelay = () =>
        Math.min(maxDelayMs, Math.max(minDelayMs, Math.floor(windowMs / (queueRef.current.length + 1))));
      const tick = () => {
        const id = queueRef.current.shift();
        if (id) {
          visibleRef.current?.add(id);
          rerender();
        }
        timerRef.current = queueRef.current.length > 0 ? setTimeout(tick, nextDelay()) : null;
      };
      timerRef.current = setTimeout(tick, nextDelay());
    }
  }, [messages]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  // 훅 최초 실행 전(visible 미설정)에는 원본을 그대로 보여줘 백로그 깜빡임을 없앤다
  const visible = visibleRef.current;
  return visible ? messages.filter((m) => visible.has(m.id)) : messages;
}
