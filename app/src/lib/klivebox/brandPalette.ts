import { buildingV2Designs } from "./buildingV2";
import { buildingDesigns } from "./mainConcept";
import { regularDesigns } from "./regular";
import { scrollTheme } from "./landingInfo";
import type { BrandTone } from "./brand";

type Palette = { paper: string; accent: string; ink: string; dark: boolean; lightAccent?: string };

// 밝은 외벽 색은 그대로 글자로 쓰지 않고 같은 계열의 짙은 색과 짝을 이룬다.
const facadeInks = {
  atrium: "#83511e", brick: "#994939", arcade: "#78563d", cobalt: "#3652a5", cascade: "#50559a",
  loft: "#734695", copper: "#815909", wave: "#a34422", hanok: "#8d416c", observatory: "#735033",
} satisfies Record<typeof buildingDesigns[number]["id"], string>;

export const brandPalettes = new Map<BrandTone, Palette>([["scroll", { ...scrollTheme, dark: true, lightAccent: "#846017" }]]);
const lightAccents: Record<string, string> = { noir: "#885619", navy: "#765225", neon: "#006866" };
for (const d of regularDesigns) brandPalettes.set(`regular-${d.id}`, { ...d, lightAccent: lightAccents[d.id] });
for (const d of buildingV2Designs) {
  brandPalettes.set(`v2-${d.id}`, { ...d, ink: mix(d.accent, "#12121a", 0.55), dark: false });
}
for (const d of buildingDesigns) {
  const accent = facadeInks[d.id];
  brandPalettes.set(`building-${d.id}`, {
    paper: mix(d.color, "#ffffff", 0.72), ink: mix(accent, "#16121b", 0.65), accent, dark: false,
  });
}

function channels(hex: string) {
  const rgb = hex.length === 4 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
  return [0, 2, 4].map(i => parseInt(rgb.slice(i, i + 2), 16));
}

function mix(a: string, b: string, amount: number) {
  const target = channels(b);
  return "#" + channels(a).map((v, i) =>
    Math.round(v * (1 - amount) + target[i] * amount).toString(16).padStart(2, "0")
  ).join("");
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map(c => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function brandColors(palette: Palette, dark: boolean) {
  const paper = dark ? "#302d38" : "#ede5dc";
  const surface = dark === palette.dark ? palette.paper : paper;
  const target = dark ? "#ffffff" : "#0b0b12";

  // 실제 메인의 바탕과 공통 헤더 양쪽에서 대비를 확보한다.
  function legible(color: string, minimum: number) {
    for (let step = 0; step <= 40; step++) {
      const candidate = mix(color, target, step / 40);
      if (Math.min(contrast(candidate, surface), contrast(candidate, paper)) >= minimum) return candidate;
    }
    return target;
  }

  const ink = legible(palette.dark === dark ? palette.ink : mix(palette.accent, target, 0.87), 7);
  const accent = legible(dark ? palette.accent : palette.lightAccent ?? palette.accent, 4.8);
  const middle = legible(mix(accent, dark ? "#ffffff" : "#faf9f6", 0.12), 3.5);
  const edge = legible(mix(accent, dark ? "#191827" : ink, 0.35), 3.3);
  const shine = legible(mix(accent, "#ffffff", dark ? 0.6 : 0.4), 3.1);
  return { ink, accent, middle, edge, shine };
}

// 원본 B안 경로는 하나만 관리하고, 미리 정한 채색 영역만 바꾼다.
export function tintBrand(svg: string, palette: Palette, dark: boolean) {
  const { ink, accent, middle, edge, shine } = brandColors(palette, dark);
  const slots: Record<string, string> = {
    "#1558EA": middle, "#73ABFF": middle, "#1238BD": edge, "#4176FF": edge,
    "#08B7F2": shine, "#69E6FF": shine, "#152654": ink, "#F4FAFF": ink,
    "#0C1C40": ink, "#FFFFFF": ink, "#1657E4": accent, "#7FBAFF": accent, "#FF536A": middle,
  };
  return svg.replace(/#[A-F0-9]{6}/g, hex => slots[hex] ?? hex);
}
