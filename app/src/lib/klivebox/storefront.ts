export const groupBackdropPrefix = "klivebox.groupBackdrop.";
export const groupFeaturedPrefix = "klivebox.groupFeatured.";

export const storeDesigns = [
  { id: "editorial", initialBanner: "citrus", name: "에디토리얼", description: "잡지 표지처럼 나란히 놓인 타이틀과 사진" },
  { id: "market", initialBanner: "fitness", name: "프레시 마켓", description: "체크무늬 간판과 둥근 마켓 진열대" },
  { id: "gallery", initialBanner: "blue", name: "나이트 갤러리", description: "어두운 전시 공간에 크게 펼쳐진 사진" },
  { id: "postcard", initialBanner: "picnic", name: "선데이 엽서", description: "색지 위에 겹쳐 놓은 사진과 편지" },
  { id: "index", initialBanner: "atelier", name: "디자인 인덱스", description: "선명한 구획과 리스트로 구성한 카탈로그" },
] as const;

export const storeBanners = [
  { id: "citrus", name: "제주 산지 직송" }, { id: "linen", name: "리넨 팝업 장터" },
  { id: "beauty", name: "뷰티 묶음 마켓" }, { id: "pantry", name: "동네 빵 공동구매" },
  { id: "tea", name: "찻잎 협동 장터" }, { id: "bloom", name: "벚꽃 선물 마켓" },
  { id: "blue", name: "블루 야시장" }, { id: "picnic", name: "동네 픽업 마켓" },
  { id: "atelier", name: "도자기 공방 장터" }, { id: "fitness", name: "채소 꾸러미 장터" },
] as const;
export const storeBackdrops = [
  { id: "atelier", name: "성수 아틀리에" }, { id: "beauty", name: "라벤더 뷰티 쇼룸" },
  { id: "bloom", name: "벚꽃 산책길" }, { id: "blue", name: "블루 모닝 마켓" },
  { id: "citrus", name: "제주 햇살 장터" }, { id: "fitness", name: "싱그러운 채소 스튜디오" },
  { id: "linen", name: "리넨 골목 쇼룸" }, { id: "pantry", name: "동네 빵집 쇼윈도" },
  { id: "picnic", name: "따뜻한 주말 장터" }, { id: "tea", name: "햇살 찻잎 상점" },
] as const;
export type BackdropId = typeof storeBackdrops[number]["id"];
export const defaultBackdrop: BackdropId = "atelier";
export const findBackdrop = (value: unknown) => storeBackdrops.find(backdrop => backdrop.id === value);
export const backdropUrl = (id: BackdropId, size: "full" | "thumb" = "full") => `/klivebox/group-decor/side-${id}${size === "thumb" ? "-thumb" : ""}.webp`;

export type DesignId = typeof storeDesigns[number]["id"];
export type BannerId = typeof storeBanners[number]["id"];
export const findDesign = (value: unknown) => storeDesigns.find(d => d.id === value);
export const findBanner = (value: unknown) => storeBanners.find(b => b.id === value);
export const bannerUrl = (id: BannerId, size: "full" | "thumb" = "full") => `/klivebox/group-decor/banner-${id}${size === "thumb" ? "-thumb" : ""}.webp`;
