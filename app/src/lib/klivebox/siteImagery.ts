export const imageOptions = [
  { id: "showrooms", name: "골목 쇼룸" }, { id: "live-room", name: "온에어 스튜디오" },
  { id: "market-day", name: "함께 담는 장터" }, { id: "live-lane", name: "라이브 셀러 거리" },
  { id: "group-lane", name: "공동구매 편집숍" }, { id: "packing", name: "포장과 배송" },
  { id: "brand-house", name: "K 브랜드몰 쇼룸" }, { id: "roof-party", name: "루프탑 마켓" },
  { id: "ticket", name: "쿠폰 교환소" }, { id: "weekend", name: "주말 쇼핑 거리" },
] as const;
export type SiteImage = typeof imageOptions[number]["id"];
export const siteImage = (image: SiteImage, thumb = false) => `/klivebox/site-imagery/${image}${thumb ? "-thumb" : ""}.webp`;
export function isSiteImage(image: unknown): image is SiteImage {
  return imageOptions.some(option => option.id === image);
}

export const landingKey = "klivebox.landingImages";
export const mallAppearanceKey = "klivebox.mallAppearance";
export const landingSections = [
  { id: "intro", label: "플랫폼 소개", image: "showrooms" },
  { id: "live", label: "라이브 커머스", image: "live-room" },
  { id: "group", label: "공동구매", image: "market-day" },
  { id: "find-live", label: "라이브 셀러 찾기", image: "live-lane" },
  { id: "find-group", label: "공동구매 셀러 찾기", image: "group-lane" },
  { id: "operations", label: "판매 운영", image: "packing" },
  { id: "partners", label: "파트너", image: "brand-house" },
  { id: "start", label: "시작하기", image: "roof-party" },
] as const satisfies ReadonlyArray<{ id: string; label: string; image: SiteImage }>;
export type LandingImages = Record<typeof landingSections[number]["id"], SiteImage>;

export const mallTones = [
  { id: "garden", name: "세이지 가든", paper: "#f5f2e9", accent: "#244d3b" },
  { id: "peach", name: "피치 쇼룸", paper: "#fff2e9", accent: "#814031" },
  { id: "lavender", name: "라벤더 스튜디오", paper: "#f1eefb", accent: "#503d78" },
] as const;
export type MallAppearance = { image: SiteImage; title: string; description: string; tone: typeof mallTones[number]["id"]; layout: "full" | "split" };
export const defaultMallAppearance: MallAppearance = {
  image: "brand-house", title: "취향이 모이는 작은 쇼룸",
  description: "K 브랜드몰에서 본사가 고른 상품을 둘러보고, 셀러의 초대 코드로 회원가를 만나 보세요.",
  tone: "garden", layout: "full",
};

export function readLandingImages(value?: string): LandingImages {
  const parsed = readObject(value);
  return Object.fromEntries(landingSections.map(section => {
    const image = parsed?.[section.id];
    return [section.id, isSiteImage(image) ? image : section.image];
  })) as LandingImages;
}
export function validateMallAppearance(value: unknown): MallAppearance | null {
  if (!value || typeof value !== "object") return null;
  const { title, description, tone, layout, image } = value as Partial<MallAppearance>;
  if (!isSiteImage(image) || typeof title !== "string" || !title.trim() || title.length > 48 ||
      typeof description !== "string" || !description.trim() || description.length > 160 ||
      (layout !== "full" && layout !== "split")) return null;
  const style = mallTones.find(option => option.id === tone);
  if (!style) return null;
  return { image, title: title.trim(), description: description.trim(), tone: style.id, layout };
}
export function readMallAppearance(value?: string): MallAppearance {
  return validateMallAppearance(readObject(value)) ?? defaultMallAppearance;
}
function readObject(value?: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value || "null");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}
