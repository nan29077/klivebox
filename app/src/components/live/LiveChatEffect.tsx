"use client";

import { useMemo, useState } from "react";
import {
  Bell, Box, CircleDollarSign, Droplet, Feather, Flame, Flower, Heart, Leaf, MessageCircle, Moon,
  Music2, Snowflake, Sparkle, Star, Sun, Ticket, Zap,
} from "lucide-react";
import { CHAT_EFFECT_MAP, EFFECT_DURATION_MS, effectStickerSrc, type ChatEffectDef, type EffectMotif } from "@/lib/live/chatEffects";
import "./live-chat-effect.css";

export type PlayingEffect = { key: string; effect: string; text: string; intensity: "normal" | "soft" };

const motifs = {
  star: Star, bolt: Zap, heart: Heart, drop: Droplet, confetti: Star, spark: Sparkle, coin: CircleDollarSign,
  bell: Bell, ticket: Ticket, wing: Feather, box: Box, sun: Sun, bubble: MessageCircle, moon: Moon,
  flower: Flower, leaf: Leaf, snow: Snowflake, flame: Flame, note: Music2,
} satisfies Record<EffectMotif, typeof Star>;

const palettes: Partial<Record<EffectMotif, string[]>> = {
  heart: ["#ff518c", "#ffadce", "#ff7b9c"],
  flower: ["#ffa8c7", "#ff729f", "#ffdc85"],
  leaf: ["#ff7c49", "#ffbd47", "#ed5953"],
  drop: ["#55cfff", "#b5eeff", "#629aff"],
  snow: ["#d6f6ff", "#83d7ff", "#bdbfff"],
  coin: ["#ffb829", "#ffde56"],
  bolt: ["#ffde56", "#ff9d30"],
  flame: ["#ff6c44", "#ffbe47"],
};

// 썸네일과 방송 화면에서 같은 원본을 쓴다. 전송이 느리거나 실패해도 문구는 유지한다.
export function EffectSticker({ def, className }: { def: ChatEffectDef; className: string }) {
  const [failed, setFailed] = useState(false);
  const Icon = motifs[def.motif];
  if (failed) return <Icon aria-hidden className={className} color="#fff" fill="#1f66d6" strokeWidth={1.5} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={effectStickerSrc(def.id)} alt="" className={className} onError={() => setFailed(true)} />;
}

function Decorations({ def, soft }: { def: ChatEffectDef; soft: boolean }) {
  const { motion, motif } = def;
  const colors = palettes[motif] ?? ["#ffcf42", "#ff78a6", "#60c6ff", "#8296ff"];
  const path = motion === "float" ? "rise" : motion === "shake" ? "pop" : motion;
  const pieces = useMemo(() => {
    const total = path === "burst" ? 32 : path === "rain" ? 22 : path === "pop" ? 10 : 14;
    const count = soft ? Math.floor(total / 2) : total;
    // 고정된 순서로 분산해 문구를 수정하거나 채팅을 새로 읽어도 궤적이 튀지 않게 한다.
    return Array.from({ length: count }, (_, i) => {
      const t = (i * 0.618 + 0.05) % 1;
      const angle = (i * 2 * Math.PI) / count;
      const distance = 29 + t * 24;
      const delay = path === "burst" || path === "pop" ? (i % 2) * 0.45 + t * 0.13 : t * 1.32;
      return {
        animationDelay: `${delay.toFixed(2)}s`,
        left: path === "rain" || path === "rise" ? `${(i + 0.5) * 100 / count}%` : undefined,
        top: path === "dash" ? `${15 + (i * 19) % 65}%` : undefined,
        fontSize: `${Math.round((16 + t * 14) * (soft ? 0.78 : 1))}px`,
        "--dx": `${(Math.cos(angle) * distance).toFixed(2)}cqmin`,
        "--dy": `${(Math.sin(angle) * distance).toFixed(2)}cqmin`,
        "--spin": `${i % 2 ? 1 : -1}turn`,
      };
    });
  }, [path, soft]);

  return (
    <>
      {pieces.map((style, i) => {
        const Icon = i % 4 === 1 ? Sparkle : motifs[motif];
        const ribbon = (motif === "confetti" || path === "dash") && i % 3 !== 1;
        return (
          <span key={i} className={`klb-fx__bit klb-fx__bit--${path}`} style={{ ...style, color: colors[i % colors.length] }}>
            {ribbon ? <i /> : <Icon size="1em" color="white" fill="currentColor" strokeWidth={1.65} />}
          </span>
        );
      })}
    </>
  );
}

/** 진행자 미리보기는 재생 뒤에도 선택한 그림과 문구를 남긴다. */
export default function LiveChatEffect({ play, preview = false }: { play: PlayingEffect | null; preview?: boolean }) {
  if (!play) return null;
  const def = CHAT_EFFECT_MAP.get(play.effect);
  if (!def) return null;
  const soft = play.intensity === "soft";
  const text = play.text.trim() || def.text;
  return (
    <div
      key={play.key}
      className={`klb-fx klb-fx--${def.motion}${soft ? " klb-fx--soft" : ""}${preview ? " klb-fx--preview" : ""}`}
      aria-hidden="true" data-testid="live-chat-effect" data-effect={def.id}
      style={{ animationDuration: `${EFFECT_DURATION_MS}ms` }}
    >
      <div className="klb-fx__light" />
      {!soft && <div className="klb-fx__ring" />}
      <Decorations def={def} soft={soft} />
      <div className="klb-fx__center">
        <EffectSticker def={def} className="klb-fx__sticker" />
        {text && <span className="klb-fx__text">{text}</span>}
      </div>
    </div>
  );
}
