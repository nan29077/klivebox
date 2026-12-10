/** 일반 PC(16:9)와 와이드(3:1) 사진을 같은 콘셉트로 짝지은 10종. */
export const BANNER_PRESET_IDS = [
  "beauty-studio",
  "beauty-blue",
  "fashion-showroom",
  "fashion-editorial",
  "food-live",
  "food-fresh",
  "live-platform",
  "seller-orders",
  "brand-space",
  "seller-partners",
] as const;
export type BannerPresetId = (typeof BANNER_PRESET_IDS)[number];
const names = [
  "코스메틱 스튜디오",
  "블루 뷰티 라이브",
  "패션 쇼룸",
  "패션 에디토리얼",
  "푸드 라이브 키친",
  "프레시 푸드 라이브",
  "라이브 플랫폼",
  "셀러 주문 지원",
  "브랜드와 방송 공간",
  "셀러 파트너",
];
export const BANNER_IMAGE_PRESETS = BANNER_PRESET_IDS.map((id, index) => ({
  id,
  name: names[index],
  desktop: `/izbeau/banners/v3/${id}-desktop.webp`,
  wide: `/izbeau/banners/v3/${id}-wide.webp`,
}));
export const DEFAULT_BANNER_PRESETS: Record<
  "beauty" | "fashion" | "food",
  BannerPresetId
> = {
  beauty: "beauty-studio",
  fashion: "fashion-showroom",
  food: "food-live",
};
/** 휴대폰 가로 화면을 제외하고 21:9 계열의 넓은 PC 창에만 사용한다. */
export const WIDE_BANNER_MEDIA =
  "(min-width: 1600px) and (min-aspect-ratio: 21/10)";
export function bannerPreset(id: string) {
  return BANNER_IMAGE_PRESETS.find((item) => item.id === id);
}
