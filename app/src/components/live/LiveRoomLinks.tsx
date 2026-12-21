"use client";

import { Copy, ExternalLink } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { liveRoomPath } from "@/lib/live/share";

export default function LiveRoomLinks({ roomId, roomNo }: { roomId: string; roomNo?: number }) {
  const toast = useToast();
  const name = roomNo ? `방송실 ${roomNo}` : "내 방송실";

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
