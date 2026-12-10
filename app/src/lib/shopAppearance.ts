import { LIVE_MARGIN_DESIGNS } from "@/lib/liveSiteSettings";

const SCENE_DIRECTORY = "/shop-scenes";

const scenes = [
  { id: "honey-studio", label: "웜 스튜디오" },
  { id: "orchard", label: "햇살 과수원" },
  { id: "linen", label: "린넨 쇼룸" },
  { id: "botanical", label: "보태니컬" },
  { id: "live-studio", label: "라이브 스튜디오" },
] as const;

export const SHOP_BANNER_PRESETS = scenes.map(({ id, label }) => ({
  label,
  src: `${SCENE_DIRECTORY}/banner-${id}.webp`,
  thumbnail: `${SCENE_DIRECTORY}/banner-${id}.webp`,
}));

export const SHOP_MARGIN_PRESETS = [
  ...scenes.map(({ id, label }) => ({
    label,
    src: `${SCENE_DIRECTORY}/margin-${id}.webp`,
    thumbnail: `${SCENE_DIRECTORY}/margin-${id}.webp`,
  })),
  ...LIVE_MARGIN_DESIGNS,
];

export const SELLER_SHOP_MARGIN_PREFIX = "sellerShop.margin.";

export function sellerShopMarginKey(sellerId: string) {
  return `${SELLER_SHOP_MARGIN_PREFIX}${sellerId}`;
}

// undefined는 잘못된 값, null은 기본 이미지로 복원하는 값이다.
export function normalizeShopImage(value: unknown, maxLength = 2048): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const src = value.trim();
  if (!src) return null;
  if (src.length > maxLength || /[\u0000-\u001f\u007f\\]/.test(src)) return undefined;
  if (src.startsWith("/") && !src.startsWith("//")) return src;

  try {
    const url = new URL(src);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return src;
    }
  } catch {
    // 상대 경로와 HTTP(S) URL 외에는 저장하지 않는다.
  }
  return undefined;
}
