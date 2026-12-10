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
] as const;
export type BuildingV2Id = typeof buildingV2Designs[number]["id"];
export const findBuildingV2 = (id: unknown) => buildingV2Designs.find(option => option.id === id);
export const buildingV2Image = (id: BuildingV2Id, variant: "wide" | "mobile" | "thumb" = "wide") => `/klivebox/building-v2/${id}-${variant}.webp`;
export const buildingV2FloorUrl = (floor: string, design: BuildingV2Id) => `/building-tour/${floor}?design=${design}`;
