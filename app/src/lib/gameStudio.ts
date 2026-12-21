import { usesParticipants } from "./gameTypes";

export const effects = [
  ["fire", "그랜드 불꽃놀이", "🎆", 6],
  ["pop", "컬러풀 축하 폭죽", "🎉", 5],
  ["heart", "하트 팡팡", "💗", 5],
  ["gift", "서프라이즈 선물상자", "🎁", 6],
  ["crown", "골든 크라운", "👑", 5],
  ["bloom", "벚꽃 축하 파티", "🌸", 6],
  ["drop", "K 라이브 캐릭터 축하쇼", "💧", 6],
  ["gem", "다이아몬드 샤워", "💎", 5],
  ["balloon", "풍선 페스티벌", "🎈", 5],
  ["jackpot", "슈퍼 잭팟", "🏆", 8],
] as const;
export const hands = ["가위", "바위", "보"];
export const racers = ["쇼피", "박시", "별이", "리리", "티키"];
export const tiles = ["헤드폰", "가방", "카메라", "머그컵", "시계", "꽃다발", "티셔츠", "선물", "안경"];
export const modes = { both: "혼합", qr: "QR코드", click: "클릭 · 터치" };
export const defaults = {
  portrait: true,
  card: { x: 50, y: 30, size: 89 },
  qr: { x: 50, y: 81, size: 29 },
  effect: "pop",
  duration: 1,
  intensity: 1,
  names: true,
  message: "",
};
export type Layout = typeof defaults;
export type SceneEvent = {
  id: string;
  at: number;
  ms: number;
  kind: string;
  level: number;
  label: string;
  name: string;
};
export type GameView = {
  id: string;
  type: string;
  title: string;
  status: string;
  items: string[];
  result: any;
  config: Record<string, any>;
  layout: Layout;
  event: SceneEvent | null;
  progress: Record<string, any>;
  roundId: string;
  startedAt: number;
  closed: boolean;
  mode: keyof typeof modes | null;
  participantCount: number;
  counts: number[];
  goalCurrent: number;
  serverTime: number;
  hidden?: boolean;
  alternate?: Layout;
};
export function readObj(raw?: string | null) {
  try {
    return JSON.parse(raw || "{}") || {};
  } catch {
    return {};
  }
}
export function modeOf(type: string, config: any): GameView["mode"] {
  return usesParticipants(type)
    ? config?.modeJoin === "click"
      ? "click"
      : config?.modeJoin === "qr"
        ? "qr"
        : "both"
    : null;
}
const clamp = (n: unknown, low: number, high: number, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
export function layoutOf(v: any): Layout {
  const box = (b: any, d: Layout["card"], min: number, max: number) => ({
    x: clamp(b?.x, 0, 100, d.x),
    y: clamp(b?.y, 0, 100, d.y),
    size: clamp(b?.size, min, max, d.size),
  });
  return {
    portrait: v?.portrait !== false,
    card: box(v?.card, defaults.card, 35, 100),
    qr: box(v?.qr, v?.portrait === false ? { x: 84, y: 70, size: 29 } : defaults.qr, 16, 44),
    effect:
      effects.some((e) => e[0] === v?.effect) || ["none", "random"].includes(v?.effect) ? v.effect : "pop",
    duration: clamp(v?.duration, 0.6, 1.6, 1),
    intensity: clamp(v?.intensity, 0.5, 1.6, 1),
    names: v?.names !== false,
    message: typeof v?.message === "string" ? v.message.trim().slice(0, 36) : "",
  };
}
export function celebration(layout: Layout, type: string, result: any, delay = 0): SceneEvent | null {
  if (layout.effect === "none" || !result || result.miss || type === "VOTE") return null;
  const winner = result.winner || result.winners?.[0] || result.order?.[result.activeIndex ?? 0];
  const goal = type === "GOAL_GAUGE" && result.achieved;
  if (!winner && !goal) return null;
  const e =
    effects.find((x) => x[0] === layout.effect) ?? effects[Math.floor(Math.random() * effects.length)];
  const now = Date.now();
  return {
    id: now + "-" + Math.random(),
    at: now + delay,
    ms: Math.round(e[3] * 1000 * layout.duration),
    kind: e[0],
    level: layout.intensity,
    label: layout.message || (goal ? "목표 달성!" : e[0] === "jackpot" ? "JACKPOT!" : "축하합니다!"),
    name:
      layout.names && winner
        ? winner + (result.winners?.length > 1 ? " 외 " + (result.winners.length - 1) + "명" : "")
        : "",
  };
}
export function revealDelay(type: string, result: any) {
  return type === "RACE"
    ? 5200
    : type === "ROULETTE"
      ? 4200
      : type === "LADDER"
        ? 3500
        : type === "DRAW"
          ? 1800
          : type === "SEQUENTIAL"
            ? 700 * (result?.ranks?.length || 1)
            : 0;
}
export function bingoAt(board: number[], calls: number[]) {
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];
  return Math.min(
    ...lines.map((line) =>
      Math.max(...line.map((i) => (calls.includes(board[i]) ? calls.indexOf(board[i]) + 1 : Infinity))),
    ),
  );
}
// 같은 회차의 남은 후보 중 추가 당첨자를 뽑을 수 있는 게임
export function allowsRedraw(type: string) {
  return ["SEQUENTIAL", "QUIZ", "KEYWORD", "NUMBER_GUESS", "RACE", "BINGO", "PAIRS", "BAG"].includes(type);
}
export const newGames = ["RACE", "BINGO", "RPS", "PAIRS", "BAG"];

export function deadline(type: string, cfg: Record<string, unknown>, start: number) {
  const seconds = Number(cfg.timeLimit);
  return (type === "QUIZ" || type === "VOTE") && seconds > 0 ? start + seconds * 1000 : 0;
}
