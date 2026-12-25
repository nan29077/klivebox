"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { Sparkles } from "lucide-react";
import { particleArt } from "@/lib/klive/art";
import { roomEffects, type RoomEffect } from "@/lib/live/roomEffects";
import { useSeason } from "@/components/shared/ThemeEffect";
import { seasons } from "@/lib/season";
import "./room-effect.css";

const nativeArt: Record<string, string> = {
  snow: "puff",
  dot: "twinkle",
  leaf: "maple",
  coin: "knot",
  blue: "confetti",
  flower: "daisy",
  diamond: "shine",
};
const custom = new Set([
  "wind",
  "firework",
  "rain",
  "truck",
  "balloon",
  "mint",
  "gold",
  "clock",
  "ticket",
  "coupon",
  "ember",
  "firefly",
]);
export function Motif({ art }: { art: string }) {
  const href = custom.has(art) ? "/room-effects.svg#" + art : "/season/charms.svg#" + (nativeArt[art] || art);
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" width="100%" height="100%">
      <use href={href} />
    </svg>
  );
}

export function RoomSticker({ id }: { id: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" width="100%" height="100%">
      <image href={particleArt[id].src} width="64" height="64" />
    </svg>
  );
}

export function EffectScene({
  effect,
  preview = false,
  lobby = false,
}: {
  effect: RoomEffect;
  preview?: boolean;
  lobby?: boolean;
}) {
  const def = roomEffects.find((e) => e.id === effect.id);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const change = () => setPaused(document.hidden);
    change();
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  if (!def || paused) return null;
  const count = def.counts[effect.level];
  return (
    <div
      aria-hidden="true"
      data-room-effect={def.id}
      data-level={effect.level}
      data-path={def.motion}
      className={"room-scene " + (preview ? "room-preview" : lobby ? "room-lobby" : "room-stage")}
    >
      {def.id === "christmas" && (
        <div className="room-lights">
          {Array.from({ length: 10 }, (_, i) => (
            <i
              key={i}
              style={{
                color: ["#ffd680", "#ff8681", "#61edcf", "#8cc9ff"][i % 4],
                marginTop: Math.sin((i / 9) * Math.PI) * 12,
              }}
            />
          ))}
        </div>
      )}
      {def.id === "moon" && (
        <div className="room-moon">
          <RoomSticker id="moon" />
        </div>
      )}
      {Array.from({ length: count }, (_, i) => {
        const t = (i * 0.618033 + 0.18) % 1,
          d = (i * 0.415 + 0.33) % 1,
          edge = i % 2 === 0;
        const left = i % 5 === 4 ? 25 + t * 50 : edge ? t * 22 : 78 + t * 20;
        const time = def.seconds * (0.82 + 0.32 * d) * (preview ? 0.72 : 1);
        return (
          <div
            className="room-bit"
            key={def.id + i}
            style={
              {
                left: left + "%",
                top: (def.motion === "drive" ? 17 + i * 17 : 9 + 67 * ((i * 0.353 + 0.07) % 1)) + "%",
                "--size": def.size * (0.66 + d * 0.48) * (preview ? 0.81 : 1) + "px",
                "--time": time + "s",
                "--offset": -time * ((i * 0.741 + 0.28) % 1) + "s",
                "--wind": (edge ? 1 : -1) * (12 + t * 20) + "px",
                "--opacity": (0.53 + 0.34 * d) * (i % 5 === 4 ? 0.58 : 1),
              } as CSSProperties
            }
          >
            <RoomSticker id={def.id} />
          </div>
        );
      })}
    </div>
  );
}

export type EffectSource = { id: string | null; status: string; roomEffect?: RoomEffect | null; effectTime?: number };
export function RoomLayer({ live, lobby = false }: { live: EffectSource; lobby?: boolean }) {
  const { site } = useSeason();
  const [hidden, setHidden] = useState(false);
  const [expired, setExpired] = useState(0);
  const key = "klb-hide-fx-" + live.id;
  useEffect(() => {
    try {
      setHidden(sessionStorage.getItem(key) === "1");
    } catch {}
  }, [key]);
  const until = live.roomEffect?.until || 0;
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => setExpired(until), Math.max(0, until - (live.effectTime || Date.now())));
    return () => clearTimeout(timer);
  }, [until, live.effectTime]);
  if (live.status !== "LIVE" && live.status !== "SCHEDULED") return null;
  const room = live.roomEffect && (!until || expired !== until) ? live.roomEffect : null;
  const theme = seasons.find((s) => s.id === site.theme);
  if (!room && !theme) return null;
  return (
    <>
      {!hidden &&
        (room ? (
          <EffectScene effect={room} lobby={lobby} />
        ) : (
          theme && (
            <div
              aria-hidden="true"
              className={"room-scene " + (lobby ? "room-lobby" : "room-stage")}
              data-site-fallback={theme.id}
              data-path={theme.motion === "glow" ? "glow" : theme.motion === "rise" ? "rise" : "fall"}
            >
              {Array.from({ length: { soft: 10, normal: 18, strong: 26 }[site.strength] }, (_, i) => (
                <div
                  key={i}
                  className="room-bit"
                  style={
                    {
                      left: (i % 2 ? 77 : 2) + ((i * 13) % 20) + "%",
                      top: 10 + ((i * 17) % 65) + "%",
                      "--time": 12 + (i % 6) + "s",
                      "--offset": -(i * 0.83 + 2) + "s",
                      "--wind": "14px",
                      "--size": "19px",
                      "--opacity": 0.68,
                    } as CSSProperties
                  }
                >
                  <Motif art={theme.art[i % 3]} />
                </div>
              ))}
            </div>
          )
        ))}
      <button
        type="button"
        className={"room-toggle " + (lobby ? "room-toggle-lobby" : "")}
        onClick={(e) => {
          e.stopPropagation();
          setHidden(!hidden);
          try {
            sessionStorage.setItem(key, hidden ? "0" : "1");
          } catch {}
        }}
        aria-pressed={!hidden}
      >
        <Sparkles size={13} />
        {hidden ? "효과 켜기" : "효과 끄기"}
      </button>
    </>
  );
}
