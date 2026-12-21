"use client";

// 방송 미니 플레이어(2026-12-20) — 시청 화면을 떠나 사이트 안 다른 화면(상품 상세·셀러 샵·장바구니·마이페이지 등)으로
// 가도 방송을 오른쪽 아래 작은 창으로 이어 본다. 사이트 공통 레이아웃(app/layout.tsx)에 한 번만 둔다.
//  · [전체 보기] 아이콘이나 작은 창을 누르면 원래 방송 화면으로 돌아간다. [X]는 닫기, 손가락·마우스로 끌어 옮길 수 있다.
//  · 자체 송출은 [작은 창]으로 휴대폰 홈·다른 앱 위(화면 속 화면)로도 띄울 수 있다.
//  · 방송이 끝나면 알려 주고 닫는다. 셀러가 쉬는 중이면 휴식 안내를 보여 준다.
//  · 시청 화면·구매 창처럼 끼워 넣은 화면(iframe) 안에서는 띄우지 않는다.

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Maximize2, PictureInPicture2, Volume2, VolumeX, X } from "lucide-react";
import IvsPlayer, { type IvsPlayerHandle } from "@/components/live/IvsPlayer";
import { liveRoomPath, liveSharePath } from "@/lib/live/share";
import { MINI_LIVE_EVENT, closeMiniLive, readMiniLive, systemPipSupported, type MiniLiveInfo } from "@/lib/live/miniLive";

const POS_KEY = "klb.miniLive.pos";
// 셀러·본사·파트너·에이전시가 일하는 관리 화면에서는 작은 창을 띄우지 않는다(2026-12-21 구영 님 요청).
// 기록은 남겨 두어 쇼핑 화면으로 돌아가면 다시 뜬다.
const MANAGE_PATH = /^\/(admin|seller|middle|agency|brand|node|group-seller|group-studio|impersonate|overlay)(\/|$)/;

function ytCommand(frame: HTMLIFrameElement | null, func: string) {
  try { frame?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args: [] }), "*"); } catch {}
}

export default function MiniLivePlayer() {
  const pathname = usePathname() || "";
  const router = useRouter();
  const [info, setInfo] = useState<MiniLiveInfo | null>(null);
  const [embedded, setEmbedded] = useState(true);
  const [muted, setMuted] = useState(false);
  const [state, setState] = useState<"live" | "paused" | "ended">("live");
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [pipOk, setPipOk] = useState(false);
  const player = useRef<IvsPlayerHandle>(null);
  const ytFrame = useRef<HTMLIFrameElement>(null);
  const drag = useRef<{ dx: number; dy: number; moved: boolean; sx: number; sy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // 정보 받기: 시청 화면이 떠날 때 남긴 기록 + 새로고침 뒤 같은 탭 기록
  useEffect(() => {
    setEmbedded(window.self !== window.top);
    const load = () => {
      const next = readMiniLive();
      setInfo(next);
      if (next) { setMuted(!!next.muted); setState("live"); }
    };
    load();
    window.addEventListener(MINI_LIVE_EVENT, load);
    try { const p = JSON.parse(sessionStorage.getItem(POS_KEY) || "null"); if (p && typeof p.x === "number") setPos(p); } catch {}
    return () => window.removeEventListener(MINI_LIVE_EVENT, load);
  }, []);

  // 시청 화면(어느 방송이든)과 이 방송의 대문에서는 숨긴다(대문은 자체 미리보기가 있음). 기록은 남겨 다른 화면에서 다시 뜬다.
  const onWatch = /^\/live(?:-room)?\/[^/]+\/watch\/?$/.test(pathname);
  const lobby = pathname.replace(/\/$/, "");
  const onSameLobby = !!info && (lobby === liveSharePath(info.code, "channel")
    || (!!info.roomId && lobby === liveRoomPath(info.roomId, "channel")));
  const onManage = MANAGE_PATH.test(pathname);
  const visible = !!info && !embedded && !onWatch && !onSameLobby && !onManage;

  // 방송 상태 확인(15초마다): 끝나면 닫고, 쉬는 중이면 휴식 안내
  useEffect(() => {
    if (!visible || !info) return;
    let stop = false;
    const check = async () => {
      try {
        const res = await fetch(`/api/live?mode=detail&code=${encodeURIComponent(info.code)}`, { cache: "no-store" });
        if (stop) return;
        if (res.status === 404) { setState("ended"); return; }
        const live = (await res.json())?.live;
        if (stop || !live) return;
        if (live.status !== "LIVE") setState("ended");
        else setState(live.isPaused ? "paused" : "live");
      } catch {}
    };
    void check();
    const t = setInterval(check, 15_000);
    return () => { stop = true; clearInterval(t); };
  }, [visible, info]);

  // 끝난 방송은 잠깐 알린 뒤 닫는다
  useEffect(() => {
    if (state !== "ended") return;
    const t = setTimeout(() => closeMiniLive(), 3000);
    return () => clearTimeout(t);
  }, [state]);

  // 작은 창으로 보는 동안도 시청자 수에 센다(시청 화면과 같은 기기 키)
  useEffect(() => {
    if (!visible || !info || state === "ended") return;
    let viewerKey = "";
    try { viewerKey = localStorage.getItem("liveWatch.viewerKey") || ""; } catch {}
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(viewerKey)) return;
    const url = `/api/live/${info.code}/viewers`;
    const beat = () => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewerKey }) }).catch(() => {});
    beat();
    const t = setInterval(beat, 20_000);
    return () => {
      clearInterval(t);
      try { navigator.sendBeacon?.(url, new Blob([JSON.stringify({ viewerKey, leave: true })], { type: "application/json" })); } catch {}
    };
  }, [visible, info, state]);

  // 화면 속 화면(다른 앱 위 작은 창)을 쓸 수 있는 브라우저인지 — 자체 송출만
  useEffect(() => { setPipOk(systemPipSupported(document.createElement("video"))); }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    // 자체 송출은 muted 값으로 플레이어가 따라가고, 유튜브는 명령을 보낸다(주소를 바꾸면 처음부터 다시 불러오므로)
    if (info?.platform === "YOUTUBE") ytCommand(ytFrame.current, next ? "mute" : "unMute");
  };

  const goWatch = () => {
    if (!info) return;
    router.push(info.roomId ? liveRoomPath(info.roomId, "watch") : liveSharePath(info.code, "watch"));
  };

  // 끌어서 옮기기 — 살짝 누르기는 방송 화면으로 이동
  const onPointerDown = (e: React.PointerEvent) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    drag.current = { dx: e.clientX - box.left, dy: e.clientY - box.top, moved: false, sx: e.clientX, sy: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current, box = boxRef.current;
    if (!d || !box) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) return;
    d.moved = true;
    const w = box.offsetWidth, h = box.offsetHeight;
    const x = Math.min(Math.max(4, e.clientX - d.dx), window.innerWidth - w - 4);
    const y = Math.min(Math.max(4, e.clientY - d.dy), window.innerHeight - h - 4);
    setPos({ x, y });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) { try { sessionStorage.setItem(POS_KEY, JSON.stringify(pos)); } catch {} return; }
    goWatch();
  };

  if (!visible || !info) return null;
  // 유튜브 주소는 처음 띄울 때의 소리 상태로 한 번만 정한다
  const ytSrc = info.platform === "YOUTUBE"
    ? info.src.replace(/([?&])mute=\d/, `$1mute=${info.muted ? 1 : 0}`)
    : null;

  return (
    <div
      ref={boxRef}
      data-testid="mini-live"
      role="region"
      aria-label="방송 작은 창"
      className={`fixed z-[9990] w-[118px] sm:w-[150px] lg:w-[180px] aspect-[9/16] overflow-hidden rounded-xl bg-black shadow-[0_10px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/20 select-none touch-none ${pos ? "" : "right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:right-5 lg:bottom-5"}`}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
    >
      <div className="absolute inset-0" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
        {state === "live" && info.platform === "IVS" && (
          <IvsPlayer ref={player} src={info.src} muted={muted} title={info.title} watchMode compact onMutedChange={setMuted} bufferingIndicator={<span />} />
        )}
        {state === "live" && ytSrc && (
          <iframe ref={ytFrame} src={ytSrc} title={info.title} className="pointer-events-none absolute inset-0 h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" />
        )}
        {state !== "live" && (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-slate-800 to-black px-2 text-center text-[11px] font-bold leading-snug text-white">
            {state === "paused" ? "셀러가 잠시 쉬는 중이에요" : "방송이 끝났어요"}
          </div>
        )}
        {/* 아래 정보: LIVE·제목 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1.5 pt-5 text-white">
          {/* 방송 상태 딱지 — 방송 중 LIVE, 쉬는 중 휴식 중, 끝나면 종료(곧 창이 닫힘) */}
          {state === "live" ? (
            <span className="inline-flex items-center gap-1 rounded bg-[#dd2448] px-1 text-[9px] font-bold leading-4"><span className="h-1 w-1 rounded-full bg-white" />LIVE</span>
          ) : (
            <span data-testid="mini-live-state" className={`inline-flex items-center rounded px-1 text-[9px] font-bold leading-4 ${state === "paused" ? "bg-amber-400 text-gray-900" : "bg-gray-500 text-white"}`}>
              {state === "paused" ? "휴식 중" : "종료"}
            </span>
          )}
          <p className="mt-0.5 line-clamp-2 text-[10px] font-semibold leading-tight">{info.title}</p>
        </div>
      </div>
      {/* 위 버튼: 소리·작은 창·크게 보기·닫기 */}
      <div className="absolute inset-x-0 top-0 flex items-center gap-1 bg-gradient-to-b from-black/60 to-transparent p-1">
        {state === "live" && (
          <button type="button" data-testid="mini-live-mute" onClick={toggleMute} aria-label={muted ? "소리 켜기" : "소리 끄기"}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
        )}
        {state === "live" && pipOk && info.platform === "IVS" && (
          <button type="button" data-testid="mini-live-pip" onClick={() => { void player.current?.togglePip?.(); }} aria-label="화면 속 작은 창으로 보기" title="다른 앱 위에 작은 창으로 보기"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
            <PictureInPicture2 size={14} />
          </button>
        )}
        {/* 전체 보기: 원래 방송 화면으로 돌아간다(구영 님 요청, 2026-12-20) */}
        <button type="button" data-testid="mini-live-full" onClick={goWatch} aria-label="전체 보기" title="전체 보기 (방송 화면으로)"
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow">
          <Maximize2 size={14} />
        </button>
        <button type="button" data-testid="mini-live-close" onClick={() => closeMiniLive()} aria-label="작은 창 닫기"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
