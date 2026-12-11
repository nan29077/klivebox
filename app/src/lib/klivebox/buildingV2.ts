export const buildingV2Designs = [
  { id: "seongsu", name: "성수 햇살 쇼룸", paper: "#f8ead5", accent: "#495337" },
  { id: "yeonnam", name: "연남 골목 편집숍", paper: "#f7e9df", accent: "#774d37" },
  { id: "hannam", name: "한남 리빙 아틀리에", paper: "#f3ecdb", accent: "#365144" },
  { id: "onair", name: "온에어 라이브 하우스", paper: "#eeecfa", accent: "#474d77" },
  { id: "clay", name: "클레이 디저트 타운", paper: "#faeaf0", accent: "#745267" },
  { id: "market", name: "라벤더 수채화 장터", paper: "#f3edfb", accent: "#594977" },
  { id: "terracotta", name: "테라코타 메이커 공방", paper: "#f9e6d7", accent: "#814735" },
  { id: "sunny", name: "햇살 셀 애니메이션", paper: "#f5efcf", accent: "#416044" },
  { id: "hanok", name: "노을 한옥 쇼룸", paper: "#f5e6e9", accent: "#664653" },
  { id: "clock", name: "별빛 시계 상점", paper: "#f4ebd9", accent: "#365254" },
  { id: "spring-terrace", name: "봄날의 벚꽃 테라스", paper: "#f7e9e8", accent: "#674258", season: "봄" },
  { id: "spring-greenhouse", name: "봄빛 온실 쇼룸", paper: "#edf2df", accent: "#315440", season: "봄" },
  { id: "summer-coast", name: "여름 바다 쇼룸", paper: "#e7f3f5", accent: "#265267", season: "여름" },
  { id: "summer-rain", name: "여름비 유리 스튜디오", paper: "#e7edf3", accent: "#344765", season: "여름" },
  { id: "autumn-maple", name: "가을 단풍 편집숍", paper: "#f7e7db", accent: "#7c3f36", season: "가을" },
  { id: "autumn-harvest", name: "가을 햇곡 마켓", paper: "#f7eed6", accent: "#684923", season: "가을" },
  { id: "winter-snow", name: "눈 내린 유리 상점", paper: "#edf1f8", accent: "#36496b", season: "겨울" },
  { id: "winter-gifts", name: "겨울 선물 쇼룸", paper: "#f3e6eb", accent: "#684253", season: "겨울" },
  { id: "city-gallery", name: "어반 모듈 갤러리", paper: "#f1ece4", accent: "#57506d", season: "도시" },
  { id: "neon-studio", name: "네온 라이브 라운지", paper: "#eee8f7", accent: "#504073", season: "도시" },
] as const;
export type BuildingV2Id = typeof buildingV2Designs[number]["id"];
// 장면에 이미 그려진 인물의 위치. PC 원본과 모바일 크롭 기준 좌표(%).
export const buildingV2MotionPoints: Record<BuildingV2Id, readonly [number, number, number, number]> = {
  seongsu: [49, 21, 49, 21], yeonnam: [51, 21, 55, 21], hannam: [46, 25, 42, 25],
  onair: [53, 19, 51, 20], clay: [48, 31, 46, 32], market: [47, 44, 45, 44],
  terracotta: [47, 51, 43, 52], sunny: [51, 33, 52, 33], hanok: [46, 37, 45, 37], clock: [48, 23, 48, 23],
  "spring-terrace": [49, 40, 48, 40], "spring-greenhouse": [50, 40, 49, 41],
  "summer-coast": [50, 42, 48, 42], "summer-rain": [48, 48, 46, 49],
  "autumn-maple": [48, 40, 47, 41], "autumn-harvest": [47, 43, 42, 43],
  "winter-snow": [50, 41, 52, 41], "winter-gifts": [48, 38, 46, 38],
  "city-gallery": [48, 40, 45, 40], "neon-studio": [48, 40, 46, 41],
};
export const findBuildingV2 = (id: unknown) => buildingV2Designs.find(option => option.id === id);
export const buildingV2Image = (id: BuildingV2Id, variant: "wide" | "mobile" | "thumb" = "wide") => `/klivebox/building-v2/${id}-${variant}.webp`;
export const buildingV2FloorUrl = (floor: string, design: BuildingV2Id) => `/building-tour/${floor}?design=${design}`;
