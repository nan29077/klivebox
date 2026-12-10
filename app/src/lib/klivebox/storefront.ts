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
  { id: "tea", name: "찻잎 협동 장터" }, { id: "bloom", name: "해산물 직송 장터" },
  { id: "blue", name: "블루 야시장" }, { id: "picnic", name: "동네 픽업 마켓" },
  { id: "atelier", name: "도자기 공방 장터" }, { id: "fitness", name: "채소 꾸러미 장터" },
] as const;
export type DesignId = typeof storeDesigns[number]["id"];
export type BannerId = typeof storeBanners[number]["id"];
export const findDesign = (value: unknown) => storeDesigns.find(d => d.id === value);
export const findBanner = (value: unknown) => storeBanners.find(b => b.id === value);
export const bannerUrl = (id: BannerId) => `/klivebox/banners/${id}.webp`;
