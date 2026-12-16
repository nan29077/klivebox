"use client";

import { Heart } from "lucide-react";
import "./live-chat-effect.css";

/** 좋아요 하트 연출(2026-12-16) — 좋아요를 누르면 화면 아래에서 하트가 피어오른다. 동시에 최대 6개, 2.6초 뒤 사라진다. */
export const LIKE_PLUME_MAX = 6;
export const LIKE_PLUME_MS = 2600;

const COLORS = ["#ff4d7d", "#ff7aa2", "#ffd84d", "#7cc4ff", "#ff9a3d", "#c89bff"];

export function LikePlumeLayer({ plumes }: { plumes: number[] }) {
  if (plumes.length === 0) return null;
  return (
    <div className="klb-plume" aria-hidden="true" data-testid="like-plume-layer">
      {plumes.slice(-LIKE_PLUME_MAX).map(id => {
        const n = Math.abs(Math.sin(id) * 1000);
        return (
          <Heart
            key={id}
            className="klb-plume__heart"
            fill="currentColor"
            strokeWidth={1.5}
            style={{
              color: COLORS[Math.floor(n) % COLORS.length],
              ["--sway" as string]: `${Math.round((n % 1) * 60 - 30)}px`,
              ["--tilt" as string]: `${Math.round(((n * 7) % 1) * 30 - 15)}deg`,
            }}
          />
        );
      })}
    </div>
  );
}
