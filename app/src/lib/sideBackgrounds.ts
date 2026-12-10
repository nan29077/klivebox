export const SIDE_BACKGROUND_SETTING_KEY = "site.sideBackground";
export const DEFAULT_SIDE_BACKGROUND_ID = "photo-studio";

export const SIDE_BACKGROUNDS = [
  {
    id: "photo-studio",
    label: "실사 1 · 라이브 스튜디오",
    description: "뷰티 셀러의 방송과 촬영 공간",
    category: "photo",
    src: "/side-backgrounds/photo-studio-panorama.webp?v=2",
  },
  {
    id: "photo-products",
    label: "실사 2 · 제품과 촬영 장비",
    description: "차분한 제품 진열과 라이브 촬영 공간",
    category: "photo",
    src: "/side-backgrounds/photo-products-panorama.webp?v=2",
  },
  {
    id: "photo-warehouse",
    label: "실사 3 · 창고 라이브",
    description: "상품 소개와 포장 현장",
    category: "photo",
    src: "/side-backgrounds/photo-warehouse-panorama.webp?v=2",
  },
  {
    id: "illustration-original",
    label: "K 라이브 박스 스튜디오",
    description: "방송을 준비하는 라이브 커머스 셀러",
    category: "illustration",
    src: "/klivebox/studio.webp",
  },
] as const;

export type SideBackgroundId = (typeof SIDE_BACKGROUNDS)[number]["id"];

export function findSideBackground(id: string | undefined) {
  return SIDE_BACKGROUNDS.find((option) => option.id === id)
    ?? SIDE_BACKGROUNDS.find((option) => option.id === DEFAULT_SIDE_BACKGROUND_ID)!;
}
