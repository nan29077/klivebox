import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getSettingsMap } from "@/lib/settings";
import { brandTone } from "./brand";
import { brandPalettes, tintBrand } from "./brandPalette";
import { mainConceptKey, parseMainConcept } from "./mainConcept";

export const shareTemplates = {
  platform: "#f6eadc", group: "#f3e9dd", brand: "#eee9d6",
  "live-channel": "#f1f5ff", "live-watch": "#fff0eb",
} as const;
export type ShareTemplate = keyof typeof shareTemplates;

// 공통 공유 카드와 셀러가 슬로건을 지정한 카드에서 같은 로고 영역을 그린다.
export async function shareArtwork(name: ShareTemplate) {
  const [settings, image, logo] = await Promise.all([
    getSettingsMap(),
    readFile(join(process.cwd(), "public/klivebox/site-imagery", name + "-share.jpg"), "base64"),
    readFile(join(process.cwd(), "public/klivebox/logo-light.svg"), "utf8"),
  ]);
  const tone = brandTone(parseMainConcept(settings[mainConceptKey]));
  const svg = tintBrand(logo, brandPalettes.get(tone)!, false);
  const position = name.startsWith("live-") ? "52 89" : "58 97";
  return `<image width="1200" height="630" xlink:href="data:image/jpeg;base64,${image}"/>
    <rect width="420" height="168" fill="${shareTemplates[name]}"/>
    <g transform="translate(${position}) scale(1.2)">${svg}</g>`;
}
