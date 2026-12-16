"use client";

import { useMemo, useState } from "react";
import "./live-chat-effect.css";
import { CHAT_EFFECT_MAP, effectStickerSrc } from "@/lib/live/chatEffects";

export type PlayingEffect = { key: string; effect: string; text: string; intensity: "normal" | "soft" };

/**
 * 방송 효과 한 번 재생(3.6초) — 스티커 + 문구 + 화면 연출. 화면 터치를 막지 않는다.
 * 스티커 그림을 못 불러오면 그림 문자로 대신 보여 준다.
 */
export default function LiveChatEffect({ play }: { play: PlayingEffect | null }) {
  if (!play) return null;
  return <EffectBody key={play.key} play={play} />;
}

function EffectBody({ play }: { play: PlayingEffect }) {
  const def = CHAT_EFFECT_MAP.get(play.effect);
  const [imgFailed, setImgFailed] = useState(false);
  const soft = play.intensity === "soft";
  const bits = useMemo(() => {
    if (!def) return [];
    const count = def.motion === "pop" || def.motion === "shake" || def.motion === "glow" ? (soft ? 4 : 8) : (soft ? 7 : 14);
    return Array.from({ length: count }, (_, i) => {
      const r = (n: number) => ((Math.sin((i + 1) * 99.13 * n) + 1) / 2);
      const angle = (i / count) * Math.PI * 2;
      return {
        i,
        left: `${Math.round(r(1) * 92) + 2}%`,
        delay: `${(r(2) * (def.motion === "burst" ? 0.25 : 1.4)).toFixed(2)}s`,
        dx: `${Math.round(Math.cos(angle) * (110 + r(3) * 60))}px`,
        dy: `${Math.round(Math.sin(angle) * (110 + r(4) * 60))}px`,
        size: `${Math.round(20 + r(5) * 14)}px`,
      };
    });
  }, [def, soft]);
  if (!def) return null;
  const text = (play.text || def.text).trim();
  const bitClass = def.motion === "rain" ? "rain" : def.motion === "rise" ? "rise" : "burst";
  return (
    <div className={`klb-fx klb-fx--${def.motion}${soft ? " klb-fx--soft" : ""}`} aria-hidden="true" data-testid="live-chat-effect" data-effect={def.id}>
      <div className="klb-fx__flash" />
      {bits.map(b => (
        <span
          key={b.i}
          className={`klb-fx__bit klb-fx__bit--${bitClass}`}
          style={{
            ...(bitClass === "burst" ? {} : { left: b.left }),
            animationDelay: b.delay,
            fontSize: b.size,
            ["--dx" as string]: b.dx,
            ["--dy" as string]: b.dy,
          }}
        >
          {def.emoji}
        </span>
      ))}
      <div className="klb-fx__center">
        {imgFailed ? (
          <span className="klb-fx__emoji">{def.emoji}</span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="klb-fx__sticker" src={effectStickerSrc(def.id)} alt="" onError={() => setImgFailed(true)} />
        )}
        {text && <span className="klb-fx__text">{text}</span>}
      </div>
    </div>
  );
}
