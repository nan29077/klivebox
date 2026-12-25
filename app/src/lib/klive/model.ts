import { z } from "zod";
import { CHAT_EFFECTS } from "@/lib/live/chatEffects";
import { roomEffects } from "@/lib/live/roomEffects";
import { PURCHASE_STICKERS } from "@/lib/purchaseOverlayDesign";

export const beautyNames = [
  "원본",
  "내추럴",
  "밀크",
  "복숭아",
  "맑은 아침",
  "로지",
  "청순",
  "세련",
  "아이돌",
  "기본 보정",
  "스튜디오",
];
export const beautyKeys = [
  "smooth",
  "light",
  "tone",
  "blush",
  "glow",
  "jaw",
  "eye",
  "lip",
  "shadow",
  "width",
  "blemish",
  "iris",
  "contour",
  "nose",
  "vitality",
  "lipGloss",
  "cheekLift",
] as const;
export const beautyLabels = [
  "피부 결",
  "밝기",
  "색온도",
  "볼터치",
  "윤기",
  "턱선",
  "눈 크기",
  "입술",
  "다크서클",
  "얼굴 폭",
  "잡티 완화",
  "눈 밝기",
  "윤곽 음영",
  "콧대",
  "피부 생기",
  "입술 광택",
  "볼 위치",
];
const combinations = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [28, 12, 6, 7, 8, 0, 0, 8, 10, 0],
  [48, 35, -4, 8, 18, 4, 7, 10, 22, 2],
  [34, 21, 22, 36, 17, 0, 7, 32, 17, 0],
  [23, 27, -7, 4, 10, 0, 6, 10, 27, 0],
  [27, 13, 5, 43, 10, 7, 6, 45, 12, 4],
  [40, 24, 1, 16, 17, 10, 17, 18, 24, 5],
  [24, 7, -7, 4, 24, 18, 5, 38, 10, 10],
  [50, 28, 8, 31, 30, 23, 25, 41, 32, 16],
  [20, 8, 0, 0, 0, 0, 0, 0, 9, 0],
  [38, 33, 0, 7, 29, 6, 9, 17, 27, 0],
];
// 잡티, 눈, 음영, 콧대, 생기, 광택, 볼 위치
const refinements = [
  [],
  [12, 8, 3, 0, 9, 4, 0],
  [22, 14, 5, 2, 8, 6, 5],
  [13, 9, 3, 0, 19, 17, 12],
  [10, 20, 3, 0, 8, 6, 3],
  [12, 7, 8, 4, 18, 12, 18],
  [16, 17, 4, 2, 11, 7, 8],
  [8, 10, 21, 12, 6, 13, 9],
  [26, 22, 16, 10, 19, 22, 20],
  [8, 4, 0, 0, 0, 0, 0],
  [22, 17, 13, 8, 10, 9, 3],
];
export function beautyPreset(i: number) {
  return Object.fromEntries(
    beautyKeys.map((key, j) => [
      key,
      combinations[i]?.[j] ?? refinements[i]?.[j - 10] ?? 0,
    ]),
  ) as Record<(typeof beautyKeys)[number], number>;
}
export const colors = [
  "원본",
  "선명함",
  "부드러움",
  "화사함",
  "밀크",
  "크림",
  "복숭아",
  "핑크",
  "따뜻한 오후",
  "햇살",
  "골든아워",
  "청량",
  "민트",
  "블루",
  "프리미엄",
  "모던",
  "화이트 스튜디오",
  "빈티지",
  "필름",
  "레트로",
  "흑백",
];
export const faceNames = [
  "없음",
  "토끼",
  "고양이",
  "강아지",
  "곰돌이",
  "판다",
  "여우",
  "햄스터",
  "코알라",
  "아기돼지",
  "호랑이",
  "아기사슴",
  "병아리",
  "펭귄",
  "개구리",
  "양",
  "물개",
  "리본",
  "꽃핀",
  "왕관",
  "티아라",
  "화관",
  "토끼 머리띠",
  "고양이 귀",
  "곰돌이 귀",
  "진주",
  "천사 링",
  "새싹",
  "하트 안테나",
  "베레모",
  "비니",
  "모자",
  "산타",
  "생일 모자",
  "안경",
  "코",
  "수염",
  "별",
  "하트 볼",
  "구름",
  "무지개",
  "나비",
  "체리",
  "딸기",
  "레몬",
  "해바라기",
  "다이아",
  "눈꽃",
  "달",
  "웃으면 하트",
  "윙크 별",
];
export { faceArt } from "./art";
export const motions = [
  "고정",
  "왼쪽 흐름",
  "오른쪽 흐름",
  "위로",
  "아래로",
  "좌우 왕복",
  "상하 왕복",
  "숨쉬기",
  "확대 반복",
  "통통",
  "타자기",
  "순차 등장",
  "확대 등장",
  "축소 등장",
  "페이드",
  "슬라이드",
  "흔들기",
  "빛",
  "물결",
  "색상 순환",
  "문구 순환",
  "회전",
  "반짝임",
];
export const backdrops = [
  "없음",
  "사각형",
  "둥근형",
  "캡슐",
  "리본",
  "말풍선",
  "메모",
  "유리",
  "줄무늬",
  "체크",
  "도트",
  "그라데이션",
  "이미지",
];
export const fonts = ["기본", "명조", "고정폭", "가늘게", "두껍게"];
export const triggers = [
  "첫 결제",
  "구매 감사",
  "연속 주문",
  "주문 목표",
  "매출 목표",
  "재고 임박",
  "품절",
  "쿠폰 발급",
  "타임세일",
  "마감 임박",
  "소개 상품 변경",
];
const number = (a: number, b: number) => z.number().finite().min(a).max(b);
const percent = number(0, 100);
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const clipSchema = z
  .object({
    src: z.string().min(1).max(600),
    sheet: z.string().min(1).max(600),
    cols: z.number().int().min(1).max(90),
    delays: z.array(z.number().int().min(40).max(60000)).min(2).max(90),
  })
  .refine((c) => c.cols <= c.delays.length);
export type Clip = z.infer<typeof clipSchema>;
const clips = (max: number) =>
  z
    .array(clipSchema)
    .max(max)
    .refine((arr) => new Set(arr.map((a) => a.src)).size === arr.length)
    .default([]);
export const layerSchema = z.object({
  id: key,
  kind: z.enum([
    "text",
    "image",
    "banner",
    "shape",
    "effect",
    "clock",
    "timer",
    "price",
    "product",
    "list",
  ]),
  text: z.string().max(500).default(""),
  src: z.string().max(600).default(""),
  slides: z.array(z.string().max(600)).max(12).default([]),
  clips: clips(13),
  playback: z.enum(["정방향", "역방향", "왕복", "정지"]).default("정방향"),
  playRate: number(0.1, 4).default(1),
  loops: z.number().int().min(0).max(1000).default(0),
  still: z.number().int().min(1).max(90).default(1),
  slideTime: number(0.5, 600).default(3),
  contain: z.boolean().default(false),
  focusX: percent.default(50),
  focusY: percent.default(50),
  group: z.string().max(60).default(""),
  x: number(-100, 200).default(50),
  y: number(-100, 200).default(35),
  w: number(1, 200).default(70),
  h: number(1, 200).default(10),
  angle: number(-360, 360).default(0),
  opacity: percent.default(100),
  hidden: z.boolean().default(false),
  locked: z.boolean().default(false),
  ratio: z.boolean().default(false),
  flip: z.boolean().default(false),
  color: hex.default("#ffffff"),
  color2: hex.default("#ffdb76"),
  bg: hex.default("#132448"),
  bg2: hex.default("#1757df"),
  alpha: percent.default(95),
  font: z.number().int().min(0).max(4).default(0),
  size: number(8, 180).default(40),
  bold: z.boolean().default(true),
  italic: z.boolean().default(false),
  underline: z.boolean().default(false),
  strike: z.boolean().default(false),
  vertical: z.boolean().default(false),
  align: z.enum(["left", "center", "right"]).default("center"),
  valign: z.enum(["top", "middle", "bottom"]).default("middle"),
  spacing: number(-5, 25).default(0),
  leading: number(0.7, 3).default(1.2),
  pad: number(0, 80).default(8),
  highlight: z.string().max(60).default(""),
  outline: number(0, 16).default(0),
  outline2: number(0, 16).default(0),
  line: hex.default("#102142"),
  shadow: number(0, 50).default(0),
  dx: number(-40, 40).default(0),
  dy: number(-40, 40).default(2),
  depth: z.number().int().min(0).max(16).default(0),
  depthColor: hex.default("#273474"),
  shade: hex.optional(),
  shadeAlpha: percent.default(85),
  neon: number(1, 45).default(14),
  gradientAngle: number(-360, 360).default(0),
  accent: hex.optional(),
  wrap: z.boolean().default(false),
  fit: z.boolean().default(true),
  textAlpha: percent.default(100),
  shine: z.boolean().default(false),
  gradient: z.boolean().default(false),
  style: z.number().int().min(0).max(12).default(2),
  radius: number(0, 250).default(22),
  border: number(0, 24).default(0),
  motion: z
    .number()
    .int()
    .min(0)
    .max(motions.length - 1)
    .default(0),
  speed: number(0.2, 4).default(1),
  distance: number(0, 120).default(15),
  repeat: number(0, 1000).default(0),
  gap: number(0, 600).default(0),
  delay: number(0, 86400).default(0),
  duration: number(0, 86400).default(0),
  enter: z.enum(["없음", "페이드", "확대", "왼쪽"]).default("없음"),
  exit: z.enum(["없음", "페이드", "축소", "오른쪽"]).default("없음"),
  count: number(1, 100).default(15),
  crop: number(1, 4).default(1),
  brightness: number(0, 200).default(100),
  contrast: number(0, 200).default(100),
  saturation: number(0, 200).default(100),
  label: z.string().max(40).default(""),
  until: number(0, 1e14).default(0),
  art: z.string().max(32).default(""),
  start: number(0, 1e14).default(0),
});
export const sceneSchema = z.object({
  layers: z
    .array(layerSchema)
    .max(40)
    .refine((ls) => new Set(ls.map((l) => l.id)).size === ls.length),
  beauty: z.object(
    Object.fromEntries(
      beautyKeys.map((k) => [
        k,
        (k === "tone" || k === "cheekLift"
          ? number(-100, 100)
          : percent
        ).default(0),
      ]),
    ) as Record<(typeof beautyKeys)[number], z.ZodDefault<typeof percent>>,
  ),
  blushColor: hex.default("#ff7892"),
  lipColor: hex.default("#eb415d"),
  beautyStrength: percent.default(100),
  protect: z.boolean(),
  face: z.number().int().min(0).max(50),
  filter: z
    .number()
    .int()
    .min(0)
    .max(colors.length - 1),
  intensity: percent,
  purchase: z.enum(["web", "app", "external"]),
  sound: z.boolean(),
  alertY: percent,
  seconds: number(2, 15),
  rules: z
    .array(
      z.object({
        trigger: z.enum(triggers as [string, ...string[]]),
        value: number(0, 1e10),
        text: z.string().min(1).max(100),
        art: z.string().max(32),
      }),
    )
    .max(20),
  endAt: number(0, 1e14),
  saleAt: number(0, 1e14),
});
export type Scene = z.infer<typeof sceneSchema>;
export type Layer = z.infer<typeof layerSchema>;
export const blankScene = (): Scene => ({
  layers: [],
  beauty: beautyPreset(0),
  blushColor: "#ff7892",
  lipColor: "#eb415d",
  beautyStrength: 100,
  protect: true,
  face: 0,
  filter: 0,
  intensity: 80,
  purchase: "web",
  sound: false,
  alertY: 58,
  seconds: 4,
  rules: [],
  endAt: 0,
  saleAt: 0,
});
// 기존에 같은 이름으로 함께 선택되던 두 효과는 최초 로드 시 각각 유지한다.
const sharedNames = ["크리스마스", "마감 임박"];
export function effectName(name: string, kind: "스티커" | "입자") {
  return sharedNames.includes(name) ? name + " " + kind : name;
}
function expandFavorites(keys: string[]) {
  const result = new Set(
    keys.flatMap((key) => {
      const name = sharedNames.find((n) => key === "방송 효과-" + n);
      return name
        ? [
            "방송 효과-" + effectName(name, "스티커"),
            "방송 효과-" + effectName(name, "입자"),
          ]
        : [key];
    }),
  );
  return result.size <= 330 ? [...result] : keys;
}

export const librarySchema = z.object({
  saved: z
    .array(z.object({ name: z.string().min(1).max(48), scene: sceneSchema }))
    .max(30),
  favorites: z.array(z.string().max(100)).max(330).transform(expandFavorites),
  clips: clips(80),
  images: z.array(z.string().max(600)).max(80),
});
export type Library = z.infer<typeof librarySchema>;
export const emptyLibrary = (): Library => ({
  saved: [],
  favorites: [],
  images: [],
  clips: [],
});
export const publicArt = new Set([
  ...CHAT_EFFECTS.map((e) => e.id),
  ...roomEffects.map((e) => e.id),
]);
export const stickers = PURCHASE_STICKERS.map((s) => ({
  name: s.label,
  src: s.src.split("?")[0],
}));
export function allImages(s: Scene) {
  return s.layers
    .flatMap((l) => [
      l.src,
      ...l.slides,
      ...l.clips.flatMap((c) => [c.src, c.sheet]),
    ])
    .filter(Boolean);
}
export const studioId = key;
export type Revision<T> = { revision: number; data: T };
export type StudioShow = {
  id: string;
  title: string;
  status: string;
  platform: string | null;
};
export function liveOutput(s: Scene, active: boolean) {
  return active ? s.purchase : ("web" as const);
}
