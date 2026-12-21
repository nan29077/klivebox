"use client";

import { Copy, ExternalLink, ChevronDown } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { liveRoomPath } from "@/lib/live/share";

export default function LiveRoomLinks({ roomId, roomNo, compact = false, card = false }: { roomId: string; roomNo?: number; compact?: boolean; card?: boolean }) {
  const toast = useToast();
  const name = roomNo ? `방송실 ${roomNo}` : "내 방송실";

  if (compact) {
    const copy = async (kind: "channel" | "watch") => {
      const ok = await copyText(window.location.origin + liveRoomPath(roomId, kind));
      if (ok) toast.success(`${name} 고정 ${kind === "channel" ? "대문" : "시청"} 링크를 복사했어요.`);
      else toast.error("링크를 열어 주소창에서 직접 복사해 주세요.");
    };
    const style = "inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-[#c9dcfb] bg-[#e8f1ff] px-2 text-xs sm:text-[13px] font-bold text-[#0050c8] hover:bg-[#d9e8ff]";
    return (
      <div data-testid="live-room-links" role="group" aria-label={`${name} 고정 링크`} className="flex flex-wrap items-center gap-1.5">
        <a className={style} aria-label={`${name} 고정 대문 링크 열기`} href={liveRoomPath(roomId, "channel")} target="_blank" rel="noreferrer"><ExternalLink size={14} />대문 열기</a>
        <div className="relative inline-flex">
          <button type="button" className={style + " rounded-r-none border-r-0"} aria-label={`${name} 고정 대문 링크 복사`} onClick={() => copy("channel")}><Copy size={14} />{card ? "주소 복사" : "대문 주소 복사"}</button>
          <details className="group">
            <summary aria-label="고정 시청 링크 메뉴" title="고정 시청 링크" className={style + " cursor-pointer list-none rounded-l-none !px-1.5"}><ChevronDown size={15} /></summary>
            <div className="absolute right-0 z-20 mt-1 grid w-40 gap-1 rounded-xl border bg-white p-1 text-sm font-bold shadow-lg">
              <a className="rounded-lg p-2 hover:bg-blue-50" href={liveRoomPath(roomId, "watch")} target="_blank" rel="noreferrer">고정 시청 링크 열기</a>
              <button type="button" className="rounded-lg p-2 text-left hover:bg-blue-50" onClick={e => { e.currentTarget.closest("details")?.removeAttribute("open"); void copy("watch"); }}>고정 시청 링크 복사</button>
            </div>
          </details>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-1.5" data-testid="live-room-links" aria-label={`${name} 고정 링크`} role="group">
      {(["channel", "watch"] as const).map(kind => {
        const path = liveRoomPath(roomId, kind);
        const label = kind === "channel" ? "고정 대문 링크" : "고정 시청 링크";
        const copy = async () => {
          const ok = await copyText(window.location.origin + path);
          if (ok) toast.success(`${name} ${label}를 복사했어요.`);
          else toast.error("링크를 열어 주소창에서 직접 복사해 주세요.");
        };
        return (
          <div key={kind} className="flex items-center gap-1 rounded-xl bg-[#f1f5ff] text-xs font-bold text-[#0050c8]">
            <button type="button" onClick={copy} className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 hover:bg-[#e2ecff]">
              <Copy size={14} aria-hidden /> {label} 복사
            </button>
            <a href={path} target="_blank" rel="noreferrer" aria-label={`${name} ${label} 열기`} title={`${label} 열기`} className="grid h-10 w-10 place-items-center rounded-xl hover:bg-[#e2ecff]">
              <ExternalLink size={15} aria-hidden />
            </a>
          </div>
        );
      })}
    </div>
  );
}
