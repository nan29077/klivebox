const MARGIN_DIRECTORY = "/live-margin-designs";
const MARGIN_SETTING_KEY = "kliveboxMarginDesign";

export const LIVE_MARGIN_PATTERN = {
  backgroundColor: "#F8FAFF",
  backgroundImage: "url(\"data:image/svg+xml,%3Csvg width='24' height='24' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='3' cy='3' r='1.3' fill='%23D98A9C' fill-opacity='0.28'/%3E%3C/svg%3E\")",
};

export const LIVE_MARGIN_DESIGNS = [
  { id: "satin-light", label: "리본과 솜인형", style: "실사", asset: "plush-bunny-ribbon", matte: "#eee4da" },
  { id: "glass-reflection", label: "유리의 빛", style: "실사", matte: "#eee5e7" },
  { id: "pink-tulips", label: "고양이와 분홍 튤립", style: "실사", asset: "kitten-tulip", matte: "#f2e9e5" },
  { id: "dusk-clouds", label: "고래와 유리방울", style: "실사", asset: "whale-bubble", matte: "#e9ebf1" },
  { id: "sheer-studio", label: "물개와 딸기 접시", style: "실사", asset: "seal-berry", matte: "#f8e6e7" },
  { id: "boutique-street", label: "구름 위 쇼핑 산책", style: "일러스트", asset: "bunny-cloud-shopping", matte: "#edf1ff" },
  { id: "paper-petals", label: "종이 꽃잎", style: "일러스트", matte: "#f9eced" },
  { id: "hydrangea", label: "펭귄의 풍선 우편", style: "일러스트", asset: "penguin-mail", matte: "#fff1e5" },
  { id: "glass-waves", label: "분홍 고양이의 구름 상점", style: "일러스트", asset: "kitten-cloud-clay", matte: "#f9e4ee" },
  { id: "dawn-ribbons", label: "강아지의 파스텔 연날리기", style: "일러스트", asset: "puppy-pastel-kites", matte: "#e9f1ff" },
].map(({ asset, ...design }) => {
  const name = asset ?? design.id;
  return {
    ...design,
    src: `${MARGIN_DIRECTORY}/${name}.webp`,
    thumbnail: `${MARGIN_DIRECTORY}/${name}-thumb.webp`,
  };
});

export function getLiveMarginDesign(id: unknown) {
  return LIVE_MARGIN_DESIGNS.find((design) => design.id === id);
}

export function getLiveMarginDesignBySrc(src: string | null) {
  return LIVE_MARGIN_DESIGNS.find((design) => design.src === src);
}

export interface LiveSiteSettings {
  siteTitle: string;
  liveIntro: string;
  previewImage: string;
  previewImageLink: string;
  previewBgColor: string;
  themeColor: string;
  buttonColor: string;
  marginDesign: string;
}

export const LIVE_SITE_DEFAULTS: LiveSiteSettings = {
  siteTitle: "",
  liveIntro: "",
  previewImage: "",
  previewImageLink: "",
  previewBgColor: "#1a0a00",
  themeColor: "#1F66D6",
  buttonColor: "#1F66D6",
  marginDesign: "",
};

// 배지와 버튼의 배경 명도에 따라 더 높은 대비의 글자색을 사용한다.
export function readableTextOn(bg: string) {
  if (!/^#[0-9a-f]{6}$/i.test(bg)) return "#fff";
  const [r, g, b] = [1, 3, 5].map(i => {
    const v = parseInt(bg.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}

function readStoredSettings(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function parseLiveSiteSettings(raw: string | null): LiveSiteSettings {
  const stored = readStoredSettings(raw);
  return {
    ...LIVE_SITE_DEFAULTS,
    ...stored,
    marginDesign: getLiveMarginDesign(stored[MARGIN_SETTING_KEY])?.id ?? "",
  };
}

export function serializeLiveSiteSettings(raw: string | null, settings: LiveSiteSettings): string {
  const { marginDesign, ...site } = settings;
  return JSON.stringify({
    ...readStoredSettings(raw),
    ...site,
    [MARGIN_SETTING_KEY]: marginDesign,
  });
}
