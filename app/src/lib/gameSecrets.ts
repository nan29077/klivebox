/**
 * 게임 비밀값 가리기 — 시청자에게 내려보내도 되는 config 만 골라낸다.
 *
 * 왜 필요한가.
 *   공개 게임 상태 API(/api/game/{id})와 QR 참여 페이지(/game/{id}/join)가
 *   config 를 통째로 내보내고 있었다. 그 안에는 퀴즈 정답(answerIndex),
 *   숫자 정답(answer), 선착순 키워드(keyword), 박스 확률(prob)이 들어 있어
 *   방송을 보는 사람이면 누구나 정답을 미리 읽을 수 있었다.
 *   라이브 방송은 5~30초 지연되는데 API 는 즉시라, 선착순 게임에서는
 *   API 를 직접 본 사람이 무조건 이기는 구조였다.
 *
 * 어떻게 막는가.
 *   "빼야 할 키"를 지정하는 방식(블랙리스트)은 나중에 새 필드가 생기면
 *   조용히 새어 나간다. 그래서 반대로 "내보내도 되는 키"만 통과시킨다(화이트리스트).
 *   모르는 게임 타입은 아무것도 내보내지 않는다.
 *
 * 오버레이에서도 방송에 필요한 정보만 공개한다.
 */

import { GAME_TYPES } from "@/lib/gameTypes";

/** 시청자에게 보여도 되는 config 키 — 타입별 화이트리스트 */
export const PUBLIC_CONFIG_KEYS: Record<string, readonly string[]> = {
  // 항목 기반(셀러가 명단을 넣고 돌리는 게임) — config 를 쓰지 않는다
  RACE: [],
  BINGO: [],
  RPS: [],
  PAIRS: [],
  BAG: ["budget", "goods"],
  ROULETTE: [],
  LADDER: [],
  DRAW: [],
  // 선착순 키워드 — keyword(정답)는 제외. 방송 화면에만 띄운다.
  KEYWORD: ["winnerCount", "reward"],
  // 숫자 맞히기 — answer(정답)는 제외. 입력 범위는 있어야 참여 폼이 동작한다.
  NUMBER_GUESS: ["min", "max", "mode", "winnerCount"],
  // 퀴즈 — answerIndex(정답)는 제외. 문제와 선택지는 보여줘야 한다.
  QUIZ: ["question", "choices", "timeLimit"],
  // 투표 — 정답이라는 개념이 없다
  VOTE: ["topic", "choices", "timeLimit"],
  // 공동 목표 — 목표치와 보상은 공개가 목적이다
  GOAL_GAUGE: ["target", "reward"],
  // 박스깡 — boxes 는 통과시키되 각 박스의 prob(확률)만 떼어낸다
  BOX_OPEN: ["boxes"],
  // 연속 룰렛 — 순위 수와 보상은 공개해도 된다
  SEQUENTIAL: ["rankCount", "rewards"],
};

/** 절대 시청자에게 나가면 안 되는 키 (검사·테스트용 기준) */
export const SECRET_CONFIG_KEYS = ["answerIndex", "answer", "keyword", "prob", "hand"] as const;

/** 박스 하나에서 시청자에게 보여도 되는 값 — 확률(prob)은 뺀다 */
function publicBox(box: unknown): Record<string, unknown> | null {
  if (!box || typeof box !== "object") return null;
  const b = box as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof b.label === "string") out.label = b.label;
  if (typeof b.kind === "string") out.kind = b.kind;
  return out;
}

/**
 * 시청자에게 내려보낼 config 를 만든다.
 * 화이트리스트에 없는 키는 전부 버린다. 모르는 타입이면 빈 객체.
 */
export function publicGameConfig(
  type: string,
  config: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!config || typeof config !== "object") return config ?? null;
  const allowed = PUBLIC_CONFIG_KEYS[type];
  // 등록되지 않은 타입은 안전하게 아무것도 내보내지 않는다
  if (!allowed) return {};

  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!(key in config)) continue;
    if (type === "BOX_OPEN" && key === "boxes") {
      const boxes = Array.isArray(config.boxes) ? config.boxes : [];
      out.boxes = boxes.map(publicBox).filter(Boolean);
      continue;
    }
    if (key === "goods" && Array.isArray(config.goods)) {
      out.goods = config.goods.map(({ id, name, price }) => ({
        ...(typeof id === "string" && /^[a-z0-9_-]{1,80}$/i.test(id) ? { id } : {}),
        name: String(name),
        price: Number(price),
      }));
    } else if (Array.isArray(config[key])) out[key] = (config[key] as unknown[]).map(String);
    else if (typeof config[key] === "string" || typeof config[key] === "number") out[key] = config[key];
  }
  return out;
}

/**
 * 이 config 에 시청자에게 새면 안 되는 값이 남아 있는가.
 * (테스트·점검 스크립트에서 "정말 다 지웠는지" 확인하는 용도)
 */
export function containsSecret(value: unknown, depth = 0): boolean {
  if (depth > 6 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((v) => containsSecret(v, depth + 1));
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if ((SECRET_CONFIG_KEYS as readonly string[]).includes(key)) return true;
    if (containsSecret(obj[key], depth + 1)) return true;
  }
  return false;
}

/** 화이트리스트가 모든 게임 타입을 덮고 있는지 (타입 추가 시 누락 방지) */
export function missingTypes(): string[] {
  return (GAME_TYPES as readonly string[]).filter((t) => !(t in PUBLIC_CONFIG_KEYS));
}

/* ───────────── 오버레이 토큰 ───────────── */

const TOKEN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export const OVERLAY_TOKEN_LENGTH = 32;

/**
 * OBS 브라우저 소스는 로그인 세션을 실을 수 없다. 그래서 셀러가 복사해 붙여넣는
 * 오버레이 주소 자체에 열쇠를 담는다. 추측할 수 없을 만큼 길어야 한다.
 */
export function newOverlayToken(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(OVERLAY_TOKEN_LENGTH));
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  return s;
}

/**
 * 요청에 담긴 열쇠가 이 게임의 오버레이 토큰과 맞는가.
 * 길이가 다르면 바로 실패시키고, 같으면 전체를 비교한다(조기 반환으로
 * 글자 수를 흘리지 않도록 한 글자씩 끝까지 본다).
 */
export function overlayKeyMatches(
  stored: string | null | undefined,
  provided: string | null | undefined,
): boolean {
  if (!stored || !provided) return false;
  if (stored.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < stored.length; i++) {
    diff |= stored.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}
