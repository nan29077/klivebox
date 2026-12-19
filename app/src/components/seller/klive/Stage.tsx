"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { type Layer, faceArt } from "@/lib/klive/model";
import { Title } from "./Title";
import { Motion, Picture } from "./Playback";
import css from "./Editor.module.css";
const anim = [
  "",
  "left",
  "right",
  "up",
  "down",
  "sway",
  "float",
  "breathe",
  "zoom",
  "hop",
  "type",
  "type",
  "enter",
  "shrink",
  "fade",
  "slide",
  "shake",
  "sheen",
  "wave",
  "hue",
  "",
  "spin",
  "spark",
];
const alpha = (s: string, n: number) =>
  s +
  Math.round(n * 2.55)
    .toString(16)
    .padStart(2, "0");
export function Artwork({
  l,
  elapsed = 0,
  small = false,
  preview = false,
  epoch = 0,
}: {
  l: Layer;
  elapsed?: number;
  small?: boolean;
  preview?: boolean;
  epoch?: number;
}) {
  const t = Math.max(0, elapsed - l.delay);
  const delayTime = elapsed < l.delay;
  const timer = Math.max(
    0,
    Math.floor(
      l.until ? (l.until - Date.now()) / 1000 : (Number(l.text) || 300) - t,
    ),
  );
  const phrases = l.text.split("|");
  const text =
    l.kind === "clock"
      ? new Date().toLocaleTimeString("ko-KR", { hour12: false })
      : l.kind === "timer"
        ? Math.floor(timer / 60) + ":" + String(timer % 60).padStart(2, "0")
        : l.kind === "list"
          ? "구매자 목록"
          : l.kind === "price"
            ? l.text + "  ·  방송가"
            : l.kind === "product"
              ? "현재 소개 상품"
              : phrases[Math.floor((t * l.speed) / 3) % phrases.length];
  const src = l.slides.length
    ? [l.src, ...l.slides].filter(Boolean)[
        Math.floor((t * l.speed) / 3) %
          [l.src, ...l.slides].filter(Boolean).length
      ]
    : l.src;
  const c = alpha(l.bg, l.alpha);
  const bg = [
    "transparent",
    c,
    c,
    c,
    c,
    c,
    c,
    alpha(l.bg, 40),
    "repeating-linear-gradient(45deg," + c + " 0 10px," + l.bg2 + " 10px 14px)",
    "repeating-conic-gradient(" +
      c +
      " 0 25%," +
      l.bg2 +
      " 0 50%) 0 0 / 20px 20px",
    "radial-gradient(" + l.bg2 + " 12%,transparent 13%) 0 0 / 10px 10px " + c,
    "linear-gradient(110deg," + c + "," + alpha(l.bg2, l.alpha) + ")",
    'center / cover url("' + src + '")',
  ];
  const font = ["sans-serif", "serif", "monospace", "sans-serif", "sans-serif"][
    l.font
  ];
  const size = Math.min(
    l.size,
    Math.max(12, (l.w * 7.2) / (Math.max(1, text.length) * 0.52)),
    l.h * 10,
  );
  const u = (n: number) => n / 7.2 + "cqw";
  const style: CSSProperties = {
    position: "relative",
    width: "100%",
    height: "100%",
    color: l.color,
    display: "flex",
    alignItems: { top: "start", middle: "center", bottom: "end" }[l.valign],
    justifyContent:
      l.align === "left" ? "start" : l.align === "right" ? "end" : "center",
    textAlign: l.align,
    background: bg[l.style],
    borderRadius:
      l.style === 3 ? "999px" : u([1, 4, 6].includes(l.style) ? 0 : l.radius),
    clipPath:
      l.style === 4
        ? "polygon(0 0,100% 0,94% 50%,100% 100%,0 100%,6% 50%)"
        : l.style === 5
          ? "polygon(0 0,100% 0,100% 85%,32% 85%,24% 100%,24% 85%,0 85%)"
          : undefined,
    border: l.border ? u(l.border) + " solid " + l.line : "",
    overflow: l.kind === "effect" ? "visible" : "hidden",
    padding: l.kind === "image" ? 0 : u(l.pad),
    fontFamily: font,
    fontSize: small ? "11px" : u(size),
    lineHeight: l.leading,
    letterSpacing: u(l.spacing),
    fontWeight: l.font === 3 ? 300 : l.bold || l.font === 4 ? 900 : 500,
    textDecoration: [
      l.underline ? "underline" : "",
      l.strike ? "line-through" : "",
    ].join(" "),
    fontStyle: l.italic ? "italic" : "normal",
    WebkitTextStroke: l.outline ? u(l.outline) + " " + l.line : undefined,
    paintOrder: "stroke fill",
    textShadow:
      l.shadow || l.shine || l.outline2
        ? u(l.dx) +
          " " +
          u(l.dy) +
          " " +
          u(l.shadow + l.outline2) +
          " " +
          (l.shine ? l.color2 : l.line)
        : "",
    filter:
      "brightness(" +
      l.brightness +
      "%) contrast(" +
      l.contrast +
      "%) saturate(" +
      l.saturation +
      "%)",
    opacity: l.opacity / 100,
  };
  const moving: CSSProperties = {
    animationName: css[anim[l.motion]],
    animationDuration: (l.kind === "banner" ? 9 : 3) / l.speed + "s",
    animationDelay: l.gap + "s",
    animationTimingFunction: "linear",
    animationIterationCount:
      l.repeat || ([12, 13, 14, 15].includes(l.motion) ? 1 : "infinite"),
    animationFillMode: "both",
    whiteSpace: l.kind === "banner" ? "nowrap" : "pre-wrap",
    writingMode: l.vertical ? "vertical-rl" : "horizontal-tb",
    ...(l.gradient
      ? {
          backgroundImage:
            "linear-gradient(90deg," + l.color + "," + l.color2 + ")",
          backgroundClip: "text",
          color: "transparent",
        }
      : {}),
  };
  if (preview && (delayTime || (l.duration > 0 && t >= l.duration)))
    return null;
  if (l.kind === "effect" && !src)
    return (
      <div style={{ ...style, overflow: "hidden" }}>
        {Array.from({ length: small ? 5 : l.count }, (_, i) => (
          <span
            key={i}
            style={{
              position: "absolute",
              left: ((i * 37 + 13) % 98) + "%",
              fontSize: small ? 14 : u(l.size * (0.6 + (i % 4) * 0.15)),
              animation:
                css.fall +
                " " +
                (5 + (i % 4)) / l.speed +
                "s linear -" +
                (i * 1.71 + 2) +
                "s infinite",
            }}
          >
            {text}
          </span>
        ))}
      </div>
    );
  if (!small)
    return (
      <Motion
        preview={preview}
        l={l}
        epoch={epoch}
        style={{
          ...style,
          background: l.style === 12 ? undefined : style.background,
          filter: undefined,
          padding: 0,
        }}
      >
        {src ? (
          <Picture l={l} epoch={epoch} />
        ) : l.kind === "image" ? (
          <span>사진 추가</span>
        ) : null}
        {l.kind !== "image" && l.kind !== "shape" && (
          <Title l={l} text={text} epoch={epoch} />
        )}
      </Motion>
    );
  return (
    <div style={style}>
      {src && l.style !== 12 && (
        <img
          data-motion
          alt=""
          src={src}
          draggable={false}
          style={{
            ...moving,
            position: "absolute",
            objectFit: l.kind === "effect" ? "contain" : "cover",
            width: "100%",
            height: l.kind === "effect" ? "76%" : "100%",
            top: 0,
            left: 0,
            scale: (l.flip ? -l.crop : l.crop) + " " + l.crop,
          }}
        />
      )}
      {l.kind === "image" ? (
        !src && <span>사진 추가</span>
      ) : (
        <>
          {l.kind === "banner" && l.label && (
            <strong
              style={{
                background: l.bg2,
                position: "absolute",
                left: 0,
                zIndex: 1,
                padding: "5% 3%",
              }}
            >
              {l.label}
            </strong>
          )}
          <span
            data-motion
            style={{
              ...moving,
              ...(src ? { position: "absolute", bottom: "4%" } : {}),
            }}
          >
            {l.highlight
              ? text.split(l.highlight).map((s, i) => (
                  <span key={i}>
                    {i > 0 && (
                      <em style={{ color: l.color2 }}>{l.highlight}</em>
                    )}
                    {s}
                  </span>
                ))
              : text}
          </span>
        </>
      )}
    </div>
  );
}
export function Face({ index }: { index: number }) {
  return index ? <span className={css.face}>{faceArt[index - 1]}</span> : null;
}
export function useTimer(seed: number) {
  const [n, set] = useState(0);
  useEffect(() => {
    set(0);
    const id = setInterval(() => set((Date.now() - seed) / 1000), 500);
    return () => clearInterval(id);
  }, [seed]);
  return n;
}
