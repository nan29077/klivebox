export const categories = ["계절·날씨", "기념일", "쇼핑·세일", "축하·응원", "분위기"];
export const strengths = ["약하게", "보통", "강하게"];
export const durations = [0, 30, 60, 180, 600];
export function durationLabel(seconds: number) {
  return seconds === 0 ? "계속" : seconds < 60 ? seconds + "초" : seconds / 60 + "분";
}
function effect(
  id: string,
  name: string,
  category: number,
  art: string,
  motion: string,
  counts: number[],
  seconds: number,
  size = 22,
) {
  return { id, name, category, art: art.split(" "), motion, counts, seconds, size };
}
export const roomEffects = [
  effect("snow", "눈 내리기", 0, "snow flake dot", "fall", [15, 28, 42], 13, 20),
  effect("cherry", "벚꽃 흩날리기", 0, "petal sakura petal", "sway", [10, 19, 32], 10, 23),
  effect("maple", "가을 낙엽", 0, "leaf ginkgo", "sway", [8, 16, 26], 12, 28),
  effect("rain", "봄비", 0, "rain", "rain", [18, 32, 48], 3, 24),
  effect("wind", "회오리바람", 0, "wind leaf dot", "spiral", [9, 16, 25], 8, 26),
  effect("christmas", "크리스마스", 1, "snow flake dot", "fall", [10, 19, 30], 14, 20),
  effect("newyear", "새해 불꽃놀이", 1, "firework", "burst", [3, 5, 8], 6, 98),
  effect("lucky", "설날 복주머니", 1, "pouch star coin", "sway", [7, 12, 20], 12, 30),
  effect("moon", "추석 보름달", 1, "star cloud dot", "glow", [7, 14, 22], 8, 26),
  effect("sale", "특가 세일", 2, "ribbon confetti blue", "fall", [14, 26, 42], 8, 18),
  effect("clock", "타임세일", 2, "clock star", "sway", [6, 11, 16], 11, 31),
  effect("deadline", "마감 임박", 2, "ember", "rise", [5, 10, 16], 7, 14),
  effect("coupon", "쿠폰 비", 2, "coupon ticket", "sway", [6, 12, 18], 10, 36),
  effect("truck", "무료배송", 2, "truck", "drive", [1, 2, 3], 14, 55),
  effect("goal", "목표 달성", 3, "flower star ribbon", "fountain", [12, 24, 36], 7, 24),
  effect("balloon", "축하 풍선", 3, "balloon mint gold", "rise", [6, 11, 17], 13, 38),
  effect("hearts", "하트 뿜뿜", 3, "heart blush", "fountain", [8, 15, 25], 8, 26),
  effect("bubble", "비눗방울", 4, "bubble", "rise", [8, 16, 26], 15, 37),
  effect("sparkle", "반짝이 가루", 4, "star diamond dot", "glow", [13, 24, 36], 5, 21),
  effect("firefly", "반딧불", 4, "firefly", "float", [9, 18, 30], 9, 20),
];
export type RoomEffect = { id: string; level: number; until: number };
export function validEffect(v: unknown): v is RoomEffect {
  const a = v as RoomEffect;
  return (
    !!a &&
    roomEffects.some((e) => e.id === a.id) &&
    [0, 1, 2].includes(a.level) &&
    Number.isSafeInteger(a.until) &&
    a.until >= 0
  );
}
export function currentEffect(raw: string | undefined, now = Date.now()): RoomEffect | null {
  try {
    const e = JSON.parse(raw || "null");
    return validEffect(e) && (!e.until || e.until > now) ? { id: e.id, level: e.level, until: e.until } : null;
  } catch {
    return null;
  }
}
