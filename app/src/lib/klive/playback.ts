import type { Clip, Layer } from "./model";

// 왕복 시 양 끝 프레임을 두 번 표시하지 않는다.
export function frameAt(clip: Clip, l: Layer, ms: number) {
  const n = clip.delays.length;
  if (l.playback === "정지") return Math.min(n, l.still) - 1;
  const order = clip.delays.map((_, i) => i);
  if (l.playback === "역방향") order.reverse();
  if (l.playback === "왕복") order.push(...order.slice(1, -1).reverse());
  const total = order.reduce((t, i) => t + clip.delays[i], 0);
  let t = Math.max(0, Math.floor(ms * l.playRate));
  if (l.loops && t >= l.loops * total)
    return l.playback === "왕복" ? 0 : order[order.length - 1];
  t %= total;
  for (const i of order) {
    if (t < clip.delays[i]) return i;
    t -= clip.delays[i];
  }
  return 0;
}
export function sourceAt(l: Layer, seconds: number) {
  const list = [...new Set([l.src, ...l.slides].filter(Boolean))];
  const period = l.slideTime / l.speed;
  const index = list.length > 1 ? Math.floor(seconds / period) : 0;
  const src = list[index % list.length] || "";
  return {
    src,
    clip: l.clips.find((a) => a.src === src),
    ms: (seconds - period * index) * 1000,
  };
}
export function selectSource(
  l: Layer,
  src: string,
  pool: Clip[],
  slides = l.slides,
) {
  const clips = [src, ...slides]
    .filter((url, i, a) => url && a.indexOf(url) === i)
    .flatMap((url) =>
      [...pool, ...l.clips].filter((c) => c.src === url).slice(0, 1),
    );
  return { src, slides, clips };
}
export function cycle(l: Layer, seconds: number) {
  const period = (l.kind === "banner" ? 9 : 3) / l.speed;
  const span = period + l.gap;
  const count = l.repeat || ([12, 13, 14, 15].includes(l.motion) ? 1 : 0);
  return count && seconds >= span * count
    ? 1
    : Math.min(1, (seconds % span) / period);
}
