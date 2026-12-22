"use client";
import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { Gamepad2, X } from "lucide-react";
import { Party } from "./Party";
import type { SceneEvent } from "@/lib/gameStudio";
import { GAME_CHANGED_EVENT } from "@/lib/live/gameEvent";
import { gameDelayMs, gamePollMs } from "@/lib/live/delayedGame";

const Join = dynamic(() => import("@/components/shared/GameJoinClient"), { ssr: false });
type Active = {
  id: string;
  roundId: string;
  open: boolean;
  running?: boolean;
  title: string;
  event?: SceneEvent;
  offset: number;
  summary?: string;
};
/** 영상에 맞춰 늦게 보여 줄 부분(축하 효과·당첨 결과) */
type Shown = { id: string; roundId: string; event?: SceneEvent; offset: number; summary?: string };

// 참여 버튼은 바로, 결과는 시청자가 보는 영상만큼 늦춰 보여 준다(2026-12-22).
export default function WatchGame({ code, compact = false, videoDelay }: {
  code?: string; compact?: boolean; videoDelay?: () => number | null;
}) {
  const { data: session, status } = useSession();
  const [game, set] = useState<Active | null>(null),
    [shown, show] = useState<Shown | null>(null),
    [panel, open] = useState<string | null>(null);
  const delayRef = useRef(videoDelay);
  delayRef.current = videoDelay;
  useEffect(() => {
    set(null);
    show(null);
    if (!code) return;
    let last = Date.now();
    let alive = true,
      busy = false,
      again = false,
      running = false,
      changedAt = Date.now(),
      signature = "",
      seq = 0,
      applied = 0,
      timer: any;
    const waiting = new Set<ReturnType<typeof setTimeout>>();
    // 영상 지연만큼 기다렸다 보여 준다. 지연 값이 줄어도 옛 결과가 새 결과를 덮지 않게 순서를 지킨다.
    function present(next: Shown | null) {
      const delay = gameDelayMs(delayRef.current?.());
      const order = ++seq;
      const apply = () => {
        if (!alive || order < applied) return;
        applied = order;
        show(next && { ...next, offset: next.offset - delay });
      };
      if (!delay) return apply();
      const t = setTimeout(() => { waiting.delete(t); apply(); }, delay);
      waiting.add(t);
    }
    async function refresh() {
      clearTimeout(timer);
      // 보고 있지 않은 탭은 묻지 않는다. 다시 볼 때 바로 확인한다.
      if (document.hidden) return;
      if (busy) { again = true; return; }
      busy = true;
      try {
        const res = await fetch("/api/live/" + encodeURIComponent(code!) + "/active-game", {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        const { game: g, serverTime } = await res.json();
        last = Date.now();
        if (!alive) return;
        const offset = serverTime - Date.now();
        running = !!(g?.running || g?.open);
        const now = JSON.stringify(g && [g.roundId, g.open, g.running, g.event?.id, g.summary]);
        if (now !== signature) { signature = now; changedAt = Date.now(); }
        set(g ? { ...g, offset } : null);
        present(g ? { id: g.id, roundId: g.roundId, event: g.event, offset, summary: g.summary } : null);
      } catch {
        if (alive && Date.now() - last > 20000) { set(null); show(null); }
      } finally {
        busy = false;
        if (alive) {
          timer = setTimeout(refresh, again ? 0 : gamePollMs(running, Date.now() - changedAt));
          again = false;
        }
      }
    }
    const changed = () => { changedAt = Date.now(); void refresh(); };
    const visible = () => { if (!document.hidden) void refresh(); };
    void refresh();
    window.addEventListener(GAME_CHANGED_EVENT, changed);
    document.addEventListener("visibilitychange", visible);
    return () => {
      alive = false;
      clearTimeout(timer);
      waiting.forEach(clearTimeout);
      window.removeEventListener(GAME_CHANGED_EVENT, changed);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [code]);
  useEffect(() => {
    open(null);
  }, [game?.roundId, game?.id]);
  useEffect(() => {
    if (!panel) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") open(null);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [panel]);
  if (!game && !shown) return null;
  return (
    <>
      {game?.open && (
        <button
          className={"kbg-join-btn " + (compact ? "kbg-short" : "")}
          title={game.title}
          onClick={() => open(game.id)}
        >
          <Gamepad2 size={17} />
          게임 참여{compact ? "" : " · " + game.title}
        </button>
      )}
      {createPortal(
        <>
          {!panel && (
            <div style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 90 }}>
              <Party event={shown?.event} offset={shown?.offset} />
              {shown?.summary && <div className="kbg-summary">{shown.summary}</div>}
            </div>
          )}
          {panel && game && (
            <div role="dialog" aria-label="라이브 게임 참여" className="kbg-dialog">
              <button type="button" aria-label="게임 닫기" onClick={() => open(null)}>
                <X size={18} />
              </button>
              {status !== "loading" && (
                <Join
                  game={{ id: panel }}
                  isMember={!!session?.user?.id}
                  defaultName=""
                  via="click"
                  roundId={game.roundId}
                />
              )}
            </div>
          )}
        </>,
        document.body,
      )}
    </>
  );
}
