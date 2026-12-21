// 게임 타입 정의 (클라이언트/서버 공용) — 서버 전용 모듈 import 금지
//
// Game.type 은 enum 이 아닌 String 컬럼이므로 여기의 문자열 상수로 검증/분류한다.
// 기존 타입(ROULETTE, LADDER, DRAW)은 그대로 두고 신규 타입을 추가한다.

export const GAME_TYPES = [
  "ROULETTE",
  "LADDER",
  "DRAW",
  "KEYWORD",
  "NUMBER_GUESS",
  "QUIZ",
  "VOTE",
  "GOAL_GAUGE",
  "BOX_OPEN",
  "SEQUENTIAL",
  "RACE",
  "BINGO",
  "RPS",
  "PAIRS",
  "BAG",
] as const;

export type GameTypeId = (typeof GAME_TYPES)[number];

export function isGameType(v: unknown): v is GameTypeId {
  return typeof v === "string" && (GAME_TYPES as readonly string[]).includes(v);
}

// 항목(items) 배열을 셀러가 직접 입력해두는 게임 (참여자 불필요) — 타입 A
export const ITEM_BASED: GameTypeId[] = ["ROULETTE", "LADDER", "DRAW"];
// 시청자가 QR/오버레이로 직접 참여하는 게임 (GameEntry 사용) — 타입 B
// SEQUENTIAL: 시청자가 이름으로 참여 → 순위 추첨 (items 있으면 하위 호환 폴백)
// BOX_OPEN: 시청자가 각자 박스를 열어 즉시 결과 확인
export const PARTICIPATION_BASED: GameTypeId[] = [
  "KEYWORD",
  "NUMBER_GUESS",
  "QUIZ",
  "VOTE",
  "SEQUENTIAL",
  "BOX_OPEN",
  "RACE",
  "BINGO",
  "RPS",
  "PAIRS",
  "BAG",
];
// 주문 수량으로 실시간 진행되는 게임 (시청자 참여 불필요)
export const ORDER_BASED: GameTypeId[] = ["GOAL_GAUGE"];
// (하위 호환) 셀러가 직접 확률 뽑기를 실행하던 게임 — 현재 BOX_OPEN 은 참여형으로 이동
export const DRAW_BASED: GameTypeId[] = [];

export function usesParticipants(type: string): boolean {
  return (PARTICIPATION_BASED as string[]).includes(type);
}
export function usesItems(type: string): boolean {
  return (ITEM_BASED as string[]).includes(type);
}

export interface GameTypeMeta {
  id: GameTypeId;
  label: string;
  desc: string;
  icon: string; // lucide-react 컴포넌트 이름 (클라이언트에서 매핑)
  category: "item" | "participation" | "order" | "draw";
}

export const GAME_TYPE_META: Record<GameTypeId, GameTypeMeta> = {
  RACE: {
    id: "RACE",
    label: "K 라이브 캐릭터 레이싱",
    desc: "다섯 캐릭터 중 응원할 선수를 고르세요. 결승선을 먼저 통과한 팀에서 추첨해요.",
    icon: "Flag",
    category: "participation",
  },
  BINGO: {
    id: "BINGO",
    label: "럭키 쇼핑 빙고",
    desc: "개인 빙고판에 뽑은 상품이 자동 표시돼요. 가장 먼저 한 줄을 채운 분들 중 추첨해요.",
    icon: "Grid3X3",
    category: "participation",
  },
  RPS: {
    id: "RPS",
    label: "셀러를 이겨라",
    desc: "진행자가 미리 선택한 가위바위보를 이기면 다음 판에 진출해요. 전원 탈락 시 재경기해요.",
    icon: "Hand",
    category: "participation",
  },
  PAIRS: {
    id: "PAIRS",
    label: "두근두근 짝꿍 찾기",
    desc: "8번 안에 같은 카드 네 쌍을 찾아보세요. 성공자 중 당첨자를 뽑아요.",
    icon: "Heart",
    category: "participation",
  },
  BAG: {
    id: "BAG",
    label: "쇼핑백을 채워라",
    desc: "예산을 넘기지 않고 가장 가깝게 담아보세요. 동점일 때는 추첨해요.",
    icon: "ShoppingBag",
    category: "participation",
  },
  ROULETTE: {
    id: "ROULETTE",
    label: "룰렛",
    desc: "돌림판을 돌려 당첨 항목 1개 선정",
    icon: "Disc3",
    category: "item",
  },
  LADDER: {
    id: "LADDER",
    label: "사다리타기",
    desc: "출발지별로 도착 항목을 연결",
    icon: "Network",
    category: "item",
  },
  DRAW: {
    id: "DRAW",
    label: "제비뽑기",
    desc: "여러 제비 중 하나를 무작위 선정",
    icon: "Ticket",
    category: "item",
  },
  KEYWORD: {
    id: "KEYWORD",
    label: "선착순 키워드",
    desc: "정해진 키워드를 먼저 입력한 순으로 당첨",
    icon: "Zap",
    category: "participation",
  },
  NUMBER_GUESS: {
    id: "NUMBER_GUESS",
    label: "숫자 맞히기",
    desc: "정답 숫자를 맞히거나 가장 가까운 참여자 당첨",
    icon: "Hash",
    category: "participation",
  },
  QUIZ: {
    id: "QUIZ",
    label: "라이브 퀴즈",
    desc: "문제를 내고 정답자를 가려내기",
    icon: "HelpCircle",
    category: "participation",
  },
  VOTE: {
    id: "VOTE",
    label: "실시간 투표",
    desc: "선택지에 실시간 투표 · 결과 바 차트",
    icon: "BarChart3",
    category: "participation",
  },
  GOAL_GAUGE: {
    id: "GOAL_GAUGE",
    label: "공동 목표 게이지",
    desc: "주문 수량 목표 달성 시 보상",
    icon: "Target",
    category: "order",
  },
  BOX_OPEN: {
    id: "BOX_OPEN",
    label: "랜덤 선물상자",
    desc: "시청자가 각자 박스를 열어 확률 보상 뽑기",
    icon: "Package",
    category: "participation",
  },
  SEQUENTIAL: {
    id: "SEQUENTIAL",
    label: "순위별 연속 추첨",
    desc: "참여한 시청자 중 1등~N등 순위 추첨",
    icon: "ListOrdered",
    category: "participation",
  },
};

// ─── 타입별 상세 안내 문구 (생성/수정 폼에서 노출) ───
export const GAME_TYPE_GUIDE: Record<GameTypeId, string> = {
  RACE: "다섯 캐릭터 중 응원할 선수를 고르세요. 결승선을 먼저 통과한 팀에서 추첨해요.",
  BINGO: "개인 빙고판에 뽑은 상품이 자동 표시돼요. 가장 먼저 한 줄을 채운 분들 중 추첨해요.",
  RPS: "진행자가 미리 선택한 가위바위보를 이기면 다음 판에 진출해요. 전원 탈락 시 재경기해요.",
  PAIRS: "8번 안에 같은 카드 네 쌍을 찾아보세요. 성공자 중 당첨자를 뽑아요.",
  BAG: "예산을 넘기지 않고 가장 가깝게 담아보세요. 동점일 때는 추첨해요.",
  ROULETTE:
    "참여자 명단을 입력하고 룰렛을 돌려 무작위로 당첨자를 선정합니다. 라이브 방송 중 시청자 이름을 직접 입력해 추첨하세요.",
  LADDER: "사다리타기로 당첨자를 결정합니다. 참여자 수만큼 사다리가 자동 생성됩니다.",
  DRAW: "항목들 중 하나를 무작위로 뽑습니다. 선물, 쿠폰, 상품 등을 넣어 추첨하세요.",
  SEQUENTIAL: "참여한 시청자 중 순위별로 무작위 추첨합니다.",
  QUIZ: "객관식 퀴즈 게임입니다. 진행자가 문제를 내면 시청자들이 1~4번 중 정답을 선택합니다. 모든 답변이 집계된 후 정답률과 당첨자를 확인할 수 있습니다. QR코드나 참여 버튼으로 접속 → 선택지 터치. 운영 팁: 상품 관련 퀴즈로 구매 욕구를 자극하세요.",
  VOTE: "시청자 의견을 실시간으로 수집하는 투표 게임입니다. 이름 없이 익명으로 참여하며, 투표 결과를 오버레이로 실시간 표시합니다. 활용 예: '어떤 색상이 더 좋으세요?', '다음 상품은 무엇을 원하시나요?' 등 시청자 참여도를 높이는 데 효과적입니다.",
  NUMBER_GUESS:
    "정해진 범위 내에서 숫자를 맞추는 게임입니다. 시청자들이 각자 예상 숫자를 입력하고, 정답에 가장 가까운 시청자가 당첨됩니다. QR코드나 참여 버튼으로 접속 → 숫자 직접 입력. 활용 예: '이 상품의 가격은?', '오늘 라이브 시청자 수는?' 등 긴장감 있는 게임 진행이 가능합니다.",
  KEYWORD: "화면에 나온 키워드를 정확히 입력한 순서대로 당첨됩니다.",
  BOX_OPEN:
    "시청자들이 박스를 열어 당첨 여부를 확인하는 랜덤 게임입니다. 박스 구성(상품/쿠폰/꽝)과 확률을 직접 설정하고, 시청자가 버튼 클릭 시 즉시 결과가 결정됩니다. QR코드나 참여 버튼으로 접속 → '박스 열기' 버튼 클릭. 운영 팁: 당첨 확률을 낮게 설정하면 희소성이 높아집니다.",
  GOAL_GAUGE:
    "이번 방송에서 게임 시작 후 결제된 주문 건수로 진행됩니다. 목표를 달성하면 방송에 혜택 안내가 표시됩니다.",
};

// 시청자가 이름만 입력해 참여 → 순위 추첨 (참여자 없으면 items 폴백)
export function isSequential(type: string): boolean {
  return type === "SEQUENTIAL";
}
// 시청자가 각자 박스를 열어 즉시 결과를 받는 게임
export function isBoxOpen(type: string): boolean {
  return type === "BOX_OPEN";
}
// 셀러가 '결과 발표'로 당첨자를 집계하는 게임 (선착순/정답/투표 등)
export const ANNOUNCE_BASED: GameTypeId[] = [
  "BOX_OPEN",
  "KEYWORD",
  "NUMBER_GUESS",
  "QUIZ",
  "VOTE",
  "SEQUENTIAL",
  "RACE",
  "BINGO",
  "RPS",
  "PAIRS",
  "BAG",
];
export function usesAnnounce(type: string): boolean {
  return (ANNOUNCE_BASED as string[]).includes(type);
}

// ─── 생성/수정 공용 입력 검증 ───
export function validateGameInput(
  type: string,
  title: string,
  items: string[],
  config: Record<string, any>,
): string | null {
  if (
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    typeof title !== "string" ||
    title.length > 80 ||
    JSON.stringify(config).length > 15000
  )
    return "게임 설정이나 제목 길이를 확인해 주세요.";
  if (items.length > 100 || items.some((v) => typeof v !== "string" || v.length > 80))
    return "항목은 80자 이내로 최대 100개까지 입력할 수 있어요.";
  if (
    config.choices &&
    (!Array.isArray(config.choices) || config.choices.some((x: unknown) => typeof x !== "string"))
  )
    return "선택지를 확인해 주세요.";
  if (
    config.timeLimit != null &&
    (!Number.isInteger(config.timeLimit) || config.timeLimit < 0 || config.timeLimit > 86400)
  )
    return "제한 시간을 확인해 주세요.";
  if (
    type === "SEQUENTIAL" &&
    (!Number.isInteger(config.rankCount) ||
      config.rankCount < 1 ||
      config.rankCount > 100 ||
      !Array.isArray(config.rewards) ||
      config.rewards.some((v: unknown) => typeof v !== "string"))
  )
    return "순위와 경품을 확인해 주세요.";
  if (type === "GOAL_GAUGE" && (!Number.isInteger(config.target) || config.target < 1))
    return "목표 주문 건수를 입력해 주세요.";
  if (
    type === "BOX_OPEN" &&
    (!Array.isArray(config.boxes) ||
      config.boxes.some(
        (v: any) =>
          !v ||
          typeof v.label !== "string" ||
          !["MISS", "COUPON", "PRODUCT"].includes(v.kind) ||
          !Number.isFinite(v.prob) ||
          v.prob < 0,
      ) ||
      !config.boxes.some((v: any) => v.prob > 0 && v.label.trim()))
  )
    return "선물과 당첨 확률을 확인해 주세요.";
  if (type === "QUIZ" && !Number.isInteger(config.answerIndex)) return "정답을 선택해 주세요.";
  if (
    config.winnerCount != null &&
    (!Number.isInteger(config.winnerCount) ||
      config.winnerCount < (type === "QUIZ" ? 0 : 1) ||
      config.winnerCount > 1000)
  )
    return "당첨 인원을 확인해주세요.";
  if (
    config.modeJoin != null &&
    (!usesParticipants(type) || !["both", "qr", "click"].includes(config.modeJoin))
  )
    return "시청자 참여 방식이 올바르지 않습니다.";
  if (
    type === "BAG" &&
    (!Array.isArray(config.goods) ||
      config.goods.length < 2 ||
      config.goods.length > 16 ||
      !Number.isSafeInteger(config.budget) ||
      config.budget < 1 ||
      config.goods.some(
        (g: any) =>
          typeof g?.name !== "string" || !g.name.trim() || !Number.isSafeInteger(g.price) || g.price < 1,
      ) ||
      !config.goods.some((g: any) => g.price <= config.budget))
  )
    return "예산과 상품 2~16개를 확인해주세요. 예산 안에 담을 상품이 필요해요.";
  if (type === "RPS" && ![0, 1, 2].includes(config.hand)) return "가위바위보를 선택해주세요";
  if (type === "QUIZ" && !config.choices?.[config.answerIndex]?.trim()) return "정답을 선택해주세요";
  if (!title.trim()) return "제목을 입력해주세요";
  if (usesItems(type)) {
    const clean = items.map((i) => i.trim()).filter(Boolean);
    if (clean.length < 2) return "항목을 2개 이상 입력해주세요";
  }
  const choices: string[] = Array.isArray(config.choices) ? config.choices : [];
  const boxes: any[] = Array.isArray(config.boxes) ? config.boxes : [];
  if (
    type === "NUMBER_GUESS" &&
    (![config.min, config.max, config.answer].every(Number.isFinite) ||
      config.min > config.answer ||
      config.max < config.answer)
  )
    return "정답이 최소·최대 범위에 있는지 확인해주세요";
  if (
    type === "KEYWORD" &&
    (typeof config.keyword !== "string" || !config.keyword.trim() || config.keyword.length > 100)
  )
    return "키워드를 입력해주세요";
  if (type === "QUIZ") {
    if (choices.some((c) => !c.trim())) return "빈 선택지를 채우거나 삭제해주세요";
    if (!String(config.question ?? "").trim()) return "문제를 입력해주세요";
    if (choices.filter((c) => c.trim()).length < 2) return "선택지를 2개 이상 입력해주세요";
  }
  if (type === "VOTE") {
    if (!String(config.topic ?? "").trim()) return "투표 주제를 입력해주세요";
    if (choices.filter((c) => c.trim()).length < 2) return "선택지를 2개 이상 입력해주세요";
  }
  if (type === "BOX_OPEN" && boxes.filter((b) => String(b.label).trim()).length < 1)
    return "박스 항목을 1개 이상 입력해주세요";
  return null;
}

// ─── 타입별 config 기본값 ───
export function defaultConfig(type: string): Record<string, unknown> {
  switch (type) {
    case "RPS":
      return { hand: 0, winnerCount: 1 };
    case "BAG":
      return {
        budget: 50000,
        goods: [
          { name: "머그컵", price: 15000 },
          { name: "에코백", price: 32000 },
          { name: "양말", price: 12000 },
          { name: "모자", price: 23000 },
        ],
        winnerCount: 1,
      };
    case "PAIRS":
    case "RACE":
    case "BINGO":
      return { winnerCount: 1 };
    case "KEYWORD":
      return { keyword: "", winnerCount: 1, reward: "" };
    case "NUMBER_GUESS":
      return { answer: 50, min: 1, max: 100, mode: "closest", winnerCount: 1 };
    case "QUIZ":
      return { question: "", choices: ["", ""], answerIndex: 0, timeLimit: 30 };
    case "VOTE":
      return { topic: "", choices: ["", ""], timeLimit: 30 };
    case "GOAL_GAUGE":
      return { target: 100, reward: "" };
    case "BOX_OPEN":
      return {
        boxes: [
          { label: "1등 상품", kind: "PRODUCT", prob: 10 },
          { label: "쿠폰", kind: "COUPON", prob: 30 },
          { label: "꽝", kind: "MISS", prob: 60 },
        ],
      };
    case "SEQUENTIAL":
      return { rankCount: 3, rewards: ["", "", ""] };
    default:
      return {};
  }
}
