import type { MainConcept } from "./mainConcept";

export type BrandTone = "scroll" | `regular-${MainConcept["regular"]}` |
  `building-${MainConcept["building"]}` | `v2-${MainConcept["v2"]}`;

export function brandTone(concept: MainConcept): BrandTone {
  switch (concept.layout) {
    case "regular": return `regular-${concept.regular}`;
    case "building": return `building-${concept.building}`;
    case "building-v2": return `v2-${concept.v2}`;
    case "scroll": return "scroll";
  }
}

export const brandAssets = [
  "logo-light.svg", "logo-dark.svg", "mark.svg", "mark-dark.svg", "favicon.svg",
  "apple-touch-icon.png", "icon-192.png", "icon-512.png", "media-artwork-512.png",
] as const;
export type BrandAsset = typeof brandAssets[number];

// 색상마다 주소가 달라진다. 브라우저가 이전 콘셉트의 파비콘을 재사용하지 않게 한다.
export const brandUrl = (tone: BrandTone, asset: BrandAsset) => `/klivebox/brand/${tone}/${asset}?v=1`;

export function brandIcons(tone: BrandTone, custom?: string) {
  const uploaded = custom && /^\/uploads\/[a-zA-Z0-9_.%-]+\.(?:png|jpe?g|webp|ico)$/i.test(custom);
  return {
    icon: uploaded ? custom : brandUrl(tone, "favicon.svg"),
    apple: brandUrl(tone, "apple-touch-icon.png"),
  };
}
