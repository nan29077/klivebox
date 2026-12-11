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
// PC 원본 너비에서 건물 오른쪽 벽이 닿는 위치(%).
export const buildingV2RightEdges: Record<BuildingV2Id, number> = {
  seongsu: 70, yeonnam: 68, hannam: 70, onair: 69, clay: 71, market: 70, terracotta: 69, sunny: 70, hanok: 69, clock: 68,
  "spring-terrace": 72, "spring-greenhouse": 72, "summer-coast": 70, "summer-rain": 73, "autumn-maple": 75,
  "autumn-harvest": 74, "winter-snow": 71, "winter-gifts": 71, "city-gallery": 72, "neon-studio": 73,
};
// 파노라마에서 오른쪽 벽과 움직임을 줄 실내 인물의 위치(%).
export const buildingV2PanoramaPoints: Record<BuildingV2Id, readonly [number, number, number]> = {
  seongsu: [64, 50, 32], yeonnam: [63, 51, 34], hannam: [65, 50, 33], onair: [64, 50, 33],
  clay: [64, 51, 33], market: [64, 49, 32], terracotta: [63, 52, 30], sunny: [64, 47, 32], hanok: [63, 52, 57], clock: [67, 48, 34],
  "spring-terrace": [66, 50, 45], "spring-greenhouse": [68, 51, 32], "summer-coast": [66, 46, 32], "summer-rain": [64, 51, 31],
  "autumn-maple": [63, 50, 31], "autumn-harvest": [64, 51, 32], "winter-snow": [65, 49, 33], "winter-gifts": [65, 50, 41],
  "city-gallery": [65, 49, 59], "neon-studio": [65, 49, 43],
};
// 초광폭 원본의 건물 오른쪽, 지붕, 바닥과 실내 인물의 위치(%).
export const buildingV2ExpandedPoints: Record<BuildingV2Id, readonly [number, number, number, number, number]> = {
  seongsu: [59, 10, 83, 52, 35], yeonnam: [58, 14, 82, 49, 60], hannam: [59, 14, 82, 54, 37],
  onair: [58, 22, 79, 49, 41], clay: [58, 8, 77, 49, 40], market: [58, 19, 80, 50, 40], terracotta: [58, 13, 82, 49, 36],
  sunny: [57, 13, 83, 49, 37], hanok: [58, 14, 85, 49, 38], clock: [57, 12, 81, 48, 33],
  "spring-terrace": [59, 10, 79, 51, 38], "spring-greenhouse": [59, 17, 81, 50, 47], "summer-coast": [58, 14, 81, 48, 39], "summer-rain": [57, 16, 82, 49, 38],
  "autumn-maple": [59, 14, 85, 51, 50], "autumn-harvest": [59, 14, 76, 51, 36], "winter-snow": [58, 20, 84, 54, 33], "winter-gifts": [59, 9, 75, 49, 33],
  "city-gallery": [59, 14, 84, 53, 38], "neon-studio": [59, 17, 84, 47, 37],
};
// 세로 시안의 오른쪽 벽, 지붕, 바닥과 실내 인물 위치(%).
export const buildingV2PortraitPoints: Record<BuildingV2Id, readonly [number, number, number, number, number]> = {
  seongsu: [69, 9, 89, 38, 32], yeonnam: [68, 8, 89, 43, 32], hannam: [68, 10, 86, 39, 41], onair: [67, 10, 88, 31, 32],
  clay: [71, 8, 87, 47, 24], market: [68, 9, 87, 33, 35], terracotta: [73, 6, 85, 44, 31],
  sunny: [70, 9, 85, 38, 33], hanok: [70, 10, 85, 44, 34], clock: [73, 5, 83, 38, 31],
  "spring-terrace": [73, 10, 87, 38, 41], "spring-greenhouse": [73, 9, 86, 33, 28],
  "summer-coast": [69, 12, 84, 31, 35], "summer-rain": [69, 12, 85, 31, 27],
  "autumn-maple": [72, 11, 84, 41, 41], "autumn-harvest": [70, 10, 88, 37, 32],
  "winter-snow": [69, 10, 86, 39, 28], "winter-gifts": [71, 6, 87, 42, 37], "city-gallery": [72, 12, 86, 40, 36], "neon-studio": [71, 7, 87, 37, 24],
};
// 기본 PC 원본에 그려진 인물의 위치(%).
export const buildingV2MotionPoints: Record<BuildingV2Id, readonly [number, number]> = {
  seongsu: [49, 21], yeonnam: [51, 21], hannam: [46, 25], onair: [53, 19], clay: [48, 31], market: [47, 44],
  terracotta: [47, 51], sunny: [51, 33], hanok: [46, 37], clock: [48, 23],
  "spring-terrace": [49, 40], "spring-greenhouse": [50, 40], "summer-coast": [50, 42], "summer-rain": [48, 48],
  "autumn-maple": [48, 40], "autumn-harvest": [47, 43], "winter-snow": [50, 41], "winter-gifts": [48, 38],
  "city-gallery": [48, 40], "neon-studio": [48, 40],
};
export const findBuildingV2 = (id: unknown) => buildingV2Designs.find(option => option.id === id);
export const buildingV2Image = (id: BuildingV2Id, variant: "wide" | "mobile" | "thumb" | "panorama" | "expanded" | "portrait" = "wide") => `/klivebox/building-v2/${id}-${variant}.webp`;
export const buildingV2FloorUrl = (floor: string, design: BuildingV2Id) => `/building-tour/${floor}?design=${design}`;
