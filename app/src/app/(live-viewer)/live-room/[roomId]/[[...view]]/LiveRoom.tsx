"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Radio } from "lucide-react";
import ShopLoginGate from "@/components/shared/ShopLoginGate";
import type { LiveRoomState } from "@/lib/live/room";
import { liveRoomPath, ROOM_CHANNEL_PREFIX, type LiveShareKind } from "@/lib/live/share";

const Channel = dynamic(() => import("../../../live/[code]/LiveChannelPage"));
const Watch = dynamic(() => import("../../../live/[code]/watch/page"));

export default function LiveRoom({ roomId, view, initial }: {
  roomId: string; view: LiveShareKind; initial: LiveRoomState;
}) {
  const [room, setRoom] = useState<LiveRoomState | null>(initial);
  const fromWatch = useSearchParams()?.get("login") === "watch";

  useEffect(() => {
    let request: AbortController | undefined;
    const refresh = async () => {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(`/api/live-room/${encodeURIComponent(roomId)}`, { cache: "no-store", signal: controller.signal });
        if (!res.ok && res.status !== 404) return;
        const next: LiveRoomState | null = res.ok ? await res.json() : null;
        if (!controller.signal.aborted) setRoom(prev =>
          prev?.code === next?.code && prev?.title === next?.title && prev?.name === next?.name && prev?.slug === next?.slug ? prev : next);
      } catch {
        // 일시적인 연결 끊김은 방송 종료가 아니다. 다음 확인 때까지 현재 화면을 유지한다.
      } finally {
        clearTimeout(timeout);
        request = undefined;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 4000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      request?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [roomId]);

  // 코드가 바뀔 때 플레이어와 채팅·상품·주문 상태를 함께 새 방송으로 교체한다.
  if (room && view === "channel")
    return <Channel key={room.code ?? roomId} roomId={roomId} code={room.code ?? ROOM_CHANNEL_PREFIX + roomId} roomTitle={room.title} />;
  if (room?.code) return <Watch key={room.code} params={{ roomId, code: room.code, roomTitle: room.title }} />;

  return (
    <main className="grid min-h-dvh place-items-center bg-[#f1f5ff] px-6 text-center text-[#142d56]">
      <div className="w-full max-w-sm rounded-3xl bg-white px-6 py-10 shadow-sm">
        <Radio size={36} className="mx-auto mb-4 text-[#0050c8]" aria-hidden />
        {room?.title && <p className="mb-1 truncate text-xs font-semibold text-[#0050c8]">{room.name}</p>}
        <h1 className="break-words text-xl font-extrabold">{room?.title || room?.name || "방송실"}</h1>
        <p className="mt-3 text-sm leading-6">{room ? "방송을 준비하고 있어요. 시작하면 이 화면이 자동으로 바뀝니다." : "지금은 이용할 수 없는 방송실입니다."}</p>
        {view === "watch" && <Link className="mt-6 inline-block text-sm font-bold text-[#0050c8]" href={liveRoomPath(roomId, "channel")}>방송실 대문 보기</Link>}
      </div>
      {room && fromWatch && <ShopLoginGate sellerName={room.name} sellerSlug={room.slug} callbackPath={liveRoomPath(roomId, "watch")} />}
    </main>
  );
}
