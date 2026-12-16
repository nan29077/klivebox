// 라이브 채팅 관리 공용 규칙(2026-12-16) — 서버(chatControl)와 셀러 화면(LiveChatManager)이 함께 쓴다.

/** 고정 공지 최대 글자 수 */
export const PIN_MAX = 100;
/** 금칙어 최대 개수 */
export const BANNED_MAX = 200;
/** 금칙어 한 개 최대 글자 수 */
export const BANNED_WORD_MAX = 30;
/** 자주 쓰는 문구 최대 개수·글자 수 */
export const QUICK_MAX = 12;
export const QUICK_TEXT_MAX = 100;
/** 차단 최대 인원(셀러 한 명당) */
export const BLOCK_MAX = 500;
/** 느린 채팅 선택지(초) */
export const SLOW_OPTIONS = [0, 3, 5, 10, 30] as const;
/** 도배 방지 간격 선택지(초), 기본 1초 */
export const FLOOD_OPTIONS = [0, 1, 2, 3, 5] as const;
export const FLOOD_DEFAULT = 1;
/** 같은 내용 연속 전송 금지 시간 */
export const SAME_TEXT_WINDOW_MS = 30_000;
/** 채팅 금지 선택지 */
export const MUTE_OPTIONS = [
  { id: "5m", label: "5분", ms: 5 * 60_000 },
  { id: "30m", label: "30분", ms: 30 * 60_000 },
  { id: "end", label: "방송 끝까지", ms: null },
] as const;
export type MuteOptionId = (typeof MUTE_OPTIONS)[number]["id"];

export const FROZEN_NOTICE = "지금은 진행자만 채팅할 수 있어요";

/** 방송마다 따로 두는 채팅 설정(Setting: live.chat.{방송 id}) */
export type LiveChatRoomState = {
  pin: { text: string; at: number } | null;
  frozen: boolean;
  slowSeconds: number;
  /** userId → 풀리는 시각(ms). 0 이면 방송 끝까지 */
  mutes: Record<string, { until: number; nickname: string }>;
};

/** 셀러 공통 채팅 설정(Setting: liveChat.channel.{셀러 id}) */
export type LiveChatChannelState = {
  quickPhrases: string[];
  floodSeconds: number;
  blocked: { userId: string; nickname: string; at: number }[];
};

export const EMPTY_ROOM: LiveChatRoomState = { pin: null, frozen: false, slowSeconds: 0, mutes: {} };
export const EMPTY_CHANNEL: LiveChatChannelState = { quickPhrases: [], floodSeconds: FLOOD_DEFAULT, blocked: [] };

/** 시청 화면에 내려 주는 공개 채팅 상태(사용자별 정보 없음) */
export type PublicChatState = { pin: { text: string; at: number } | null; frozen: boolean; slowSeconds: number };

/**
 * 금칙어 비교용으로 글자만 남긴다 — 띄어쓰기·문장부호·기호를 끼워 넣어도 잡히게.
 * (한글·영문·숫자만 남기고 소문자로)
 */
export function normalizeForBanned(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function sanitizeBannedWords(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[\n,]/) : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const word = String(raw ?? "").trim().slice(0, BANNED_WORD_MAX);
    const key = normalizeForBanned(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
    if (out.length >= BANNED_MAX) break;
  }
  return out;
}

/** 걸린 금칙어(없으면 null) */
export function findBannedWord(text: string, words: string[]): string | null {
  const body = normalizeForBanned(text);
  if (!body) return null;
  for (const w of words) {
    const key = normalizeForBanned(w);
    if (key && body.includes(key)) return w;
  }
  return null;
}

const PURCHASE_RE = /(구매|주문|살게|살래|사고\s?싶|구입|결제|담았|담을게|장바구니|찜|재고|품절|입금|배송비|택배)/;
const QUESTION_RE = /(\?|？|얼마|가격|언제|어떻게|어디|무슨|뭐예요|뭔가요|되나요|있나요|인가요|할까요|궁금|사이즈|색상|컬러|용량|배송|교환|반품|문의|알려\s?주)/;

/** 질문·구매로 보이는 채팅인지 낱말 규칙으로 짐작한다 */
export function chatIntent(text: string): "purchase" | "question" | null {
  if (PURCHASE_RE.test(text)) return "purchase";
  if (QUESTION_RE.test(text)) return "question";
  return null;
}
