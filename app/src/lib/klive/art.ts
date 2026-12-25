import { roomEffects } from "@/lib/live/roomEffects";
import { effectStickerSrc } from "@/lib/live/chatEffects";

const asset = (id: string) => "/hq/studio/" + id + ".webp";
type Anchor = "head" | "eyes" | "nose" | "lip" | "cheek";
// 머리 기준은 이마 위쪽, 나머지는 얼굴 추적점. 폭과 보정량은 얼굴 너비 단위다.
function part(id: string, anchor: Anchor, width: number, dx = 0, dy = 0) {
  return { src: id.startsWith("/") ? id : asset(id), anchor, width, dx, dy };
}
function cheeks(id: string, width = 0.18) {
  return [part(id, "cheek", width, -0.06), part(id, "cheek", width, 0.06)];
}
const head = (id: string, width: number, dy: number, dx = 0) => [
  part(id, "head", width, dx, dy),
];
export const faceArt = [
  ...Array.from({ length: 16 }, (_, i) => {
    const n = i + 1;
    const nose =
      n === 9
        ? "pig"
        : n === 12 || n === 13
          ? "beak"
          : [1, 2, 7, 15].includes(n)
            ? "rose"
            : "nose";
    return [
      ...head(
        "ears-" + n,
        1.24,
        [
          0.32, 0.13, 0.07, 0.14, 0.14, 0.13, 0.12, 0.12, 0.12, 0.13, 0.19,
          0.14, 0.1, 0.13, 0.1, 0.12,
        ][i] * -1,
      ),
      part(nose, "nose", nose === "pig" ? 0.26 : nose === "beak" ? 0.22 : 0.15),
      ...cheeks("blush", 0.17),
    ];
  }),
  head("bow", 0.5, -0.04, 0.41),
  head("flower", 0.4, 0.14, -0.45),
  head("crown", 0.75, -0.23),
  head("tiara", 0.95, -0.13),
  head("wreath", 1.06, -0.06),
  head("ears-22", 1.25, -0.28),
  head("ears-23", 1.25, -0.1),
  head("ears-24", 1.25, -0.1),
  head("pearls", 0.85, -0.03),
  head("halo", 0.93, -0.52),
  head("sprout", 0.58, -0.47),
  head("hearts", 0.98, -0.21),
  head("beret", 1.18, -0.15),
  head("beanie", 1.21, -0.25),
  head("cap", 1.28, -0.18),
  head("santa", 1.27, -0.21),
  head("birthday", 0.73, -0.41),
  [part("glasses", "eyes", 2)],
  [part("pig", "nose", 0.26)],
  [part("mustache", "lip", 0.39)],
  cheeks("star"),
  cheeks("heart"),
  head("cloud", 0.6, -0.41),
  head("rainbow", 0.97, -0.35),
  head("butterfly", 0.45, 0.02, 0.43),
  head("cherry", 0.43, 0.02, -0.42),
  head("strawberry", 0.46, -0.06, 0.41),
  head("lemon", 0.45, -0.05, -0.43),
  head("sunflower", 0.5, -0.06, 0.41),
  head("jewel", 0.42, -0.1),
  head(effectStickerSrc("winter"), 0.41, 0.03, 0.41),
  head(effectStickerSrc("wait"), 0.56, -0.4),
  cheeks("wingheart", 0.24),
  cheeks("winkstar", 0.24),
];

// 이전 장면에서 직접 입력한 입자 문구는 그대로 재생한다.
const legacy = [
  "❄",
  "🌸",
  "🍁",
  "💧",
  "🍃",
  "🎄",
  "🎆",
  "🧧",
  "🌕",
  "🎉",
  "⏰",
  "🔥",
  "🎫",
  "🚚",
  "🌼",
  "🎈",
  "💗",
  "🫧",
  "✨",
  "✦",
];
const particles: Record<string, string> = {
  snow: effectStickerSrc("winter"),
  cherry: asset("petal"),
  maple: effectStickerSrc("autumn"),
  rain: asset("rain"),
  wind: asset("wind"),
  christmas: effectStickerSrc("christmas"),
  newyear: effectStickerSrc("newyear"),
  lucky: asset("pouch"),
  moon: asset("moon"),
  sale: effectStickerSrc("sale"),
  clock: effectStickerSrc("timesale"),
  deadline: effectStickerSrc("fire"),
  coupon: effectStickerSrc("coupon"),
  truck: effectStickerSrc("freeship"),
  goal: effectStickerSrc("event"),
  balloon: asset("balloon"),
  hearts: asset("heart"),
  bubble: asset("bubble"),
  sparkle: effectStickerSrc("sparkle"),
  firefly: asset("firefly"),
};
export const particleArt = Object.fromEntries(
  roomEffects.map(({ id }, i) => [
    id,
    { src: particles[id], legacy: legacy[i] },
  ]),
);
export function particleSource(l: {
  kind: string;
  src: string;
  art: string;
  text: string;
}) {
  const item = particleArt[l.art];
  return l.kind === "effect" &&
    !l.src &&
    item &&
    (!l.text || l.text === item.legacy)
    ? item.src
    : undefined;
}

export const sceneArt = [
  "start",
  "ordernow",
  "newitem",
  "flash",
  "freeship",
  "coupon",
  "orderthanks",
  "congrats",
  "fewleft",
  "@coffee",
  "lastcall",
  "@cinema",
  "@fashion",
  "@makeup",
  "@food",
  "qna",
  "love",
  "gift",
  "shiptoday",
  "alarm",
].map((id) => (id.startsWith("@") ? asset(id.slice(1)) : effectStickerSrc(id)));
