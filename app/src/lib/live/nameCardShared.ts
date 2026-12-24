// 상품명·가격 카드(2026-12-24 AI 비서) — 화면·서버·시뮬레이션이 같이 쓰는 순수 함수.
// 사진 없이 말로 등록한 상품의 대표 그림을 "/name-card/<상품ID>/<판>.png" 주소로 그린다.
// 이름·가격이 바뀌면 <판>만 새로 바꿔 브라우저가 새 그림을 받게 한다(그림 파일을 저장하지 않는다).

export const NAME_CARD_SIZE = 800;
/** 한 줄에 쓸 수 있는 글자 폭(px) — 좌우 여백 80px 씩 */
export const NAME_CARD_TEXT_WIDTH = 640;
export const NAME_CARD_MAX_LINES = 3;
export const NAME_CARD_MIN_FONT = 44;
export const NAME_CARD_MAX_FONT = 128;
/** 글씨와 배경의 밝기 차이 기준(웹 접근성 AA) */
export const NAME_CARD_MIN_CONTRAST = 4.5;

export const nameCardVersion = () => Date.now().toString(36);
export const nameCardPath = (productId: string, version: string = nameCardVersion()) => `/name-card/${productId}/${version}.png`;
export const isNameCardPath = (v: unknown): v is string => typeof v === "string" && /^\/name-card\/[A-Za-z0-9_-]{6,64}\/[a-z0-9]{1,16}\.png$/.test(v);

// 카드 PNG는 1년간 캐시된다. 디자인이 바뀌면 표시할 때만 새 주소를 써서 저장된 원본 주소와 번호를 유지한다.
export const nameCardDisplaySrc = (src: string) => isNameCardPath(src) ? `${src}?design=2` : src;

export const formatWon = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** 그림 글꼴에 없는 그림 글자(이모지)는 뺀다 — 서버가 바깥에서 글자 그림을 받아 오느라 멈추지 않게 */
export const cardText = (s: string) => String(s ?? "").replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/\s+/g, " ").trim();

const widthOf = (s: string) => Array.from(s).reduce((w, ch) => w + (/[\u1100-\uFFDC]/.test(ch) ? 1 : 0.6), 0);

/** 상품명을 최대 3줄로 나눈다. 띄어쓰기에서 먼저 끊고, 긴 낱말은 글자 수로 끊는다. 넘치면 … */
export function nameCardLines(raw: string): string[] {
  const name = cardText(raw) || "상품";
  const total = widthOf(name.replace(/ /g, ""));
  const rows = total <= 8 ? 1 : total <= 18 ? 2 : NAME_CARD_MAX_LINES;
  // 한 줄이 가장 작은 글씨로도 글씨 영역에 들어가는 글자 수까지만(한글 14자쯤)
  const cap = Math.floor(NAME_CARD_TEXT_WIDTH / (NAME_CARD_MIN_FONT * 0.98));
  const per = Math.min(cap, Math.max(4, Math.ceil(total / rows) + 1));
  const lines: string[] = [];
  let cur = "";
  const push = () => { if (cur) { lines.push(cur); cur = ""; } };
  for (const word of name.split(" ")) {
    let w = word;
    while (widthOf(w) > per) {
      push();
      let cut = "";
      for (const ch of Array.from(w)) { if (widthOf(cut + ch) > per) break; cut += ch; }
      lines.push(cut);
      w = w.slice(cut.length);
    }
    if (!w) continue;
    if (cur && widthOf(cur + " " + w) > per) push();
    cur = cur ? `${cur} ${w}` : w;
  }
  push();
  if (lines.length <= NAME_CARD_MAX_LINES) return lines;
  const kept = lines.slice(0, NAME_CARD_MAX_LINES);
  let last = kept[NAME_CARD_MAX_LINES - 1];
  while (widthOf(last) > per - 1) last = Array.from(last).slice(0, -1).join("");
  kept[NAME_CARD_MAX_LINES - 1] = `${last.trim()}…`;
  return kept;
}

/** 가장 긴 줄이 글자 폭 안에 들어가는 글씨 크기 */
export function nameCardFontSize(lines: string[]): number {
  const longest = Math.max(1, ...lines.map(widthOf));
  return Math.max(NAME_CARD_MIN_FONT, Math.min(NAME_CARD_MAX_FONT, Math.floor(NAME_CARD_TEXT_WIDTH / (longest * 0.98))));
}

/** 가장 긴 줄이 실제로 차지하는 폭(px) — 넘침 검사용 */
export const nameCardLineWidth = (lines: string[], fontSize: number) => Math.max(0, ...lines.map(widthOf)) * fontSize * 0.98;

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return NaN;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 두 색의 밝기 차이(1~21). 색 표기가 #RRGGBB 가 아니면 0 */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  if (Number.isNaN(x) || Number.isNaN(y)) return 0;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
