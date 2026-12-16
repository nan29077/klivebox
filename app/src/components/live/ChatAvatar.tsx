"use client";

import { useEffect, useState } from "react";

/**
 * 채팅 글쓴이 프로필(2026-12-16) — 올린 사진이 있으면 사진, 없거나 못 불러오면 역할·성별 기본 캐릭터.
 * 유튜브·페이스북·문자 채팅처럼 프로필이 없는 메시지에는 그리지 않는다.
 */
export default function ChatAvatar({ avatar, fallback, size = 16, owner = false, className = "" }: {
  avatar?: string | null;
  fallback?: string | null;
  size?: number;
  owner?: boolean;
  className?: string;
}) {
  const first = avatar || fallback || null;
  const [src, setSrc] = useState(first);
  useEffect(() => { setSrc(first); }, [first]);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => { if (fallback && src !== fallback) setSrc(fallback); else setSrc(null); }}
      className={`inline-block shrink-0 rounded-full object-cover bg-white/20 ${owner ? "ring-1 ring-[#FFD84D]" : ""} ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
