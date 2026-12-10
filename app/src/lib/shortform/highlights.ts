// AI 하이라이트 추천 — 방송 중 반응이 몰린 구간을 점수로 찾아 숏폼 후보를 고른다.
// 신호(모두 방송 시작 기준 초):
//   · 주문(가장 강한 신호) · 채팅(셀러/봇/숨김 제외) · 음성(상품 이름·구매 유도 말이 나온 구간)
// 반응은 말한 뒤 조금 늦게 오므로 주문·채팅은 앞쪽으로 당겨서 센다.
export type HighlightSignals = {
  durationSec: number;
  orders: number[];
  chats: number[];
  transcript?: { start: number; end: number; text: string }[];
  productNames?: string[];
};

export type HighlightCandidate = {
  start: number;
  end: number;
  score: number;
  reasons: string[];
  orderCount: number;
  chatCount: number;
  quote: string | null;
};

const SALES_WORDS = ["할인", "특가", "구매", "주문", "지금", "마감", "한정", "무료배송", "쿠폰", "선착순", "가격", "세일", "1+1", "오늘만", "품절"];

export function findHighlights(sig: HighlightSignals, opts: { count?: number; clipSec?: number } = {}): HighlightCandidate[] {
  const count = opts.count ?? 5;
  const clip = Math.max(10, Math.min(90, opts.clipSec ?? 30));
  const dur = Math.max(0, sig.durationSec);
  if (dur < 5) return [];
  const bin = 5; // 5초 단위
  const bins = Math.ceil(dur / bin);
  const orderB = new Array(bins).fill(0),
    chatB = new Array(bins).fill(0),
    speechB = new Array(bins).fill(0);
  const put = (arr: number[], t: number, w = 1) => {
    const i = Math.floor(Math.max(0, Math.min(dur - 0.01, t)) / bin);
    if (i >= 0 && i < bins) arr[i] += w;
  };
  // 반응 지연 보정: 주문은 45초, 채팅은 15초 앞으로
  sig.orders.forEach((t) => put(orderB, t - 45));
  sig.chats.forEach((t) => put(chatB, t - 15));
  const names = (sig.productNames ?? []).map((n) => n.replace(/\s+/g, "").slice(0, 12)).filter((n) => n.length >= 2);
  for (const seg of sig.transcript ?? []) {
    const text = seg.text.replace(/\s+/g, "");
    let w = 0;
    if (names.some((n) => text.includes(n))) w += 2;
    w += SALES_WORDS.filter((k) => text.includes(k)).length * 0.8;
    if (w > 0) put(speechB, (seg.start + seg.end) / 2, w);
  }
  const maxOf = (a: number[]) => Math.max(1, ...a);
  const mo = maxOf(orderB),
    mc = maxOf(chatB),
    ms = maxOf(speechB);
  const binScore = orderB.map((_, i) => (orderB[i] / mo) * 0.55 + (chatB[i] / mc) * 0.25 + (speechB[i] / ms) * 0.2);

  // 클립 길이만큼 창을 밀며 합계 점수 계산
  const win = Math.max(1, Math.round(clip / bin));
  const windows: { i: number; score: number }[] = [];
  for (let i = 0; i + win <= bins || (i === 0 && bins < win); i++) {
    let sc = 0;
    for (let k = i; k < Math.min(bins, i + win); k++) sc += binScore[k];
    windows.push({ i, score: sc });
    if (bins < win) break;
  }
  windows.sort((a, b) => b.score - a.score || a.i - b.i);

  const picked: HighlightCandidate[] = [];
  for (const w of windows) {
    if (picked.length >= count) break;
    if (w.score <= 0) break;
    const start = w.i * bin,
      end = Math.min(dur, start + clip);
    if (picked.some((p) => start < p.end && end > p.start)) continue;
    const inRange = (t: number) => t >= start && t < end;
    const orderCount = sig.orders.filter((t) => inRange(t - 45)).length;
    const chatCount = sig.chats.filter((t) => inRange(t - 15)).length;
    const speech = (sig.transcript ?? []).filter((s) => inRange((s.start + s.end) / 2));
    const quote = speech.map((s) => s.text).join(" ").slice(0, 60) || null;
    const reasons: string[] = [];
    if (orderCount) reasons.push(`주문 ${orderCount}건이 몰린 구간`);
    if (chatCount) reasons.push(`채팅 ${chatCount}개로 반응이 뜨거운 구간`);
    if (speech.some((s) => names.some((n) => s.text.replace(/\s+/g, "").includes(n)))) reasons.push("상품을 소개한 구간");
    else if (speech.some((s) => SALES_WORDS.some((k) => s.text.includes(k)))) reasons.push("구매를 이끄는 말이 나온 구간");
    picked.push({ start, end, score: +w.score.toFixed(3), reasons, orderCount, chatCount, quote });
  }
  // 반응 신호가 하나도 없으면(작은 방송) 고르게 나눈 후보를 준다
  if (picked.length === 0) {
    const step = dur / (count + 1);
    for (let k = 1; k <= count && k * step + clip / 2 <= dur + 1; k++) {
      const start = Math.max(0, Math.floor(k * step - clip / 2));
      picked.push({ start, end: Math.min(dur, start + clip), score: 0, reasons: ["방송 흐름에 맞춰 고른 구간"], orderCount: 0, chatCount: 0, quote: null });
    }
  }
  return picked.sort((a, b) => b.score - a.score || a.start - b.start);
}
