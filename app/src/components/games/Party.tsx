"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { SceneEvent } from "@/lib/gameStudio";
import "./studio.css";
import "./controls.css";

export const colors = ["#1764eb", "#ff586e", "#ffc744", "#18bdac", "#825cea"];
const bodies = [
  "M18 34 Q18 24 30 24H82Q94 24 94 34L99 80Q100 96 85 96H27Q12 96 13 80Z",
  "M14 33L25 17H87L98 33V85Q98 96 87 96H25Q14 96 14 85Z",
  "M49 12Q56 -1 64 12L76 32L99 36Q112 39 102 51L86 66L89 89Q90 102 78 96L56 86L34 96Q22 102 23 89L26 66L10 51Q0 39 13 36L36 32Z",
  "M56 32Q12 -8 12 36V73Q10 103 41 87Q56 95 71 87Q102 103 100 73V36Q100 -8 56 32Z",
  "M22 20H90Q100 20 100 30V47A10 10 0 0 0 100 67V83Q100 94 90 94H22Q12 94 12 83V67A10 10 0 0 0 12 47V30Q12 20 22 20Z",
];

export function Buddy({ tone = 0 }: { tone?: number }) {
  const n = tone % 5,
    id = "klb" + useId().replace(/:/g, "");
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 112 110"
      className="kbg-buddy"
      style={{ width: "100%", height: "100%", overflow: "visible" }}
    >
      <defs>
        <radialGradient id={id} cx="36%" cy="24%" r="82%">
          <stop stopColor="#fff" stopOpacity=".93" />
          <stop offset=".5" stopColor={colors[n]} />
          <stop offset=".84" stopColor={colors[n]} />
          <stop offset="1" stopColor={["#0038ba", "#c81d52", "#ea8213", "#008797", "#5036c1"][n]} />
        </radialGradient>
      </defs>
      <ellipse cx="56" cy="102" rx="38" ry="5" fill="#001641" opacity=".12" />
      <g stroke="#102957" strokeWidth="3.6" strokeLinejoin="round" strokeLinecap="round" fill="white">
        <ellipse className="kbg-foot" cx="35" cy="94" rx="12" ry="8" />
        <ellipse className="kbg-foot" cx="76" cy="94" rx="12" ry="8" />
        {n === 0 && (
          <>
            <path d="M35 30C35 -3 77 -3 77 30" fill="none" strokeWidth="13" />
            <path d="M35 30C35 -3 77 -3 77 30" fill="none" stroke={colors[n]} strokeWidth="6" />
          </>
        )}
        <path d={bodies[n]} fill={colors[n]} />
        <path d={bodies[n]} fill={"url(#" + id + ")"} />
        {n === 1 && (
          <>
            <path d="M15 34H97" fill="none" />
            <path d="M48 18H64V41L56 37L48 41Z" fill="#ffe68c" strokeWidth="2" />
          </>
        )}
        {n === 3 && <path d="M34 42L20 33M78 42L92 33" opacity=".42" />}
        {n === 4 && <path d="M23 35H89M23 81H89" stroke="#fff" strokeDasharray="4 7" strokeWidth="2.5" />}
        <path d="M28 41Q28 34 36 33" stroke="white" opacity=".88" fill="none" />
        <ellipse cx="38" cy="57" rx="5" ry="7" fill="#11224b" stroke="none" />
        <circle cx="37" cy="54" r="1.8" stroke="none" />
        {n === 0 || n === 3 ? (
          <path d="M78 51L69 56L78 60" fill="none" strokeWidth="4" />
        ) : (
          <>
            <ellipse cx="74" cy="57" rx="5" ry="7" fill="#11224b" stroke="none" />
            <circle cx="73" cy="54" r="1.8" stroke="none" />
          </>
        )}
        <path
          d={n === 1 ? "M48 63Q56 72 64 63" : "M48 62H64C63 77 49 77 48 62Z"}
          fill="#ff9da8"
          strokeWidth="2.6"
        />
        <path d="M26 66H34M78 66H86" strokeWidth="6" stroke="#ffb2c5" />
        <g className="kbg-arms">
          <ellipse cx="13" cy="70" rx="8" ry="12" transform="rotate(-32 13 70)" />
          <ellipse cx="99" cy="62" rx="8" ry="12" transform="rotate(32 99 62)" />
        </g>
        {n !== 2 && n !== 4 && <path d="M52 77L64 83L52 89Z" stroke="white" strokeWidth="2" fill="#fff" />}
      </g>
    </svg>
  );
}

// 효과의 시간축은 서버 발표 시점에 고정한다. 새로고침이나 위치 변경으로 처음부터 재생하지 않는다.
function particles(canvas: HTMLCanvasElement, e: SceneEvent, offset: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const type = e.kind;
  const gold = ["crown", "jackpot"].includes(type);
  const symbols: Record<string, string[]> = {
    heart: ["💗", "💕", "💖"],
    gift: ["🎀", "⭐", "🎁"],
    bloom: ["🌸", "🌼"],
    drop: ["✦", "★", "▶"],
    gem: ["💎", "✦"],
    balloon: ["🎈", "🎈", "💖"],
    jackpot: ["🪙", "✦", "⭐"],
    crown: ["✦", "⭐", "✨"],
  };
  const r = (i: number) => Math.abs(Math.sin(i * 78.23 + 17.3) * 4187) % 1;
  const count = Math.round(
    (type === "fire" ? 220 : 80) *
      e.level *
      (matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.3 : 1),
  );
  let raf = 0;
  const draw = () => {
    const t = (Date.now() + offset - e.at) / e.ms;
    if (t > 1) return;
    const w = Math.max(1, Math.round(canvas.clientWidth)),
      h = Math.max(1, Math.round(canvas.clientHeight)),
      unit = Math.min(w, h);
    const ratio = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.scale(ratio, ratio);
    }
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < count; i++) {
      const a = r(i) * Math.PI * 2,
        b = r(i + 291),
        c = r(i + 117),
        side = i % 2;
      let p = (t - c * 0.36) / 0.64,
        x = w / 2,
        y = h / 2;
      const burst = type === "fire" || (type === "jackpot" && i % 2 === 0);
      if (burst) {
        const k = i % 7;
        p = (t - k * 0.1) / 0.28;
        x = w * (0.12 + 0.76 * r(k + 81));
        y = h * (0.15 + 0.52 * r(k + 63));
        if (p < 0 && p > -0.3) {
          ctx.fillStyle = "#fff8b2";
          ctx.fillRect(x, y - p * h * 2, 2, unit * 0.05);
          continue;
        }
        const radius = unit * (1 - (1 - p) ** 3) * (0.09 + 0.27 * b);
        x += Math.cos(a) * radius;
        y += Math.sin(a) * radius + unit * 0.13 * p * p;
      } else if (["heart", "drop", "balloon"].includes(type)) {
        x = w * b + unit * 0.07 * Math.sin(10 * p + a);
        y = h * (1.1 - p * 1.26);
      } else if (["bloom", "gem", "crown", "jackpot"].includes(type)) {
        x = w * b + unit * 0.12 * Math.sin(p * (type === "bloom" ? 9 : 3) + a);
        y = h * (1.24 * p - 0.15);
      } else if (type === "gift") {
        p = (t - 0.22 - c * 0.11) / 0.66;
        x += unit * Math.cos(a) * p * (0.3 + b);
        y += unit * ((Math.sin(a) - 0.7) * p + 1.3 * p * p);
      } else {
        x = w * (side + (side ? -1 : 1) * p * (0.3 + b));
        y = h * (0.78 - (1.7 + c) * p + 2.1 * p * p);
      }
      if (p < 0 || p > 1) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = Math.min(1, (1 - p) * 4, (1 - t) * 7);
      ctx.fillStyle = gold ? ["#ffe78e", "#fff", "#ffa734"][i % 3] : [...colors, "#fff"][i % 6];
      const size = unit * (0.024 + b * 0.05);
      if (burst) {
        ctx.rotate(a);
        ctx.shadowBlur = 7;
        ctx.shadowColor = ctx.fillStyle;
        ctx.fillRect(0, 0, size * 0.56, Math.max(2, size * 0.1));
      } else if (symbols[type]) {
        ctx.rotate(0.45 * Math.sin(p * 8 + a));
        ctx.font = size + "px system-ui";
        ctx.fillText(symbols[type][i % symbols[type].length], 0, 0);
      } else {
        ctx.rotate(a + 10 * p);
        ctx.fillRect(0, 0, size * 0.41, size * 0.22);
      }
      ctx.restore();
    }
    raf = requestAnimationFrame(draw);
  };
  draw();
  return () => cancelAnimationFrame(raf);
}
function Burst({ event, offset }: { event: SceneEvent; offset: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [delay] = useState(() => Math.min(0, event.at - Date.now() - offset));
  useEffect(() => {
    if (ref.current) return particles(ref.current, event, offset);
  }, [event.id, offset]);
  const icons: Record<string, string> = {
    fire: "🎆",
    heart: "💗",
    gift: "🎁",
    gem: "💎",
    pop: "🎉",
    bloom: "🌸",
    balloon: "🎈",
    crown: "👑",
    jackpot: "🏆",
  };
  return (
    <div
      className={"kbg-party kbg-" + event.kind}
      style={{ animationDuration: event.ms + "ms", animationDelay: delay + "ms" }}
    >
      <canvas ref={ref} />
      <div className="kbg-party-label" style={{ animationDelay: delay + "ms" }}>
        <div className="kbg-emblem">{event.kind === "drop" ? <Buddy /> : icons[event.kind]}</div>
        <strong>{event.label}</strong>
        {event.name && <b>{event.name}</b>}
      </div>
    </div>
  );
}
export function Party({ event, offset = 0 }: { event?: SceneEvent | null; offset?: number }) {
  const [active, setActive] = useState<{ id: string; offset: number } | null>(null);
  useEffect(() => {
    setActive(null);
    if (!event) return;
    const left = event.at - Date.now() - offset;
    if (left + event.ms <= 0) return;
    const a = setTimeout(() => setActive({ id: event.id, offset }), Math.max(0, left));
    const b = setTimeout(() => setActive(null), left + event.ms);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [event?.id]);
  return active && event && active.id === event.id ? (
    <Burst key={event.id} event={event} offset={active.offset} />
  ) : null;
}
