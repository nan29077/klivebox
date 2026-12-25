"use client";
import { useContext } from "react";
import { PausedAt, onFrame, reduceMotion } from "./preview";
import { useEffect, useRef, type ReactNode, type CSSProperties } from "react";
import type { Layer } from "@/lib/klive/model";
import { sourceAt, frameAt, cycle } from "@/lib/klive/playback";

export function Picture({ l, epoch }: { l: Layer; epoch: number }) {
  const paused = useContext(PausedAt);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const images = new Map<string, HTMLImageElement>();
    let active = true,
      previous = "";
    function load(src: string) {
      if (!images.has(src)) {
        const img = new Image();
        images.set(src, img);
        img.onload = paint;
        img.src = src;
      }
      return images.get(src)!;
    }
    function paint() {
      if (!active || !el || !ctx) return;
      const { src, clip, ms } = sourceAt(
        l,
        Math.max(0, ((paused || Date.now()) - epoch) / 1000 - l.delay),
      );
      const img = load(clip?.sheet ?? src);
      const frame = clip ? frameAt(clip, l, ms) : 0;
      const key = img.src + "#" + frame;
      if (key === previous || !img.naturalWidth) return;
      previous = key;
      const cols = clip?.cols ?? 1,
        rows = clip ? Math.ceil(clip.delays.length / cols) : 1;
      const sw = img.naturalWidth / cols,
        sh = img.naturalHeight / rows;
      const { width: w, height: h } = el;
      const scale =
        (l.contain || l.kind === "effect"
          ? Math.min(w / sw, h / sh)
          : Math.max(w / sw, h / sh)) * l.crop;
      const bw = sw * scale,
        bh = sh * scale;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(
        ((w - bw) * l.focusX) / 100 + (l.flip ? bw : 0),
        ((h - bh) * l.focusY) / 100,
      );
      ctx.scale(l.flip ? -1 : 1, 1);
      ctx.drawImage(
        img,
        (frame % cols) * sw,
        Math.floor(frame / cols) * sh,
        sw,
        sh,
        0,
        0,
        bw,
        bh,
      );
      ctx.restore();
    }
    paint();
    const stop =
      !paused &&
      !reduceMotion() &&
      ((l.clips.length && l.playback !== "정지") || l.slides.length)
        ? onFrame(paint)
        : undefined;
    return () => {
      active = false;
      stop?.();
      images.forEach((img) => (img.onload = null));
    };
  }, [l, paused, epoch]);
  const height = l.kind === "effect" ? 0.76 : 1;
  return (
    <canvas
      data-picture
      ref={ref}
      width={Math.ceil(l.w * 7.2)}
      height={Math.ceil(l.h * 12.8 * height)}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: height * 100 + "%",
        filter:
          "brightness(" +
          l.brightness +
          "%) contrast(" +
          l.contrast +
          "%) saturate(" +
          l.saturation +
          "%)",
      }}
    />
  );
}
export function Motion({
  l,
  epoch,
  style,
  preview,
  children,
}: {
  l: Layer;
  epoch: number;
  style: CSSProperties;
  preview: boolean;
  children: ReactNode;
}) {
  const paused = useContext(PausedAt);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduceMotion()) {
      el.style.transform = "";
      el.style.opacity = String(l.opacity / 100);
      return;
    }
    function paint() {
      const t = Math.max(0, ((paused || Date.now()) - epoch) / 1000 - l.delay);
      const v = cycle(l, t),
        wave = Math.sin(v * Math.PI * 2);
      const intro = preview ? Math.min(1, t * 2) : 1,
        end =
          preview && l.duration
            ? Math.max(0, Math.min(1, (l.duration - t) * 2))
            : 1;
      let x =
          (l.enter === "왼쪽" ? intro - 1 : 0) +
          (l.exit === "오른쪽" ? 1 - end : 0),
        y = 0,
        angle = 0;
      let scale =
        (l.enter === "확대" ? intro : 1) * (l.exit === "축소" ? end : 1);
      let opacity =
        (l.opacity / 100) *
        (l.enter === "페이드" ? intro : 1) *
        (l.exit === "페이드" ? end : 1);
      const d = l.distance / 100;
      switch (l.motion) {
        case 3:
        case 4:
          y = (v - 0.5) * d * (l.motion === 3 ? -2 : 2);
          break;
        case 5:
          x += wave * d;
          break;
        case 6:
          y = wave * d * 0.3;
          break;
        case 7:
          opacity *= 0.78 + 0.22 * wave;
          break;
        case 8:
          scale *= 1 + wave * 0.09;
          break;
        case 9:
          y = -Math.abs(wave) * d * 0.25;
          break;
        case 12:
          scale *= Math.min(1, v * 5);
          break;
        case 13:
          scale *= Math.max(1, 2 - v * 5);
          break;
        case 14:
          opacity *= Math.min(1, v * 4);
          break;
        case 15:
          x += Math.min(0, v * 4 - 1);
          break;
        case 16:
          angle = Math.sin(v * Math.PI * 8) * 4;
          break;
        case 21:
          angle = 360 * v;
          break;
        case 22:
          opacity *= 0.75 + 0.25 * Math.cos(v * Math.PI * 4);
          break;
      }
      el!.style.transform =
        "translate(" +
        x * 100 +
        "cqw," +
        y * 100 +
        "cqw) rotate(" +
        angle +
        "deg) scale(" +
        scale +
        ")";
      el!.style.opacity = String(opacity);
    }
    paint();
    if (
      !paused &&
      ([3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 21, 22].includes(l.motion) ||
        (preview && (l.enter !== "없음" || l.exit !== "없음")))
    )
      return onFrame(paint);
  }, [l, paused, epoch, preview]);
  return (
    <div ref={ref} style={style}>
      {children}
    </div>
  );
}
