"use client";
import { useContext } from "react";
import { PausedAt, onFrame, reduceMotion } from "./preview";
import { useEffect, useRef } from "react";
import type { Layer } from "@/lib/klive/model";
import { cycle } from "@/lib/klive/playback";

type Glyph = { value: string; index: number; offset: number; marked: boolean };
function layout(
  p: CanvasRenderingContext2D,
  l: Layer,
  text: string,
  w: number,
  h: number,
) {
  const family = [
    'Pretendard, "Noto Sans KR", sans-serif',
    "serif",
    "monospace",
    'Pretendard, "Noto Sans KR", sans-serif',
    'Pretendard, "Noto Sans KR", sans-serif',
  ][l.font];
  const font = (size: number) =>
    (l.italic ? "italic " : "") +
    (l.font === 3 ? 300 : l.bold || l.font === 4 ? 900 : 500) +
    " " +
    size +
    "px " +
    family;
  p.font = font(l.size);
  const label = l.kind === "banner" ? l.label : "";
  const lw = label.trim()
    ? Math.min(w * 0.5, p.measureText(label).width + 32)
    : 0;
  const area = l.kind === "effect" ? h * 0.24 : h;
  const pad = Math.min(l.pad, w / 4, area / 4);
  const width = Math.max(1, w - lw - pad * 2);
  const flow = l.motion === 1 || l.motion === 2;
  const rows: { glyphs: Glyph[]; width: number }[] = [];
  const marked = new Set<number>();
  if (l.highlight.trim()) {
    for (
      let i = text.indexOf(l.highlight);
      i >= 0;
      i = text.indexOf(l.highlight, i + l.highlight.length)
    ) {
      for (let j = 0; j < l.highlight.length; j++) marked.add(i + j);
    }
  }
  let x = 0,
    count = 0,
    offset = 0;
  let glyphs: Glyph[] = [];
  function newline() {
    rows.push({ glyphs, width: glyphs.length ? x - l.spacing : 0 });
    x = 0;
    glyphs = [];
  }
  const chars =
    typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter("ko").segment(text), (v) => v.segment)
      : Array.from(text);
  for (const value of chars) {
    if (value.includes("\n")) newline();
    else {
      const advance = p.measureText(value).width;
      if (
        glyphs.length &&
        (l.vertical || (l.wrap && !flow && x + advance > width))
      )
        newline();
      glyphs.push({
        value,
        index: count++,
        offset: x,
        marked: marked.has(offset),
      });
      x += advance + l.spacing;
    }
    offset += value.length;
  }
  newline();
  const scale = l.fit
    ? Math.min(
        1,
        Math.max(1, area - 2 * pad) / (l.size * rows.length * l.leading),
        flow ? 1 : width / Math.max(1, ...rows.map((r) => r.width)),
      )
    : 1;
  const size = l.size * scale;
  const step = size * l.leading;
  const top =
    h -
    area +
    (l.valign === "top"
      ? pad
      : l.valign === "bottom"
        ? area - pad - step * rows.length
        : (area - step * rows.length) / 2);
  p.font = font(size);
  p.textBaseline = "middle";
  p.lineJoin = "round";
  return { lw, pad, rows, width, scale, top, size, count, step, flow, label };
}
function draw(
  p: CanvasRenderingContext2D,
  l: Layer,
  a: ReturnType<typeof layout>,
  w: number,
  h: number,
  v: number,
) {
  const { lw, pad, rows, width, scale, top, size, count, step, flow, label } =
    a;
  const color = l.motion === 19 ? "hsl(" + v * 360 + " 100% 72%)" : l.color;
  p.clearRect(0, 0, w, h);
  p.save();
  p.beginPath();
  p.rect(lw, 0, w - lw, h);
  p.clip();
  rows.forEach((row, i) => {
    const len = Math.max(1, row.width * scale);
    const x =
      lw +
      pad +
      (flow
        ? width - (width + len) * (l.motion === 1 ? v : 1 - v)
        : l.align === "left"
          ? 0
          : l.align === "right"
            ? width - len
            : (width - len) / 2);
    const y = top + step * (i + 0.5);
    let gradient: CanvasGradient | undefined;
    if (l.motion === 17) {
      const center = x + len * (v * 1.5 - 0.25);
      gradient = p.createLinearGradient(
        center - 0.25 * len,
        0,
        center + 0.25 * len,
        0,
      );
      [color, l.color2, "#ffffff", l.color2, color].forEach((color, j) =>
        gradient!.addColorStop(j / 4, color),
      );
    } else if (l.gradient) {
      const r = (l.gradientAngle * Math.PI) / 180,
        dx = Math.cos(r),
        dy = Math.sin(r),
        d = (Math.abs(dx) * len + Math.abs(dy) * size) / 2;
      gradient = p.createLinearGradient(
        x + len / 2 - dx * d,
        y - dy * d,
        x + len / 2 + dx * d,
        y + dy * d,
      );
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, l.color2);
    }
    function paint(
      value: string,
      left: number,
      base: number,
      marked: boolean,
      opacity = 1,
    ) {
      if (!value || opacity <= 0) return;
      p.save();
      p.globalAlpha = (opacity * l.textAlpha) / 100;
      p.fillStyle = color;
      if (l.shadow) {
        p.shadowBlur = l.shadow;
        p.shadowOffsetX = l.dx;
        p.shadowOffsetY = l.dy;
        p.shadowColor =
          (l.shade ?? l.line) +
          Math.round(l.shadeAlpha * 2.55)
            .toString(16)
            .padStart(2, "0");
        p.fillText(value, left, base);
        p.shadowOffsetX = p.shadowOffsetY = p.shadowBlur = 0;
        p.shadowColor = "transparent";
      }
      if (l.shine) {
        p.shadowColor = l.color2;
        p.shadowBlur = l.neon;
        p.fillText(value, left, base);
        p.shadowColor = "transparent";
        p.shadowBlur = 0;
      }
      p.fillStyle = l.depthColor;
      for (let j = l.depth; j > 0; j--)
        p.fillText(value, left + j * 0.62, base + j);
      if (l.outline2) {
        p.lineWidth = 2 * (l.outline + l.outline2);
        p.strokeStyle = l.color2;
        p.strokeText(value, left, base);
      }
      if (l.outline) {
        p.lineWidth = 2 * l.outline;
        p.strokeStyle = l.line;
        p.strokeText(value, left, base);
      }
      p.fillStyle = marked ? (l.accent ?? l.color2) : (gradient ?? color);
      p.fillText(value, left, base);
      if (l.underline || l.strike) {
        const width = p.measureText(value).width;
        if (l.underline)
          p.fillRect(left, base + size * 0.49, width, size * 0.05);
        if (l.strike) p.fillRect(left, base, width, size * 0.055);
      }
      p.restore();
    }
    let value = "",
      left = 0,
      marked = false;
    for (const g of row.glyphs) {
      if (
        l.motion === 10 &&
        g.index >= Math.floor(count * Math.min(1, v * 1.6))
      )
        break;
      const pos = x + g.offset * scale;
      if (l.motion === 11 || l.motion === 18 || l.spacing) {
        const f =
          l.motion === 11
            ? Math.max(0, Math.min(1, v * 1.45 * count - g.index))
            : 1;
        const dy =
          l.motion === 18
            ? (Math.sin(v * Math.PI * 2 + g.index * 0.62) * size * l.distance) /
              100
            : (1 - f) * size * 0.6;
        paint(g.value, pos, y + dy, g.marked, f);
      } else {
        if (g.marked !== marked) {
          paint(value, left, y, marked);
          value = "";
        }
        if (!value) {
          left = pos;
          marked = g.marked;
        }
        value += g.value;
      }
    }
    paint(value, left, y, marked);
  });
  p.restore();
  if (lw) {
    p.save();
    p.fillStyle = l.bg2;
    p.fillRect(0, 0, lw, h);
    p.fillStyle = "#ffffff";
    p.textAlign = "center";
    p.fillText(label, lw / 2, h / 2, lw * 0.88);
    p.restore();
  }
}
export function Title({
  l,
  text,
  epoch,
}: {
  l: Layer;
  text: string;
  epoch: number;
}) {
  const paused = useContext(PausedAt);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const p = el.getContext("2d");
    if (!p) return;
    const a = layout(p, l, text, el.width, el.height);
    const animated =
      epoch && !reduceMotion() && [1, 2, 10, 11, 17, 18, 19].includes(l.motion);
    function paint() {
      const t = Math.max(0, ((paused || Date.now()) - epoch) / 1000 - l.delay);
      draw(p!, l, a, el!.width, el!.height, animated ? cycle(l, t) : 0.65);
    }
    paint();
    if (animated && !paused) return onFrame(paint);
  }, [l, text, paused, epoch]);
  return (
    <canvas
      ref={ref}
      width={Math.ceil(l.w * 7.2)}
      height={Math.ceil(l.h * 12.8)}
      aria-label={text}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
    />
  );
}
