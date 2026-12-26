// AI 비서(음성으로 상품 등록, 2026-12-24) — 말을 명령으로 바꾸는 순수 함수.
// 서버(듣기 API)·화면·시뮬레이션이 같이 쓴다. DB·네트워크를 쓰지 않는다.

import { FREE_SHIPPING_THRESHOLD_MAX, SHIPPING_FEE_MAX } from "../quickProductShipping";

export const DEFAULT_WAKE_WORD = "박스야";
export const VOICE_PRICE_MIN = 100;
export const VOICE_PRICE_MAX = 10_000_000;

export type VoiceDraft = {
  name: string | null;
  price: number | null;
  stock: number | null;
  shippingFee: number | null;
  freeShippingThreshold: number | null;
};
export type VoiceField = Exclude<keyof VoiceDraft, "freeShippingThreshold">;
/** 말로 등록할 때 묻는 순서(2026-12-25). 부르면 이 순서로 하나씩 묻고, 다 채워지면 “등록할까요?”를 묻는다. */
export const VOICE_FIELDS: readonly VoiceField[] = ["name", "price", "stock", "shippingFee"];
export const emptyDraft = (): VoiceDraft => ({ name: null, price: null, stock: null, shippingFee: null, freeShippingThreshold: null });

export type VoiceCommand =
  | ({ kind: "register" } & VoiceDraft)
  | { kind: "fill"; name?: string; price?: number; stock?: number; shippingFee?: number; freeShippingThreshold?: number | null }
  | { kind: "confirm" }
  | { kind: "retry" }
  | { kind: "cancel_last" }
  | { kind: "set_threshold"; no: number; freeShippingThreshold: number }
  | { kind: "set_shipping"; no: number; shippingFee: number; freeShippingThreshold: number | null }
  | { kind: "set_price"; no: number; price: number }
  | { kind: "set_stock"; no: number; stock: number }
  | { kind: "add_stock"; no: number; amount: number }
  | { kind: "sold_out"; no: number }
  | { kind: "rename"; no: number; name: string }
  | { kind: "feature"; no: number }
  | { kind: "recapture"; no: number | null }
  | { kind: "unknown" };

const squash = (s: string) => s.toLowerCase().replace(/[\s.,!?~·…"'“”‘’()\-]/g, "");
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,.!?~·]+|[\s,.!?~·]+$/g, "");

/** 셀러가 정한 부르는 말 — 한글·영문·숫자 2~10자만. 아니면 기본값 */
export function cleanWakeWord(v: unknown): string {
  const s = typeof v === "string" ? v.replace(/[^0-9A-Za-z가-힣]/g, "") : "";
  return s.length >= 2 && s.length <= 10 ? s : DEFAULT_WAKE_WORD;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

/** 음성 인식이 자주 헷갈리는 된소리를 같은 소리로 본다("박쓰야" = "박스야") */
const TENSE: Record<number, number> = { 1: 0, 4: 3, 8: 7, 10: 9, 13: 12 };
function soften(s: string): string {
  return Array.from(s).map((ch) => {
    const code = ch.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return ch;
    const first = Math.floor(code / 588);
    return first in TENSE ? String.fromCharCode(0xac00 + TENSE[first] * 588 + (code % 588)) : ch;
  }).join("");
}

/**
 * 글에서 부르는 말을 찾는다.
 *  - 문장 맨 앞에서 불렀을 때만 켜진다. 방송 멘트 중간에 나온 같은 낱말은 무시한다.
 *  - 부르는 말이 "박스야"처럼 "야·아"로 끝나면 그 글자까지 말해야 한다("박스"만으로는 켜지지 않는다).
 *  - 띄어 쓰거나("박스 야") 된소리로 적혀도("박쓰야") 받고, 이름이 세 글자 이상이면 한 글자쯤 틀려도 받는다.
 * found 면 rest 는 부르는 말 뒤의 글.
 */
export function findWake(text: string, wakeWord: string): { found: boolean; rest: string } {
  const none = { found: false, rest: "" };
  const wake = squash(cleanWakeWord(wakeWord)).replace(/^hey(?=.)/, "헤이");
  if (wake !== "hey") text = text.replace(/(^|[.!?。？！])\s*(?:hey|헤이)[\s,]*/gi, wake.startsWith("헤이") ? "$1헤이" : "$1");
  const calls = wake.length >= 3 && /[야아]$/.test(wake);
  const stem = soften(calls ? wake.slice(0, -1) : wake);
  const allow = stem.length >= 3 ? 1 : 0;
  // 문장이 시작되는 자리: 글의 맨 앞과 마침표·물음표·느낌표 바로 뒤
  const starts = [0, ...Array.from(text.matchAll(/[.!?。？！]+\s*/g), (m) => m.index! + m[0].length)];
  for (const start of starts) {
    const body = text.slice(start);
    const chars: { ch: string; end: number }[] = [];
    let at = 0;
    for (const ch of Array.from(body)) {
      at += ch.length;
      const k = squash(ch);
      if (k) chars.push({ ch: k, end: at });
    }
    for (const len of [stem.length, stem.length + 1, stem.length - 1]) {
      if (len < 2 || len > chars.length) continue;
      const part = soften(chars.slice(0, len).map((c) => c.ch).join(""));
      if (part[0] !== stem[0] || editDistance(part, stem) > allow) continue;
      const vocative = /[야아]/.test(chars[len]?.ch ?? "");
      if (calls && !vocative) continue;
      const rest = body.slice(chars[len - (vocative ? 0 : 1)].end);
      // "박스야말로 최고예요"는 부른 것이 아니다
      if (/^말로/.test(rest)) continue;
      // 끝의 물음표는 남겨야 “박스야, 확인?”을 승인으로 처리하지 않는다.
      const said = rest.replace(/^[\s,.!?~·]+/, "").trim();
      // 한 발화에 상품 설명과 확인이 섞여 있으면 앞 내용을 버리고 뒷부분만 승인으로 처리하지 않는다.
      if (start > 0 && (isVoiceConfirmation(said) || /^확인/.test(said))) return none;
      return { found: true, rest: said };
    }
  }
  return none;
}

const SINO: Record<string, number> = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 };
const SMALL: Record<string, number> = { 십: 10, 백: 100, 천: 1000 };
const BIG: Record<string, number> = { 만: 10_000, 억: 100_000_000 };
const NUM_CHARS = "0-9영공일이삼사오육륙칠팔구십백천만억";
export { NUM_CHARS as MONEY_CHARS };

/** "2만 9천", "이만구천", "29,000", "3만5천" → 숫자. 숫자로 읽을 수 없으면 null */
export function parseKoreanNumber(raw: string): number | null {
  const s = String(raw ?? "").replace(/[\s,]/g, "");
  if (!s) return null;
  let total = 0;
  let section = 0;
  let num: number | null = null;
  for (let i = 0; i < s.length; ) {
    const m = /^[0-9]+(\.[0-9]+)?/.exec(s.slice(i));
    if (m) { num = parseFloat(m[0]); i += m[0].length; continue; }
    const c = s[i];
    if (c in SINO) num = SINO[c];
    else if (c in SMALL) { section += (num ?? 1) * SMALL[c]; num = null; }
    else if (c in BIG) { total += ((section + (num ?? 0)) || 1) * BIG[c]; section = 0; num = null; }
    else return null;
    i++;
  }
  const v = Math.round(total + section + (num ?? 0));
  return Number.isFinite(v) && v >= 0 ? v : null;
}

const NATIVE_TENS: [string, number][] = [["아흔", 90], ["여든", 80], ["일흔", 70], ["예순", 60], ["쉰", 50], ["마흔", 40], ["서른", 30], ["스물", 20], ["스무", 20], ["열", 10]];
const NATIVE_ONES: [string, number][] = [["하나", 1], ["한", 1], ["둘", 2], ["두", 2], ["셋", 3], ["세", 3], ["넷", 4], ["네", 4], ["다섯", 5], ["여섯", 6], ["일곱", 7], ["여덟", 8], ["아홉", 9]];

/** 개수·번호: "열", "스무", "열다섯", "3", "삼" → 숫자 */
export function parseCount(raw: string): number | null {
  const s = String(raw ?? "").replace(/[\s,]/g, "");
  if (!s) return null;
  let rest = s;
  let v = 0;
  let hit = false;
  for (const [w, n] of NATIVE_TENS) if (rest.startsWith(w)) { v += n; rest = rest.slice(w.length); hit = true; break; }
  for (const [w, n] of NATIVE_ONES) if (rest.startsWith(w)) { v += n; rest = rest.slice(w.length); hit = true; break; }
  if (hit && rest === "") return v;
  return parseKoreanNumber(s);
}

// “천원의 행복 양말”, “백만원대 노트북”의 금액은 상품명의 일부다.
const PRICE_RE = new RegExp(`(^|[\\s,(])([${NUM_CHARS}][${NUM_CHARS},.\\s]*?)\\s*원(?!피스|(?:의|대)(?:\\s|$))`);
const COUNT_RE = /([0-9]+|[가-힣]{1,4})\s*개/;

function findPrice(text: string): { price: number; start: number } | null {
  const m = PRICE_RE.exec(text);
  if (!m) return null;
  const price = parseKoreanNumber(m[2]);
  if (price === null || price <= 0) return null;
  return { price, start: m.index + m[1].length };
}

function findStock(text: string): number | null {
  const after = /재고\s*(?:수량)?\s*(?:는|가|은|이(?=\s))?\s*(.{1,12}?)\s*(?:개|(?=[,.](?!\d)|$|가격|등록))/.exec(text);
  const m = after || COUNT_RE.exec(text.replace(/.*원/, ""));
  if (!m) return null;
  const n = parseCount(m[1]);
  return n !== null && n >= 0 && n <= 99_999 ? n : null;
}

// 배송비와 무료배송 기준부터 문장에서 분리해야 두 금액을 판매가로 읽지 않는다.
const SHIPPING_LABEL = /무료\s*(?:배송|택배)|(?:배송|택배)\s*(?:비|료|(?:은|는)?\s*무료)|이상\s*(?:은|이면)?\s*무료/;
export const mentionsShipping = (text: string) => SHIPPING_LABEL.test(text);
const MONEY = String.raw`(?:\d{1,3}(?:,\d{3})+|[${NUM_CHARS}]+(?:\s+[${NUM_CHARS}]+)*)`;
const SHIPPING_END = [
  String.raw`(?:\s*(?:으로|로|이?예요|이?에요|이?요|입니다|이야|야|이고|하고|고|에))?`,
  String.raw`(?:\s*(?:하고|해|바꿔|(?:변경|수정|설정)(?:\s*해)?)\s*(?:줘요?|주세요|주고)?)?`,
  String.raw`(?=$|[\s!]|[,.](?!\d)|가격|재고|등록|올려|추가)`,
].join("");
const THRESHOLD_RE = new RegExp(
  String.raw`(?:^|[\s:]|(?<!\d),)(${MONEY})\s*원?\s*이상\s*(?:은|이면|구매\s*(?:시|하면))?\s*(?:무료(?:\s*(?:배송|택배))?|(?:배송|택배)(?:비|료)?(?:는|가)?\s*무료)${SHIPPING_END}`,
);
const FEE_RE = new RegExp(
  String.raw`(?:무료\s*(?:배송|택배)|(?:기본\s*)?(?:배송|택배)\s*(?:비|료)?\s*(?:는|은|가|를|을)?[\s,:]*(?:무료(?:\s*배송)?|없(?:음|이|어요?|습니다)|(${MONEY})\s*원?))${SHIPPING_END}`,
);

function validShippingFee(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value >= 0 && value <= SHIPPING_FEE_MAX;
}

function validThreshold(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0 && value <= FREE_SHIPPING_THRESHOLD_MAX;
}

type Shipping = Pick<VoiceDraft, "shippingFee" | "freeShippingThreshold">;

/** 생략은 각 필드의 null, 알아볼 수 없거나 모순된 발화는 결과 전체가 null이다. */
function readShipping(text: string): (Shipping & { rest: string }) | null {
  let rest = text;
  let shippingFee: number | null = null;
  let freeShippingThreshold: number | null = null;
  if (mentionsShipping(text)) {
    if (/마이너스|[-−]\s*[0-9]+[0-9,]*\s*원?\s*이상|조건부\s*무료|무료\s*배송비/.test(text)) return null;
    const threshold = THRESHOLD_RE.exec(rest);
    if (threshold) {
      freeShippingThreshold = parseKoreanNumber(threshold[1]);
      if (!validThreshold(freeShippingThreshold)) return null;
      rest = tidy(rest.replace(threshold[0], " "));
    }
    // 잘못된 기준 금액이나 지원하지 않는 조건을 무조건 무료로 처리하지 않는다.
    if (/이상|이하|초과|미만|부터/.test(rest) && /무료/.test(rest)) return null;
    const fee = FEE_RE.exec(rest);
    if (fee) {
      // '삼천이요'에서 조사 '이'가 2원으로 더해지지 않게 한다.
      const amount = fee[1]?.replace(/이$/, (digit) => /이(?:요|에요|예요|고|야)$/.test(fee[0]) ? "" : digit);
      shippingFee = amount === undefined ? 0 : parseKoreanNumber(amount);
      if (!validShippingFee(shippingFee) || (shippingFee === 0 && freeShippingThreshold !== null)) return null;
      rest = tidy(rest.replace(fee[0], " "));
    }
    if (mentionsShipping(rest)) return null;
  }
  return { shippingFee, freeShippingThreshold, rest };
}

function cleanName(raw: string): string {
  return tidy(raw
    .replace(/^\s*(?:상품\s*)?(?:등록|추가)(?:\s*해\s*(?:줘요?|주세요)|\s*할게요?)?/, "")
    .replace(/^\s*[,.]?\s*(?:상품명은|상품명|이름은|상품은)\s*/, "")
    .replace(/\s*(?:판매\s*가격|판매가|가격|값|금액)(?:은|는|이|을)?\s*$/, "")).slice(0, 80);
}

const hasFinal = (ch: string | undefined) => {
  const code = (ch ?? "").charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 > 0;
};
/** ‘이’까지가 이름인 말. “목걸이요”를 ‘목걸’로 자르지 않는다. */
export const ENDS_WITH_I = /(?:걸|받|꽂|놀|잡|맞|집|구|덮|깎|양|랑|숭|볶|절|막|손)이$/;

/** “상품명은 …”, “이름은 …”. 조사 없는 “이름 스티커”는 상품명으로 남긴다. */
const NAME_LABEL = /^(?:상품\s*(?:명|이름)\s*(?:은|는|을)?[\s,:]+|이름은[\s,:]+)/;

/** 상품명을 물은 뒤의 대답에서 “음,”, “~이에요” 같은 말투만 덜어 낸다. */
function spokenName(raw: string): string {
  const name = cleanName(tidy(raw).replace(/^(?:(?:음+|어+|저기)(?=[\s,.…])|자(?=,))[\s,.…]*/, "").replace(NAME_LABEL, ""))
    .replace(/\s*(?:으로|로)\s*(?:해|할게|바꿔|변경|수정).*$/, "");
  return dropPolite(name);
}

/** 대답 끝의 “~이에요”, “~요”를 덜어 낸다. 상품명과 옵션 값에 함께 쓴다. */
export function dropPolite(raw: string): string {
  const name = raw.replace(/(?:입니다|예요)$/, "");
  const polite = /^(.+?)(?:에요|요)$/.exec(name);
  if (!polite) return tidy(name);
  const body = polite[1];
  if (body.endsWith("이") && (hasFinal(body.at(-2)) || /[a-z0-9]이$/i.test(body)) && !ENDS_WITH_I.test(body)) return tidy(body.slice(0, -1));
  // ‘담요’처럼 받침 바로 뒤의 ‘요’는 말투가 아니라 이름이다.
  return body.length < 2 || hasFinal(body.at(-1)) ? tidy(name) : tidy(body);
}

const questionMark = /[?？⁇⁈⁉]/;

/** 등록 확인은 별도 발화 전체가 긍정 답변일 때만 인정한다. 상품 설명 속 “등록해 줘”는 승인으로 보지 않는다. */
export function isVoiceConfirmation(raw: string): boolean {
  if (!raw || questionMark.test(raw)) return false;
  const s = squash(raw.normalize("NFKC").replace(/[。、]/g, ""));
  return /^(?:네|넵|응|예|어|그래요?|좋아요?|오케이|ok|맞아요?)?(?:등록해(?:줘요?|주세요)|이대로등록(?:해(?:줘요?|주세요))?)$/.test(s) ||
    /^(?:네|넵|응|예|어|그래요?|좋아요?|오케이|ok|맞아요?)등록해요?$/.test(s);
}

function isRetry(s: string): boolean {
  return /^(?:아니(?:야|요|오|에요)?|아뇨|틀렸어요?|다시할게요?)$/.test(s) ||
    /^(?:아니(?:야|요|오)?|아뇨|응|네|예)?(?:다시(?:해(?:줘요?|주세요)?)?|(?:등록)?취소(?:해(?:줘요?|주세요)?)?|(?:등록)?하지(?:마(?:요|세요)?|말아(?:줘요?|주세요)?)|등록안할래요?)$/.test(s);
}

/** “다시”는 처음부터 다시 묻고, “아니”는 정정, “취소”는 등록 중단으로 화면에서 구분한다. */
export const wantsRestart = (raw: string) => {
  const s = squash(raw);
  return isRetry(s) && /다시/.test(s);
};

/** 배송비를 물었을 때 “기본 배송비로 해 줘”처럼 저장해 둔 값을 쓰겠다는 대답 */
export const wantsDefaultShipping = (raw: string) => !questionMark.test(raw) &&
  /^(?:배송비는?)?(?:그냥)?기본(?:값|배송비?|택배비?|설정|금액)?(?:그대로|대로|으로|로)?(?:(?:해|적용해)(?:줘요?|주세요)|할게요?|이요|요|이에요|예요)?$/.test(squash(raw));

/** 상품에 대한 질문이나 취소·품절을 하지 말라는 말로 상품이 바뀌지 않게 한다. */
export function isVoiceQuestionOrNegation(input: string): boolean {
  const s = squash(input);
  if (mentionsShipping(s) || /^(?:무료|없)|원(?:이?예요|이에요|맞나요|인가요)?$/.test(s)) {
    const body = s.replace(/^(?:아니(?:야|요|오)?|아뇨)/, "");
    if (questionMark.test(input) || /얼마|몇원|인가|맞[나아죠]|일까|할까|꿀까|어때|[가나]요$|아니|아닌|아닙|안(?:해|돼|되|됨|하|바꿔|받)|지[마말않]|말아|말고|취소/.test(body)) return true;
  }
  if (questionMark.test(input) && (/등록|취소|확인/.test(s) || isVoiceConfirmation(s.replace(/[？⁇⁈⁉]/g, "")))) return true;
  if (/등록(?:할까|할래|해도돼|해도되|하나요|됐나|했나|하지마|하지말|하지않|안해|안할)/.test(s)) return true;
  return /(?:번|방금|마지막)/.test(s) &&
    /얼마|몇(?:개|원|만|번)|뭐(?:야|예|에|지|라)|맞나|인가요|하지마|하지말|하지않|아니(?:야|라|에|예|죠|요|다|고|지)|아닙니다|안(?:해|돼|됐|하|바꿔)/.test(s);
}

/**
 * 규칙으로 명령을 뽑는다(AI 를 쓰지 못할 때의 기본값이자 간단한 명령의 빠른 길).
 * 알 수 없으면 unknown.
 */
export function ruleParse(input: string): VoiceCommand {
  const text = tidy(String(input ?? ""));
  const s = squash(text);
  if (!s) return { kind: "unknown" };
  if (isVoiceConfirmation(input)) return { kind: "confirm" };
  if (/^(?:네|예|응|그래요?|확인이?요?|좋아요?|오케이|ok|맞아요?|맞습니다|등록|네확인)$/.test(s)) return { kind: "unknown" };
  if (!questionMark.test(input) && isRetry(s)) return { kind: "retry" };
  if (isVoiceQuestionOrNegation(input)) return { kind: "unknown" };

  if (/(방금|마지막)(거|것|꺼|상품)?(을|를)?(다시찍|사진다시)/.test(s) || /^(사진)?다시찍/.test(s)) return { kind: "recapture", no: null };
  if (/(방금|마지막)(거|것|꺼|상품)?(을|를|은|는)?(취소|삭제|내려|빼)/.test(s)) return { kind: "cancel_last" };

  const numbered = /^(\S{1,4}?)\s*번\s*(?:상품)?\s*(.*)$/.exec(text);
  const no = numbered ? parseCount(numbered[1]) : null;
  if (numbered && no !== null && (no < 1 || no > 999) && mentionsShipping(text)) return { kind: "unknown" };
  if (numbered && no !== null && no >= 1 && no <= 999) {
    const rest = numbered[2];
    const rs = squash(rest);
    if (mentionsShipping(rest)) {
      const shipping = readShipping(rest);
      if (!shipping || shipping.rest) return { kind: "unknown" };
      if (shipping.shippingFee === null) return shipping.freeShippingThreshold ? { kind: "set_threshold", no, freeShippingThreshold: shipping.freeShippingThreshold } : { kind: "unknown" };
      const { shippingFee, freeShippingThreshold } = shipping;
      return { kind: "set_shipping", no, shippingFee, freeShippingThreshold };
    }
    if (/품절|판매중지|그만팔/.test(rs)) return { kind: "sold_out", no };
    if (/다시찍|사진다시|캡처|캡쳐/.test(rs)) return { kind: "recapture", no };
    if (/이름/.test(rs)) {
      const name = tidy(rest.replace(/^.*?이름\s*(?:은|는|을|를)?\s*/, "").replace(/\s*(?:으로|로)\s*(?:(?:바꿔|변경|수정)(?:\s*해)?(?:\s*(?:줘요?|주세요))?)?$/, "")).slice(0, 80);
      if (name) return { kind: "rename", no, name };
      return { kind: "unknown" };
    }
    if (/재고/.test(rs)) {
      const m = /재고\s*(?:는|를|을)?\s*(.{1,12}?)\s*개/.exec(rest);
      const n = m ? parseCount(m[1]) : null;
      if (n !== null) return /추가|더|늘/.test(rs) ? { kind: "add_stock", no, amount: n } : { kind: "set_stock", no, stock: n };
    }
    if (/가격|값|원/.test(rs)) {
      // “원피스 사이즈”의 ‘이’를 2원으로 오인하지 않도록 금액 전체를 확인한다.
      // ‘가격이 만 원’의 ‘이’는 조사이고, ‘가격 이만 원’의 ‘이’는 숫자다.
      const amount = rest.replace(/^.*?(?:가격|값)(?:이(?=\s)|\s*(?:은|는|을|를))?[\s,:]*/, "")
        .replace(/\s*(?:으로|로)?\s*(?:(?:바꿔|변경|수정)(?:\s*해)?(?:\s*(?:줘요?|주세요))?)?$/, "");
      const m = new RegExp(`^([${NUM_CHARS}][${NUM_CHARS},.\\s]*?)(원)?$`).exec(amount);
      const price = m && (m[2] || /가격|값/.test(rs)) ? parseKoreanNumber(m[1]) : null;
      if (price !== null && price > 0) return { kind: "set_price", no, price };
    }
    if (/소개|보여|띄워/.test(rs) || rs === "") return { kind: "feature", no };
    return { kind: "unknown" };
  }

  const shipping = readShipping(text);
  if (!shipping) return { kind: "unknown" };
  const { rest: product, shippingFee, freeShippingThreshold } = shipping;
  const priceHit = findPrice(product);
  const stock = findStock(product);
  const wantsRegister = /등록|올려|추가/.test(s);
  if (priceHit || wantsRegister || shippingFee !== null || freeShippingThreshold !== null) {
    const name = cleanName((priceHit ? product.slice(0, priceHit.start) : product).replace(/재고.*$/, ""));
    if (!wantsRegister && (!name || /^(?:아니(?:야|요|오)?|아뇨|정정|수정)$/.test(name))) {
      return {
        kind: "fill",
        ...(priceHit && { price: priceHit.price }),
        ...(stock !== null && { stock }),
        ...(shippingFee !== null && { shippingFee }),
        ...(freeShippingThreshold !== null && { freeShippingThreshold }),
      };
    }
    return { kind: "register", name: name || null, price: priceHit?.price ?? null, stock, shippingFee, freeShippingThreshold };
  }
  if (stock !== null) return { kind: "fill", stock };
  return { kind: "unknown" };
}

/** AI 가 돌려준 JSON 을 명령으로 정리한다(숫자·길이를 다시 확인). 쓸 수 없으면 unknown */
export function normalizeAiCommand(obj: unknown, text = ""): VoiceCommand {
  // 배송비가 있는 명령은 실제 문장으로만 해석하고, 없는 값은 모델이 채울 수 없다.
  if (mentionsShipping(text)) return ruleParse(text);
  const o = (obj && typeof obj === "object" ? obj : {}) as Record<string, unknown>;
  const int = (v: unknown) => { const n = typeof v === "string" ? parseKoreanNumber(v) : typeof v === "number" ? Math.round(v) : null; return n !== null && Number.isFinite(n) && n >= 0 ? n : null; };
  const str = (v: unknown) => (typeof v === "string" ? tidy(v).slice(0, 80) : "");
  const no = int(o.no);
  const okNo = no !== null && no >= 1 && no <= 999;
  switch (o.intent) {
    case "register": return { kind: "register", name: str(o.name) || null, price: int(o.price) || null, stock: int(o.stock), shippingFee: null, freeShippingThreshold: null };
    // 확인은 실제 발화를 isVoiceConfirmation으로 검증하는 ruleParse에서만 생성한다.
    case "confirm": return { kind: "unknown" };
    case "retry": return { kind: "retry" };
    case "cancel_last": return { kind: "cancel_last" };
    case "set_price": { const p = int(o.price); return okNo && p ? { kind: "set_price", no: no!, price: p } : { kind: "unknown" }; }
    case "set_stock": { const n = int(o.stock); return okNo && n !== null ? { kind: "set_stock", no: no!, stock: n } : { kind: "unknown" }; }
    case "add_stock": { const n = int(o.amount ?? o.stock); return okNo && n ? { kind: "add_stock", no: no!, amount: n } : { kind: "unknown" }; }
    case "sold_out": return okNo ? { kind: "sold_out", no: no! } : { kind: "unknown" };
    case "rename": { const name = str(o.name); return okNo && name ? { kind: "rename", no: no!, name } : { kind: "unknown" }; }
    case "feature": return okNo ? { kind: "feature", no: no! } : { kind: "unknown" };
    case "recapture": return { kind: "recapture", no: okNo ? no! : null };
    default: return { kind: "unknown" };
  }
}

/** 등록하려는 상품에 빠진 것 — 화면이 되물을 때 쓴다 */
export function missingFields(c: VoiceDraft): VoiceField[] {
  const out: VoiceField[] = [];
  if (!c.name) out.push("name");
  if (!c.price || c.price <= 0) out.push("price");
  if (c.stock === null || c.stock < 1) out.push("stock");
  const badThreshold = c.freeShippingThreshold !== null && (!validThreshold(c.freeShippingThreshold) || c.shippingFee === 0);
  if (!validShippingFee(c.shippingFee) || badThreshold) out.push("shippingFee");
  return out;
}

const COUNT_UNIT = "개|장|벌|병|박스|상자|세트|켤레|봉지|봉|팩|권|통|캔|포|마리|자루|대";

/** “재고 수량을 말해 주세요.”에 “열”처럼 단위 없이 답해도 현재 질문 하나에만 반영한다. */
export function fillAnswer(field: VoiceField | undefined, answer: string): VoiceCommand {
  if (questionMark.test(answer) || isVoiceQuestionOrNegation(answer)) return { kind: "unknown" };
  const text = tidy(answer);
  if (field === "shippingFee") {
    if (/^\s*\.\d/.test(answer)) return { kind: "unknown" };
    const free = text.replace(/공짜/, "무료");
    // 받아쓰기가 한 구간에 같은 금액을 여러 번 돌려준 경우에만 하나로 합친다.
    const amounts = free.split(/원(?:이요|요|입니다)?[\s,.]*/);
    if (amounts.length >= 3 && amounts.pop() === "") {
      const values = amounts.map(a => a.replace(/^(?:배송비|택배비)(?:는|가)?\s*/, ""))
        .map(a => new RegExp("^" + MONEY + "$").test(a.trim()) ? parseKoreanNumber(a) : null);
      const fee = values[0];
      return validShippingFee(fee) && values.every(v => v === fee) ? { kind: "fill", shippingFee: fee } : { kind: "unknown" };
    }
    // “3천 원, 5만 원 이상 무료배송”의 앞 금액도 판매가가 아니라 배송비다.
    const [labeled, asked] = [free, "배송비 " + free].map((t) => {
      const c = ruleParse(t);
      return c.kind === "fill" && c.price === undefined && c.stock === undefined ? c : null;
    });
    const command = labeled?.shippingFee !== undefined ? labeled : asked ?? labeled;
    if (command) return command;
  } else if (field === "price") {
    const price = parseKoreanNumber(text.replace(/^(?:판매\s*가격|판매가|가격|값|금액)(?:은|는|이(?=\s))?\s*/, "").replace(/\s*(?:이요|이에요|예요|요|입니다)$/, ""));
    if (price && price > 0) return { kind: "fill", price };
  } else if (field === "stock") {
    // 숫자 전체를 먼저 읽어 “천이백오십 개”, “1,000개”의 뒷부분만 재고로 넣지 않는다.
    const count = text.replace(/^(?:재고\s*수량|재고|수량)(?:은|는|이(?=\s))?\s*/, "")
      .replace(new RegExp(`\\s*(?:${COUNT_UNIT})?\\s*(?:이요|이에요|예요|요|입니다|있어요?|있습니다)?$`), "");
    const stock = parseCount(count);
    if (stock && stock > 0 && stock <= 99_999) return { kind: "fill", stock };
  } else if (field === "name" && text && !mentionsShipping(text)) {
    if (/^(?:네|예|응|그래요?|확인|좋아요?|오케이|ok|맞아요?|맞습니다|등록)$/.test(squash(text))) return {kind:"unknown"};
    const name = spokenName(answer);
    // “귤”, “떡”처럼 한 글자인 상품도 있다. 망설이는 소리만 이름으로 받지 않는다.
    if (/[가-힣a-z0-9]/i.test(name) && !/^(?:[음어아오에그저자]|\d)$/.test(name)) return { kind: "fill", name };
  }
  return { kind: "unknown" };
}

/**
 * 지금 묻고 있는 항목에 맞춰 대답을 읽는다.
 *  - “3천 원”은 평소에는 가격, 배송비를 물은 직후에는 배송비다. 틀린 금액을 다른 항목으로 돌리지 않는다.
 *  - 상품명을 물었으면 “마스크 50개입”의 50을 재고로 읽지 않는다.
 *  - 상품명을 정한 뒤에는 “판매가는 2만 원”의 앞말로 이름을 바꾸지 않는다. “이름은 …”이라고 하면 바꾼다.
 */
export function resolveAnswer(
  field: VoiceField | undefined, text: string, command: VoiceCommand,
  defaults?: { shippingFee: number; freeShippingThreshold: number | null } | null,
): VoiceCommand {
  if (command.kind === "confirm" || command.kind === "retry") return command;
  const said = tidy(text.replace(/^[\s,]*아니(?:야|요)?[\s,]+/, ""));
  const threshold = /^무료\s*배송\s*기준(?:액|\s*금액)?(?:은|을|이)?\s*(.+?)\s*원(?:으로|이요|요)?(?:\s*(?:바꿔|해)\s*줘)?$/.exec(said);
  if (threshold && !isVoiceQuestionOrNegation(text)) {
    const value = parseKoreanNumber(threshold[1]);
    return validThreshold(value) ? { kind: "fill", freeShippingThreshold: value } : { kind: "unknown" };
  }
  if (/^무료\s*배송\s*기준(?:액)?\s*(?:없음|없애|삭제|해제)/.test(said) && !isVoiceQuestionOrNegation(text)) return { kind: "fill", freeShippingThreshold: null };
  if (NAME_LABEL.test(said) && !findPrice(said) && !/재고|수량/.test(said)) return fillAnswer("name", text.replace(/^[\s,]*아니(?:야|요)?[\s,]+/, ""));
  if (field === "name") {
    const onlyCount = command.kind === "fill" && command.name === undefined && command.price === undefined && command.shippingFee === undefined
      && command.freeShippingThreshold === undefined && !/재고|수량/.test(text);
    return command.kind === "unknown" || onlyCount ? fillAnswer("name", text) : command;
  }
  if (field === "shippingFee") {
    if (defaults && wantsDefaultShipping(text)) {
      const { shippingFee, freeShippingThreshold } = defaults;
      return { kind: "fill", shippingFee, freeShippingThreshold };
    }
    const answer = fillAnswer(field, text);
    if (answer.kind === "fill") return answer;
    if ((text.match(/원/g)?.length ?? 0) > 1 && !/이상|가격|판매가/.test(text)) return { kind: "unknown" };
    if (!mentionsShipping(text) && !/가격|값|재고|수량|상품명|등록|개/.test(text) && /원|무료|마이너스|\d|[천만억백십]/.test(text)) {
      return { kind: "unknown" };
    }
  }
  if (field === "stock") {
    const answer = fillAnswer(field, text);
    if (answer.kind === "fill") return answer;
  }
  if (field && command.kind === "register" && !(command.price && command.stock)) {
    const { price, stock, shippingFee, freeShippingThreshold } = command;
    if (price === null && stock === null && shippingFee === null && freeShippingThreshold === null) return { kind: "unknown" };
    return {
      kind: "fill",
      ...(price !== null && { price }), ...(stock !== null && { stock }),
      ...(shippingFee !== null && { shippingFee }), ...(freeShippingThreshold !== null && { freeShippingThreshold }),
    };
  }
  return command.kind === "unknown" ? fillAnswer(field, text) : command;
}

/** 가격이 이상해 보이면 안내 문구(등록은 막지 않고 한 번 더 보게 한다) */
export function priceWarning(price: number | null): string | null {
  if (!price) return null;
  if (price < VOICE_PRICE_MIN) return `가격이 ${price.toLocaleString("ko-KR")}원이에요. 맞는지 확인해 주세요.`;
  if (price > VOICE_PRICE_MAX) return `가격이 ${price.toLocaleString("ko-KR")}원이에요. 너무 큰 금액이 아닌지 확인해 주세요.`;
  return null;
}

/** 되묻기에 대한 답(fill)을 대기 중인 등록에 합친다 */
export function mergeFill(pending: VoiceDraft, next: VoiceCommand): VoiceDraft {
  if (next.kind !== "fill" && next.kind !== "register") return pending;
  let { shippingFee, freeShippingThreshold } = pending;
  if (next.shippingFee != null) {
    shippingFee = next.shippingFee;
    freeShippingThreshold = shippingFee === 0 ? null : next.freeShippingThreshold ?? freeShippingThreshold;
  } else if (next.kind === "fill" && next.freeShippingThreshold === null) {
    freeShippingThreshold = null;
  } else if (next.freeShippingThreshold != null) {
    freeShippingThreshold = next.freeShippingThreshold;
    if (shippingFee === 0) shippingFee = null;
  }
  return {
    name: next.name ?? pending.name,
    price: next.price ?? pending.price,
    stock: next.stock ?? pending.stock,
    shippingFee,
    freeShippingThreshold,
  };
}
