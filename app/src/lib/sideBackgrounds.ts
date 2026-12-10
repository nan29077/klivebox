export const SIDE_BACKGROUND_SETTING_KEY = "site.sideBackground";
export const DEFAULT_SIDE_BACKGROUND_ID = "photo-studio";

export const SIDE_BACKGROUNDS = [
  {
    id: "photo-studio",
    label: "실사 1 · 아침 시장 거리",
    description: "과일과 꽃이 놓인 따뜻한 상점 거리",
    category: "photo",
    src: "/side-backgrounds/street-market-panorama.webp",
  },
  {
    id: "photo-products",
    label: "실사 2 · 정원 광장",
    description: "나무와 하늘이 보이는 밝은 광장",
    category: "photo",
    src: "/side-backgrounds/street-courtyard-panorama.webp",
  },
  {
    id: "photo-warehouse",
    label: "실사 3 · 노을 테라스",
    description: "해 질 녘 도시가 내려다보이는 테라스",
    category: "photo",
    src: "/side-backgrounds/street-terrace-panorama.webp",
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
