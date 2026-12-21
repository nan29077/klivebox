"use client";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { Gamepad2, X } from "lucide-react";
import { Party } from "./Party";
import type { SceneEvent } from "@/lib/gameStudio";

const Join = dynamic(() => import("@/components/shared/GameJoinClient"), { ssr: false });
type Active = {
  id: string;
  roundId: string;
  open: boolean;
  title: string;
  event?: SceneEvent;
  offset: number;
  summary?: string;
};
export default function WatchGame({ code, compact = false }: { code?: string; compact?: boolean }) {
  const { data: session, status } = useSession();
  const [game, set] = useState<Active | null>(null),
    [panel, open] = useState<string | null>(null);
  useEffect(() => {
    if (!code) return;
    let last = Date.now();
    let alive = true,
      timer: any;
    async function refresh() {
      try {
        const res = await fetch("/api/live/" + encodeURIComponent(code!) + "/active-game", {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        const { game: g, serverTime } = await res.json();
        last = Date.now();
        if (alive) set(g ? { ...g, offset: serverTime - Date.now() } : null);
      } catch {
        if (alive && Date.now() - last > 6000) set(null);
      } finally {
        if (alive) timer = setTimeout(refresh, 950);
      }
    }
    refresh();
    return () => {
      alive = false;
      clearTimeout(timer);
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
  if (!game) return null;
  return (
    <>
      {game.open && (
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
              <Party event={game.event} offset={game.offset} />
              {game.summary && <div className="kbg-summary">{game.summary}</div>}
            </div>
          )}
          {panel && (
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
