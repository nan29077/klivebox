// 기존에 여러 스위치를 함께 켜 둔 경우를 위해 앞의 8개는 기존 표시 우선순서를 유지한다.
export const seasons = [
  { id: "themSnow", name: "포근한 눈", detail: "눈송이가 천천히 내려요", tint: "#dcedfc", ink: "#376499", pin: "snowcap", tip: "flake", art: ["flake", "puff", "ice"], motion: "fall" },
  { id: "themCherry", name: "봄날의 벚꽃", detail: "꽃잎이 바람에 흩날려요", tint: "#ffe0e7", ink: "#a33e65", pin: "sakura", tip: "petal", art: ["sakura", "petal", "petal"], motion: "fall" },
  { id: "themHalloween", name: "할로윈", detail: "꼬마 유령과 호박의 산책", tint: "#e6dbfc", ink: "#68419d", pin: "witch", tip: "pumpkin", art: ["ghost", "pumpkin", "bat"], motion: "rise" },
  { id: "themChristmas", name: "크리스마스", detail: "눈 속에서 금빛 별이 반짝여요", tint: "#c9eddd", ink: "#196451", pin: "santa", tip: "holly", art: ["tree", "flake", "twinkle"], motion: "fall" },
  { id: "themValentine", name: "발렌타인데이", detail: "말랑한 하트가 떠올라요", tint: "#ffd7e1", ink: "#ac2c56", pin: "bow", tip: "heart", art: ["heart", "blush", "shine"], motion: "rise" },
  { id: "themRainy", name: "빗속 산책", detail: "작은 우산 위로 빗방울이 톡톡", tint: "#d6eaff", ink: "#2e6288", pin: "umbrella", tip: "drop", art: ["cloud", "drop", "drop"], motion: "rain" },
  { id: "themSummer", name: "여름 바다", detail: "반짝이는 비눗방울이 둥실둥실", tint: "#cbf3f8", ink: "#15657e", pin: "float", tip: "drop", art: ["bubble", "bubble", "ice"], motion: "rise" },
  { id: "themAutumn", name: "가을 산책", detail: "단풍과 은행잎이 빙글빙글", tint: "#ffe2be", ink: "#954425", pin: "maple", tip: "acorn", art: ["maple", "ginkgo", "acorn"], motion: "fall" },
  { id: "themGift", name: "산타의 선물", detail: "리본을 묶은 선물과 지팡이 사탕", tint: "#ffdfd9", ink: "#aa3538", pin: "redbow", tip: "gift", art: ["gift", "cane", "twinkle"], motion: "fall" },
  { id: "themWhiteDay", name: "화이트데이", detail: "달콤한 사탕과 파스텔 하트", tint: "#eee1ff", ink: "#7b4799", pin: "candy", tip: "blush", art: ["candy", "blush", "shine"], motion: "rise" },
  { id: "themGarden", name: "꿀벌의 정원", detail: "꽃 사이를 나는 아기 꿀벌", tint: "#fff0b5", ink: "#87501d", pin: "bee", tip: "daisy", art: ["bee", "daisy", "petal"], motion: "float" },
  { id: "themSprout", name: "초여름 햇살", detail: "어린 잎에 햇살이 내려앉아요", tint: "#d7f1c2", ink: "#406d2b", pin: "sprout", tip: "twinkle", art: ["leaf", "twinkle", "daisy"], motion: "fall" },
  { id: "themHarvest", name: "보름달 추석", detail: "달빛 아래 꽃잎과 작은 별", tint: "#eee2cc", ink: "#835038", pin: "pouch", tip: "moon", art: ["moon", "petal", "twinkle"], motion: "glow" },
  { id: "themNewYear", name: "새해 복 많이", detail: "매화와 금빛 새해 소망", tint: "#ffdbd6", ink: "#a4323d", pin: "knot", tip: "pouch", art: ["plum", "twinkle", "petal"], motion: "fall" },
  { id: "themParty", name: "축하 파티", detail: "알록달록한 색종이와 별", tint: "#dcdffc", ink: "#5744a0", pin: "party", tip: "bow", art: ["star", "confetti", "ribbon"], motion: "fall" },
  { id: "themStars", name: "별빛 가득", detail: "밤하늘처럼 빛나는 작은 별", tint: "#d6ddf8", ink: "#424685", pin: "star", tip: "twinkle", art: ["star", "twinkle", "ice"], motion: "glow" },
] as const;

export type Season = (typeof seasons)[number];
export type Charm = Season["art"][number] | Season["pin"] | Season["tip"];
export const strengths = { soft: "약하게", normal: "보통", strong: "강하게" };
export type SeasonSettings = {
  theme: Season["id"] | null;
  strength: keyof typeof strengths;
  logo: boolean;
};
export const defaultSeason: SeasonSettings = { theme: null, strength: "soft", logo: true };

export function isSeason(value: unknown): value is SeasonSettings {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const { theme, strength, logo } = value as SeasonSettings;
  return (theme === null || seasons.some(s => s.id === theme)) &&
    typeof strength === "string" && Object.hasOwn(strengths, strength) && typeof logo === "boolean";
}

export function readSeason(map: Record<string, string>): SeasonSettings {
  const strength = map["season.strength"];
  return {
    theme: seasons.find(s => map[s.id] === "true" || map[s.id] === "1")?.id ?? null,
    strength: strength === "normal" || strength === "strong" ? strength : "soft",
    logo: map["season.logo"] !== "false",
  };
}

// 모든 스위치를 한 트랜잭션에서 교체해 예전 설정에 켜진 테마가 남지 않도록 한다.
export function seasonEntries(value: SeasonSettings): Record<string, string> {
  return {
    ...Object.fromEntries(seasons.map(s => [s.id, String(s.id === value.theme)])),
    "season.logo": String(value.logo),
    "season.strength": value.strength,
  };
}

// 방송 관리 통계(/admin/live-costs) 등은 방송 송출 화면이 아니다.
export function showSeason(path: string) {
  return !/^\/(live|overlay|pay|payment-test|checkout|cart|impersonate|mall|(?:seller|middle)\/live|(?:shop|group)\/[^/]+\/(?:cart|order|checkout))(?:\/|$)/.test(path);
}
