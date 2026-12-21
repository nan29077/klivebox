"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { roomFetch } from "@/lib/live/roomClient";
import { useRoomLinks } from "@/components/live/useHostRoom";
import { Awards, RoomLink } from "./Awards";
import Studio from "./Studio";

export default function LiveGames() {
  const links = useRoomLinks(),
    [id, select] = useState<string | null>(null),
    [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all(
      ["/api/seller/games", "/api/seller/game-studio"].map(async (url) => {
        const res = await roomFetch(url, { cache: "no-store" });
        if (!res.ok) throw Error();
        return res.json();
      }),
    )
      .then(([data, state]) => {
        if (alive) select(state.room?.gameId || data.games[0]?.id || "");
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-brand-950">게임 스튜디오</h2>
        <Link
          href={links.tool("games")}
          className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
        >
          게임 만들기 · 관리
        </Link>
      </div>
      {error ? (
        <p role="alert">게임을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
      ) : id === null ? (
        <p>방송실 연결 중…</p>
      ) : id ? (
        <Studio key={id} id={id} onSelect={select} />
      ) : (
        <>
          <RoomLink />
          <p className="mb-6 text-sm">게임 만들기에서 방송에 사용할 첫 게임을 등록해 주세요.</p>
        </>
      )}
      <Awards />
    </section>
  );
}
