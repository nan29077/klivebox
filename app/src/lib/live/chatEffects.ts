// 방송실 효과 50종(2026-12-16) — 진행자가 고르면 시청 화면에 스티커와 화면 연출이 3.6초 재생된다.
// 서버(효과 보내기 확인)와 화면(미리보기·재생)이 함께 쓴다.

export const EFFECT_DURATION_MS = 3600;
export const EFFECT_TEXT_MAX = 30;
/** 진행자는 4초에 한 번만 보낼 수 있다 */
export const EFFECT_COOLDOWN_MS = 4000;

export type EffectMotion = "pop" | "burst" | "rain" | "rise" | "shake" | "glow";

export type ChatEffectDef = {
  id: string;
  group: string;
  label: string;
  /** 스티커를 못 불러올 때와 배경 조각에 쓰는 그림 문자 */
  emoji: string;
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

const e = (group: (typeof EFFECT_GROUPS)[number], id: string, label: string, emoji: string, text: string, motion: EffectMotion, requiresText = false): ChatEffectDef =>
  ({ id, group, label, emoji, text, motion, ...(requiresText ? { requiresText } : {}) });

export const CHAT_EFFECTS: ChatEffectDef[] = [
  e("반응·축하", "clap", "박수", "👏", "짝짝짝!", "burst"),
  e("반응·축하", "wow", "놀람", "😮", "와우!", "pop"),
  e("반응·축하", "love", "하트 뿅", "💖", "사랑해요", "rise"),
  e("반응·축하", "laugh", "웃음", "🤣", "ㅋㅋㅋㅋ", "shake"),
  e("반응·축하", "congrats", "축하", "🎉", "축하해요!", "burst"),

  e("쇼핑 세일", "sale", "세일", "🏷️", "SALE", "pop"),
  e("쇼핑 세일", "discount", "할인", "💸", "할인 중!", "rain"),
  e("쇼핑 세일", "timesale", "타임 세일", "⏰", "타임 세일 시작!", "shake"),
  e("쇼핑 세일", "lowest", "최저가", "📉", "방송 최저가", "pop"),
  e("쇼핑 세일", "flash", "반짝 특가", "⚡", "반짝 특가!", "glow"),

  e("쇼핑 혜택", "coupon", "쿠폰", "🎟️", "쿠폰 받아 가세요", "rain"),
  e("쇼핑 혜택", "freeship", "무료 배송", "🚚", "무료 배송", "pop"),
  e("쇼핑 혜택", "gift", "사은품", "🎁", "사은품 증정", "burst"),
  e("쇼핑 혜택", "oneplus", "1+1", "➕", "1+1 혜택", "pop"),
  e("쇼핑 혜택", "point", "적립", "💰", "적립 혜택", "rain"),

  e("상품·마감", "lastcall", "마감 임박", "⏳", "마감 임박!", "shake"),
  e("상품·마감", "soldout", "품절", "🚫", "품절됐어요", "pop"),
  e("상품·마감", "fewleft", "재고 얼마 없음", "📦", "재고가 얼마 안 남았어요", "shake"),
  e("상품·마감", "newitem", "신상", "✨", "신상 공개!", "glow"),
  e("상품·마감", "restock", "재입고", "🔄", "재입고 완료", "pop"),

  e("주문·배송", "ordernow", "지금 주문", "🛒", "지금 주문하세요", "pop"),
  e("주문·배송", "orderthanks", "주문 감사", "🙇", "주문 감사합니다", "rise"),
  e("주문·배송", "shiptoday", "오늘 출발", "📮", "오늘 바로 출발", "pop"),
  e("주문·배송", "fastship", "빠른 배송", "🏎️", "빠른 배송", "shake"),
  e("주문·배송", "packing", "꼼꼼 포장", "🎀", "꼼꼼하게 포장해요", "rise"),

  e("방송 진행", "start", "방송 시작", "🎬", "방송 시작합니다!", "burst"),
  e("방송 진행", "next", "다음 상품", "👉", "다음 상품 갑니다", "pop"),
  e("방송 진행", "qna", "질문 받아요", "🙋", "질문 받아요", "rise"),
  e("방송 진행", "wait", "잠시만요", "🙏", "잠시만 기다려 주세요", "glow"),
  e("방송 진행", "thanks", "감사 인사", "💐", "함께해 주셔서 감사해요", "rise"),

  e("시청자 참여", "likeplz", "좋아요 부탁", "❤️", "좋아요 눌러 주세요", "rise"),
  e("시청자 참여", "alarm", "알림 받기", "🔔", "알림 받기 눌러 주세요", "shake"),
  e("시청자 참여", "share", "공유 부탁", "📣", "친구에게 공유해 주세요", "pop"),
  e("시청자 참여", "chatplz", "채팅 참여", "💬", "채팅으로 함께해요", "rise"),
  e("시청자 참여", "event", "이벤트", "🎯", "이벤트 진행 중", "burst"),

  e("계절·풍경", "spring", "봄꽃", "🌸", "봄이 왔어요", "rain"),
  e("계절·풍경", "summer", "여름 바다", "🌊", "시원한 여름", "rise"),
  e("계절·풍경", "autumn", "단풍", "🍁", "가을 느낌", "rain"),
  e("계절·풍경", "winter", "눈", "❄️", "포근한 겨울", "rain"),
  e("계절·풍경", "rainy", "비", "☔", "비 오는 날", "rain"),

  e("기념일", "birthday", "생일", "🎂", "생일 축하해요!", "burst"),
  e("기념일", "christmas", "크리스마스", "🎄", "메리 크리스마스", "rain"),
  e("기념일", "newyear", "새해", "🎆", "새해 복 많이 받으세요", "burst"),
  e("기념일", "valentine", "발렌타인", "💝", "달콤한 하루 되세요", "rise"),
  e("기념일", "parents", "감사의 날", "💐", "늘 감사합니다", "rise"),

  e("분위기", "fire", "불꽃", "🔥", "분위기 최고!", "rise"),
  e("분위기", "sparkle", "반짝반짝", "🌟", "반짝반짝", "glow"),
  e("분위기", "party", "파티", "🥳", "파티 타임!", "burst"),
  e("분위기", "healing", "힐링", "🍀", "편안한 시간", "glow"),
  e("분위기", "custom", "자유 문구", "💬", "", "pop", true),
];

export const CHAT_EFFECT_MAP = new Map(CHAT_EFFECTS.map(d => [d.id, d]));

export function effectStickerSrc(id: string): string {
  return `/hq/chat-effects/${id}.webp`;
}

/** 보낼 효과 확인 — 문제가 있으면 안내 문구 */
export function effectInputProblem(effectId: unknown, text: unknown): string | null {
  const def = typeof effectId === "string" ? CHAT_EFFECT_MAP.get(effectId) : undefined;
  if (!def) return "효과를 골라 주세요.";
  const t = typeof text === "string" ? text.trim() : "";
  if (t.length > EFFECT_TEXT_MAX) return `문구는 ${EFFECT_TEXT_MAX}자까지 넣을 수 있어요.`;
  if (def.requiresText && !t) return "자유 문구 효과는 문구를 넣어 주세요.";
  return null;
}
