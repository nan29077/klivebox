"use client";

import { useEffect, useState } from "react";
import { Pin } from "lucide-react";

/**
 * 시청 화면 채팅 위 고정 공지(2026-12-16). 늦게 들어온 사람에게도 보인다.
 * 길면 두 줄까지만 보이고, 누르면 펼친다.
 */
export default function ChatPinBar({ pin, tone = "overlay", className = "" }: {
  pin: { text: string; at: number } | null | undefined;
  tone?: "overlay" | "dark";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [pin?.at]);
  if (!pin?.text) return null;
  const base = tone === "overlay"
    ? "bg-black/60 text-white ring-1 ring-white/15 backdrop-blur-sm"
    : "bg-white/[0.06] text-white/90 ring-1 ring-white/10";
  return (
    <button
      type="button"
      onClick={() => setOpen(v => !v)}
      aria-expanded={open}
      data-testid="chat-pin-bar"
      className={`pointer-events-auto flex w-full items-start gap-1.5 rounded-xl px-2.5 py-1.5 text-left text-[12px] leading-snug ${base} ${className}`}
    >
      <Pin size={12} className="mt-[2px] shrink-0 text-[#FFD84D]" aria-hidden="true" />
      <span className="sr-only">고정 공지:</span>
      <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${open ? "" : "line-clamp-2"}`}>{pin.text}</span>
    </button>
  );
}
