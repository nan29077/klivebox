import { sceneArt } from "./art";
import {
  CHAT_EFFECTS,
  effectStickerSrc as chatArt,
} from "@/lib/live/chatEffects";
import { roomEffects } from "@/lib/live/roomEffects";
import { effectName, layerSchema, stickers, type Layer } from "./model";

export const groups = [
  "텍스트",
  "띠배너",
  "가격표",
  "공지",
  "프레임",
  "스티커",
  "방송 효과",
  "연출",
  "도구",
] as const;
type Group = (typeof groups)[number];
type Design = { name: string; group: Group; layers: Layer[] };
const words = (s: string) => s.split("|");
const ink = [
  "#1558ea",
  "#152654",
  "#0069b8",
  "#d92f58",
  "#1238bd",
  "#22577c",
  "#1058c6",
  "#563baf",
  "#0c1c40",
  "#a52e63",
];
const gold = [
  "#ffdc68",
  "#77e2ff",
  "#ffd4e1",
  "#fff1a3",
  "#8bf6f4",
  "#95f1e2",
  "#a5deff",
  "#ffc1e0",
  "#ffd396",
  "#ffebb8",
];
const text = words(
  "라이브 시작|오늘의 추천|한정 수량|실시간 상담|지금 만나세요|새로운 계절|신상 공개|함께 골라요|오늘 단 하루|마지막 기회|정품 보장|기본에 충실한|첫 공개|무엇이든 물어보세요|딱 맞는 사이즈|컬러 비교|착용 후기|세트 구성|배송 안내|오후의 커피|셀러의 선택|뷰티 클래스|신선한 식탁|주말 마켓|데일리 룩|함께해 주셔서 감사해요|오늘의 주인공|핵심 포인트|다음 순서|잠시 후에 만나요",
);
const banners = words(
  "공지|주문 방법|무료배송|오늘의 특가|타임세일|할인 안내|재고 임박|마지막 주문|감사 인사|상품 가격|행사 안내|배송 일정|사이즈 팁|원산지|알림 받기|교환 안내|혜택|안내|결제 안내|문의|후기|선물|신상품|다음 방송|브랜드 이야기",
);
const notices = words(
  "방송을 시작합니다|장바구니를 확인하세요|주문서 작성 안내|결제 완료를 확인하세요|옵션을 선택해 주세요|쿠폰을 확인하세요|배송지를 확인하세요|교환 절차 안내|상세 사이즈 안내|원산지를 확인하세요|추천 조합을 만나 보세요|관리 방법을 알려 드려요|포장을 보여 드릴게요|배송 일정 안내|댓글로 질문해 주세요|방송 알림을 켜 주세요|잠시만 기다려 주세요|곧 돌아옵니다|마감 전 확인해 주세요|다음 방송에서 만나요",
);
const scenes = words(
  "방송 시작|일반 상품 판매|신상품 공개|특가 시작|무료배송|쿠폰 발행|주문 폭주|완판 축하|마지막 수량|잠시 자리 비움|방송 마감|방송 종료|패션 룩북|뷰티 시연|오늘의 식탁|실시간 질문|첫 구매 환영|함께 언박싱|배송 안내|다음 방송 예고",
);
const priceLabels = words(
  "방송가|특별가|오늘의 가격|세트 특가|단독 구성|지금 구매|선물 세트|묶음 가격|추천 특가|실시간 가격|회원 혜택|라이브 혜택|주말 가격|시즌 혜택|앵콜 가격|한정 특가|오픈 특가|첫 공개 가격|기획전|감사 특가",
);
const frames = words(
  "폴라로이드|원형 초상|여권 사진|더블 라인|네온 액자|우표|메모 카드|패션 화보|파노라마|둥근 창|가로 필름|모서리 강조|썸네일|세로 룩북|테이프|정사각 앨범|와이드 뷰|슬림 카드|미니 배지|전면 테두리",
);
const presets: Design[] = [];
function add(group: Group, name: string, ...ls: Partial<Layer>[]) {
  const i = presets.filter((d) => d.group === group).length;
  const layers = ls.map((v, j) =>
    layerSchema.parse({
      bg: ink[i % 10],
      color2: gold[i % 10],
      bg2: i % 2 ? "#1558ea" : "#1238bd",
      ...v,
      id: "p" + i + "_" + j,
    }),
  );
  presets.push({ group, name, layers });
}
text.forEach((s, i) =>
  add("텍스트", s, {
    kind: "text",
    text: s,
    style: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11][i % 11],
    font: i % 5,
    shadow: i % 3 ? 4 : 14,
    outline: (i % 4) * 2,
    italic: i % 4 === 1,
    gradient: i % 4 === 2,
    size: i % 3 === 0 ? 57 : 43,
    spacing: (i % 3) * 2,
    motion: [0, 10, 12, 13, 14, 15, 17, 8, 9, 11][i % 10],
    y: i < 15 ? 19 : 59,
  }),
);
banners.forEach((s, i) =>
  add("띠배너", s, {
    kind: "banner",
    label: s,
    text: notices[(i + 1) % 20] + "   •   " + notices[(i + 5) % 20],
    w: i % 2 ? 93 : 100,
    h: 6 + (i % 4),
    y: [11, 22, 50, 62, 68][i % 5],
    size: 29,
    style: [1, 2, 3, 8, 11][Math.floor(i / 5)],
    motion: i % 2 ? 1 : 2,
    speed: 0.45 + (i % 3) * 0.15,
  }),
);
priceLabels.forEach((s, i) =>
  add("가격표", s, {
    kind: "price",
    text: s,
    w: i % 2 ? 62 : 85,
    h: 10 + (i % 3),
    y: 58,
    style: [3, 4, 6, 11, 2][i % 5],
    size: 42,
    gradient: i % 2 === 0,
    outline: i % 3,
    enter: ["페이드", "확대", "왼쪽", "없음"][
      Math.floor(i / 5)
    ] as Layer["enter"],
    motion: i % 4 === 0 ? 8 : 0,
  }),
);
notices.forEach((s, i) =>
  add("공지", s, {
    kind: "text",
    text: s,
    style: [5, 6, 7, 9, 10][i % 5],
    align: i % 3 === 0 ? "left" : "center",
    y: [18, 34, 53, 62][Math.floor(i / 5)],
    w: 85,
    h: 12,
    size: 32,
    shadow: 6,
    underline: i % 3 === 2,
    motion: [10, 11, 14, 15][i % 4],
  }),
);
frames.forEach((s, i) =>
  add("프레임", s, {
    kind: "image",
    w: [54, 48, 57, 74, 96][i % 5],
    h: [
      36, 27, 43, 27, 44, 32, 40, 54, 24, 38, 21, 42, 26, 58, 35, 30, 28, 46,
      20, 94,
    ][i],
    y: 46,
    border: [15, 7, 3, 12, 6][i % 5],
    radius: [0, 250, 8, 50][i % 4],
    line: gold[i % 10],
    shadow: (i % 3) * 6,
    angle: [-5, 0, 0, 3][i % 4],
    style: 0,
  }),
);
for (const a of [
  ...stickers,
  ...CHAT_EFFECTS.slice(0, 20).map((e) => ({
    name: e.label,
    src: chatArt(e.id),
  })),
])
  add("스티커", a.name, {
    kind: "image",
    src: a.src,
    style: 0,
    w: 27,
    h: 15.19,
    ratio: true,
    x: 18,
    y: 50,
    contain: true,
    motion: 9,
  });
for (const [i, e] of CHAT_EFFECTS.entries())
  add("방송 효과", effectName(e.label, "스티커"), {
    kind: "effect",
    text: e.text,
    art: e.id,
    src: chatArt(e.id),
    style: 0,
    w: 50,
    h: 28.13,
    shadow: 9,
    outline: 3,
    y: 61,
    motion: [12, 9, 15, 8, 14][i % 5],
    duration: 5,
    exit: "페이드",
  });

roomEffects.forEach((e, i) =>
  add("방송 효과", effectName(e.name, "입자"), {
    kind: "effect",
    art: e.id,
    text: "",
    w: 100,
    h: 100,
    y: 50,
    style: 0,
    size: e.size * 1.55,
    count: e.counts[1],
    speed: Math.min(3, 8 / e.seconds),
    distance: (i % 4) * 9 + 8,
  }),
);
const captions = words(
  "반가워요! 라이브를 시작합니다|지금 소개하는 상품을 만나보세요|새로 나온 상품을 공개합니다|방송 특가를 확인해 보세요|배송 혜택을 확인해 주세요|쿠폰을 받아 주문에 적용해 보세요|주문해 주셔서 감사합니다|완판! 함께해 주셔서 감사해요|남은 수량을 확인해 주세요|잠시 후 돌아올게요|마지막 주문을 확인해 주세요|다음 방송에서 만나요|오늘의 스타일을 소개합니다|제형과 사용법을 보여드릴게요|오늘의 메뉴를 소개합니다|궁금한 점을 채팅에 남겨주세요|첫 주문을 환영합니다|구성품을 함께 살펴볼까요?|출고 일정을 안내해 드립니다|다음 라이브도 함께해요",
);
scenes.forEach((name, i) => {
  const initial = presets.filter((d) => d.group === "텍스트")[i].layers[0];
  const support = presets.filter((d) => d.group === "띠배너")[i].layers[0];
  const ls: Partial<Layer>[] = [
    {
      ...initial,
      text: name,
      x: 58,
      y: 8,
      w: 67,
      h: 7,
      style: [3, 2, 11, 4][i % 4],
      size: 42,
      font: 0,
      italic: false,
      motion: 12,
      outline: 0,
      shadow: 0,
      spacing: 0,
      gradient: false,
    },
    {
      kind: "image",
      src: sceneArt[i],
      x: 15,
      y: 8,
      w: 15,
      h: 8.44,
      ratio: true,
      contain: true,
      style: 0,
      motion: 9,
      distance: 4,
    },
    {
      ...support,
      text: captions[i],
      motion: 0,
      bg: "#152654",
      bg2: "#1558ea",
      label: i === 9 ? "잠시 후" : "K-LIVE",
      y: 71,
      w: 92,
      h: 6,
      style: 2,
      font: 0,
    },
  ];
  if ([1, 2, 3, 4, 5, 8, 12, 13, 14].includes(i))
    ls.push({
      kind: "product",
      text: "소개 상품",
      y: 62,
      h: 6,
      w: 76,
      style: 3,
      bg: "#1558ea",
      size: 32,
    });
  if ([0, 2, 6, 7, 11, 16].includes(i))
    ls.unshift({
      ...presets.filter(
        (d) => d.group === "방송 효과" && d.layers[0].src === "",
      )[i].layers[0],
      duration: 8,
    });
  if ([9, 10, 19].includes(i))
    ls.push({ kind: "timer", y: 58, text: "300", w: 34 });
  add("연출", name, ...ls);
});
for (const [kind, name] of Object.entries({
  clock: "현재 시각",
  timer: "카운트다운",
  product: "소개 상품",
  price: "방송 특가",
  shape: "도형",
  image: "이미지",
  list: "구매 목록",
}))
  add("도구", name, {
    kind: kind as Layer["kind"],
    text: kind === "timer" ? "300" : kind === "shape" ? "" : name,
    h: kind === "list" ? 25 : 10,
  });
export const templates = presets;
