// 방송실 효과 50종(2026-12-16) — 진행자가 고르면 시청 화면에 스티커와 화면 연출이 3.6초 재생된다.
// 서버(효과 보내기 확인)와 화면(미리보기·재생)이 함께 쓴다.

export const EFFECT_DURATION_MS = 3600;
export const EFFECT_TEXT_MAX = 30;
/** 진행자는 4초에 한 번만 보낼 수 있다 */
export const EFFECT_COOLDOWN_MS = 4000;

// 스티커 파일이 없는 시간 기반 효과. 방송실과 시청 화면, 서버가 같은 선택지를 사용한다.
export const COUNTDOWN_SECONDS = [3, 5, 10, 20, 30] as const;
export type CountdownSeconds = (typeof COUNTDOWN_SECONDS)[number];
export function isCountdownSeconds(value: unknown): value is CountdownSeconds {
  return COUNTDOWN_SECONDS.some(seconds => seconds === value);
}

/** 카운트다운을 멈췄다는 기록. 화면에 재생하는 효과가 아니다. */
export const COUNTDOWN_CANCEL = "countdown-cancel";

type TimedEffect = { effect: string; seconds?: number; at: number };
export function countdownEnd(item: TimedEffect): number {
  return item.effect === "countdown" && isCountdownSeconds(item.seconds) ? item.at + item.seconds * 1000 : 0;
}
export function nextEffectAt(items: TimedEffect[], cooldown = EFFECT_COOLDOWN_MS) {
  return items.reduce((end, item) => Math.max(end, item.at + cooldown, countdownEnd(item)), 0);
}

export type EffectMotion = "pop" | "burst" | "rain" | "rise" | "shake" | "glow" | "dash" | "float";
export type EffectMotif =
  | "star" | "bolt" | "heart" | "drop" | "confetti" | "spark" | "coin" | "bell" | "ticket"
  | "wing" | "box" | "sun" | "bubble" | "moon" | "flower" | "leaf" | "snow" | "flame" | "note";

export type ChatEffectDef = {
  id: string;
  group: (typeof EFFECT_GROUPS)[number];
  label: string;
  /** 스티커 주변에서 움직이는 장식 */
  motif: EffectMotif;
  /** 문구를 비워 보내면 보여 줄 기본 문구 */
  text: string;
  motion: EffectMotion;
  /** 자유 문구 효과는 문구가 꼭 있어야 한다 */
  requiresText?: boolean;
};

export const EFFECT_GROUPS = [
  "반응·축하", "쇼핑 세일", "쇼핑 혜택", "상품·마감", "주문·배송",
  "방송 진행", "시청자 참여", "계절·풍경", "기념일", "분위기",
] as const;

const e = (group: (typeof EFFECT_GROUPS)[number], id: string, label: string, motif: EffectMotif, text: string, motion: EffectMotion, requiresText = false): ChatEffectDef =>
  ({ id, group, label, motif, text, motion, ...(requiresText ? { requiresText } : {}) });

export const CHAT_EFFECTS: ChatEffectDef[] = [
  e("반응·축하", "clap", "박수", "star", "짝짝짝!", "burst"),
  e("반응·축하", "wow", "놀람", "bolt", "와우!", "pop"),
  e("반응·축하", "love", "하트 뿅", "heart", "사랑해요", "rise"),
  e("반응·축하", "laugh", "웃음", "drop", "ㅋㅋㅋㅋ", "shake"),
  e("반응·축하", "congrats", "축하", "confetti", "축하해요!", "burst"),

  e("쇼핑 세일", "sale", "세일", "spark", "SALE", "pop"),
  e("쇼핑 세일", "discount", "할인", "coin", "할인 중!", "rain"),
  e("쇼핑 세일", "timesale", "타임 세일", "bell", "타임 세일 시작!", "shake"),
  e("쇼핑 세일", "lowest", "최저가", "coin", "방송 최저가", "pop"),
  e("쇼핑 세일", "flash", "반짝 특가", "bolt", "반짝 특가!", "glow"),

  e("쇼핑 혜택", "coupon", "쿠폰", "ticket", "쿠폰 받아 가세요", "rain"),
  e("쇼핑 혜택", "freeship", "무료 배송", "wing", "무료 배송", "dash"),
  e("쇼핑 혜택", "gift", "사은품", "star", "사은품 증정", "burst"),
  e("쇼핑 혜택", "oneplus", "1+1", "heart", "1+1 혜택", "pop"),
  e("쇼핑 혜택", "point", "적립", "coin", "적립 혜택", "rain"),

  e("상품·마감", "lastcall", "마감 임박", "bell", "마감 임박!", "shake"),
  e("상품·마감", "soldout", "품절", "drop", "품절됐어요", "pop"),
  e("상품·마감", "fewleft", "재고 얼마 없음", "bolt", "재고가 얼마 안 남았어요", "shake"),
  e("상품·마감", "newitem", "신상", "spark", "신상 공개!", "glow"),
  e("상품·마감", "restock", "재입고", "box", "재입고 완료", "burst"),

  e("주문·배송", "ordernow", "지금 주문", "spark", "지금 주문하세요", "dash"),
  e("주문·배송", "orderthanks", "주문 감사", "heart", "주문 감사합니다", "rise"),
  e("주문·배송", "shiptoday", "오늘 출발", "sun", "오늘 바로 출발", "dash"),
  e("주문·배송", "fastship", "빠른 배송", "bolt", "빠른 배송", "dash"),
  e("주문·배송", "packing", "꼼꼼 포장", "heart", "꼼꼼하게 포장해요", "float"),

  e("방송 진행", "start", "방송 시작", "confetti", "방송 시작합니다!", "burst"),
  e("방송 진행", "next", "다음 상품", "spark", "다음 상품 갑니다", "dash"),
  e("방송 진행", "qna", "질문 받아요", "bubble", "질문 받아요", "rise"),
  e("방송 진행", "wait", "잠시만요", "moon", "잠시만 기다려 주세요", "float"),
  e("방송 진행", "thanks", "감사 인사", "flower", "함께해 주셔서 감사해요", "rise"),

  e("시청자 참여", "likeplz", "좋아요 부탁", "heart", "좋아요 눌러 주세요", "rise"),
  e("시청자 참여", "alarm", "알림 받기", "bell", "알림 받기 눌러 주세요", "shake"),
  e("시청자 참여", "share", "공유 부탁", "wing", "친구에게 공유해 주세요", "dash"),
  e("시청자 참여", "chatplz", "채팅 참여", "bubble", "채팅으로 함께해요", "rise"),
  e("시청자 참여", "event", "이벤트", "confetti", "이벤트 진행 중", "burst"),

  e("계절·풍경", "spring", "봄꽃", "flower", "봄이 왔어요", "rain"),
  e("계절·풍경", "summer", "여름 바다", "drop", "시원한 여름", "float"),
  e("계절·풍경", "autumn", "단풍", "leaf", "가을 느낌", "rain"),
  e("계절·풍경", "winter", "눈", "snow", "포근한 겨울", "rain"),
  e("계절·풍경", "rainy", "비", "drop", "비 오는 날", "rain"),

  e("기념일", "birthday", "생일", "confetti", "생일 축하해요!", "burst"),
  e("기념일", "christmas", "크리스마스", "snow", "메리 크리스마스", "rain"),
  e("기념일", "newyear", "새해", "star", "새해 복 많이 받으세요", "burst"),
  e("기념일", "valentine", "발렌타인", "heart", "달콤한 하루 되세요", "rise"),
  e("기념일", "parents", "감사의 날", "flower", "늘 감사합니다", "rise"),

  e("분위기", "fire", "불꽃", "flame", "분위기 최고!", "rise"),
  e("분위기", "sparkle", "반짝반짝", "spark", "반짝반짝", "glow"),
  e("분위기", "party", "파티", "note", "파티 타임!", "burst"),
  e("분위기", "healing", "힐링", "leaf", "편안한 시간", "float"),
  e("분위기", "custom", "자유 문구", "spark", "", "pop", true),
];

export const CHAT_EFFECT_MAP = new Map(CHAT_EFFECTS.map(d => [d.id, d]));

export function effectStickerSrc(id: string): string {
  return `/hq/chat-effects/${id}.webp`;
}

/** 보낼 효과 확인 — 문제가 있으면 안내 문구 */
export function effectInputProblem(effectId: unknown, text: unknown, seconds?: unknown): string | null {
  const def = typeof effectId === "string" ? CHAT_EFFECT_MAP.get(effectId) : undefined;
  if (effectId === "countdown") {
    if (!isCountdownSeconds(seconds)) return "카운트다운 시간을 선택해 주세요.";
  } else if (!def) return "효과를 골라 주세요.";
  const t = typeof text === "string" ? text.trim() : "";
  if (t.length > EFFECT_TEXT_MAX) return `문구는 ${EFFECT_TEXT_MAX}자까지 넣을 수 있어요.`;
  if (def?.requiresText && !t) return "자유 문구 효과는 문구를 넣어 주세요.";
  return null;
}
