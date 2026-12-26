"use client";

// 방송 화면 채팅 한 줄(2026-12-20, 구영 님 요청: 유튜브 라이브 채팅처럼)
//  · 왼쪽 둥근 프로필(사진이 없으면 이름 첫 글자 동그라미) · 흐린 닉네임 · 흰 메시지 · 줄 사이 넉넉하게
//  · 유튜브·페이스북에서 온 채팅은 프로필 오른쪽 아래에 작은 출처 표시
//  · 방송 주인은 노란 이름·테두리, 매니저는 "매니저" 표시
//  모바일(영상 위에 겹침, tone="overlay")과 PC 채팅 칸(tone="panel")이 같이 쓴다.

import { useEffect, useState } from "react";
import { Youtube } from "lucide-react";
// 방송 주인 대화명 색(PCDirectorSuiteComponent 의 OWNER_NAME_COLOR 와 같은 값 — 서로 불러오면 순환이 생겨 따로 둔다)
const OWNER_NAME_COLOR = "#FFD84D";

const LETTER_COLORS = ["#E2553A", "#3D6FB6", "#2F8F6B", "#8A5BD0", "#C2457F", "#B7791F", "#4B7A8C", "#6B7280"];

function letterColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return LETTER_COLORS[h % LETTER_COLORS.length];
}

function Avatar({ msg, size }: { msg: any; size: number }) {
  const first = msg.avatar || msg.avatarFallback || null;
  const [src, setSrc] = useState<string | null>(first);
  useEffect(() => { setSrc(first); }, [first]);
  const name = String(msg.nickname || "").replace(/^@/, "").trim();
  const ring = msg.isOwner ? "ring-[1.5px] ring-[#FFD84D]" : "";
  const badge = msg.isYoutube ? (
    <span title="YouTube 채팅" className="absolute -bottom-0.5 -right-0.5 flex h-[11px] w-[11px] items-center justify-center rounded-full bg-[#FF0000] ring-1 ring-black/40">
      <Youtube size={7} className="text-white" />
    </span>
  ) : msg.isFacebook ? (
    <span title="Facebook 댓글" className="absolute -bottom-0.5 -right-0.5 flex h-[11px] w-[11px] items-center justify-center rounded-full bg-[#1877F2] text-[7px] font-black leading-none text-white ring-1 ring-black/40">f</span>
  ) : null;
  return (
    <span className="relative mt-px inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async"
          onError={() => { if (msg.avatarFallback && src !== msg.avatarFallback) setSrc(msg.avatarFallback); else setSrc(null); }}
          className={`h-full w-full rounded-full object-cover bg-white/20 ${ring}`} />
      ) : (
        <span className={`flex h-full w-full items-center justify-center rounded-full font-bold text-white ${ring}`}
          style={{ backgroundColor: letterColor(name || "?"), fontSize: Math.round(size * 0.46) }}>
          {(name || "?").slice(0, 1).toUpperCase()}
        </span>
      )}
      {badge}
    </span>
  );
}

export default function ChatLine({ msg, tone }: { msg: any; tone: "overlay" | "panel" }) {
  const overlay = tone === "overlay";
  const shadow = overlay ? { textShadow: "0 1px 2px rgba(0,0,0,0.75), 0 0 6px rgba(0,0,0,0.35)" } : undefined;
  if (msg.isSystem) {
    return (
      <div data-chat-line className={`animate-fade-in ${overlay ? "text-[12px]" : "text-[12px]"} leading-snug text-white/55 py-0.5`} style={shadow}>
        {msg.message}
      </div>
    );
  }
  const size = overlay ? 26 : 28;
  return (
    <div data-chat-line className="flex items-start gap-2 py-[3px] animate-fade-in">
      <Avatar msg={msg} size={size} />
      <p className={`min-w-0 flex-1 break-words [overflow-wrap:anywhere] ${overlay ? "text-[13.5px]" : "text-[13px]"} leading-[1.45] pt-[3px]`} style={shadow}>
        {/* 내용이 길어도 닉네임은 중간에서 꺾이지 않고 항상 한 줄(2026-12-26). 칸보다 긴 이름만 …로 줄인다 */}
        <span data-chat-nick title={msg.nickname} className={`mr-1.5 inline-block max-w-full truncate align-bottom font-semibold ${msg.isOwner ? "" : "text-white/65"}`} style={msg.isOwner ? { color: OWNER_NAME_COLOR } : undefined}>
          {msg.nickname}
        </span>
        {msg.isManager && !msg.isOwner && String(msg.nickname).trim() !== "매니저" && (
          <span className="mr-1.5 inline-flex -translate-y-px items-center rounded bg-[#f59e0b] px-1 text-[10px] font-bold leading-4 text-black">매니저</span>
        )}
        <span className="text-white">{msg.message}</span>
      </p>
    </div>
  );
}
