/**
 * MO/MT 순수 로직 — DB·외부 연동에 의존하지 않는 부분만 모아 둔다.
 * (단독 테스트가 가능하도록 분리)
 */

/**
 * MT 문구를 셀러가 설정하지 않았을 때 쓰는 기본 문구.
 * 문자를 받은 사람이 바로 주문서를 쓸 수 있도록 주문서 링크를 기본으로 넣는다.
 */
export const DEFAULT_MT_TEMPLATE =
  "{{셀러명}}입니다. 문자 주셔서 감사합니다!\n아래에서 바로 주문서를 작성하실 수 있어요.\n{{주문서}}";

/**
 * 셀러가 문구에 쓸 수 있는 치환 변수.
 * key    — 문구에 들어가는 글자
 * label  — 버튼에 보이는 이름
 * hint   — 무엇으로 바뀌는지 한 줄 설명
 * isLink — 링크로 바뀌는 변수인지(자동 링크 붙임 판단에 쓴다)
 */
export const MT_TEMPLATE_VARS = [
  {
    key: "{{주문서}}",
    label: "주문서 바로가기",
    hint: "주문서를 바로 여는 링크",
    isLink: true,
  },
  {
    key: "{{셀러샵}}",
    label: "내 셀러샵",
    hint: "셀러샵 첫 화면 링크",
    isLink: true,
  },
  {
    key: "{{셀러명}}",
    label: "내 샵 이름",
    hint: "샵 이름으로 바뀜",
    isLink: false,
  },
] as const;

export interface MtRenderContext {
  /** 셀러샵 첫 화면 주소 */
  shopUrl: string;
  /** 주문서 바로가기 주소(짧은 주소) */
  orderUrl: string;
  /** 샵 이름 */
  shopName: string;
}

/**
 * MT 문구 치환.
 *
 * 링크가 하나도 들어가지 않았으면 맨 끝에 주문서 링크를 붙인다(유입이 목적).
 * ★ 예전에는 "셀러샵 링크가 없으면" 붙였는데, 그러면 {{주문서}} 만 쓴 문구에도
 *   셀러샵 링크가 덧붙어 링크가 두 개 나가고 문자 요금이 LMS 로 올라간다.
 *   그래서 "링크가 하나도 없을 때만" 으로 조건을 좁혔다.
 */
export function renderMtTemplate(
  template: string | null | undefined,
  ctx: MtRenderContext,
): string {
  const base = String(template ?? "").trim() || DEFAULT_MT_TEMPLATE;
  let text = base
    .replace(/\{\{\s*주문서\s*\}\}/g, ctx.orderUrl ?? "")
    .replace(/\{\{\s*셀러샵\s*\}\}/g, ctx.shopUrl ?? "")
    .replace(/\{\{\s*셀러명\s*\}\}/g, ctx.shopName ?? "");

  const hasLink =
    (!!ctx.orderUrl && text.includes(ctx.orderUrl)) ||
    (!!ctx.shopUrl && text.includes(ctx.shopUrl));

  const fallbackLink = ctx.orderUrl || ctx.shopUrl;
  if (!hasLink && fallbackLink) {
    text = `${text}\n${fallbackLink}`;
  }
  return text.slice(0, 1000);
}

/* ────────────────────────────────────────────────────────────
   문자 길이 계산 — 셀러 화면에서 "지금 SMS 인지 LMS 인지" 를 보여주기 위한 것
   ──────────────────────────────────────────────────────────── */

/** 단문(SMS) 최대 바이트. 넘으면 장문(LMS)으로 넘어가며 요금이 오른다. */
export const SMS_MAX_BYTES = 90;
/** 장문(LMS) 최대 바이트 */
export const LMS_MAX_BYTES = 2000;

/**
 * 국내 문자 규격(EUC-KR 기준) 바이트 수.
 * 한글·한자 등 ASCII 밖의 글자는 2바이트, 나머지는 1바이트로 센다.
 * 줄바꿈도 1바이트를 차지한다.
 */
export function smsByteLength(text: string | null | undefined): number {
  const s = String(text ?? "");
  let bytes = 0;
  for (const ch of s) {
    bytes += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  }
  return bytes;
}

export type SmsKind = "SMS" | "LMS" | "OVER";

/** 바이트 수로 문자 종류를 판정한다 */
export function smsKind(bytes: number): SmsKind {
  if (bytes <= SMS_MAX_BYTES) return "SMS";
  if (bytes <= LMS_MAX_BYTES) return "LMS";
  return "OVER";
}

export interface MtLengthInfo {
  bytes: number;
  kind: SmsKind;
  /** 현재 종류의 한도 */
  limit: number;
  /** 한도 대비 사용률 0~1 (초과분은 1 로 자른다) */
  ratio: number;
  /** SMS 를 유지하려면 몇 바이트 더 줄여야 하는지. SMS 면 0 */
  overSmsBy: number;
}

/** 미리보기 화면에 쓸 길이 정보 한 묶음 */
export function mtLengthInfo(text: string | null | undefined): MtLengthInfo {
  const bytes = smsByteLength(text);
  const kind = smsKind(bytes);
  const limit = kind === "SMS" ? SMS_MAX_BYTES : LMS_MAX_BYTES;
  return {
    bytes,
    kind,
    limit,
    ratio: Math.min(1, limit > 0 ? bytes / limit : 0),
    overSmsBy: Math.max(0, bytes - SMS_MAX_BYTES),
  };
}

/* ──────────────────────────────────────────────────────────── */

/** 금칙어 목록 파싱 — 줄바꿈 또는 쉼표 구분 */
export function parseBannedWords(raw: string | null | undefined): string[] {
  return String(raw ?? "")
    .split(/[\n,]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
}

/** 본문에 금칙어가 있으면 그 단어를 돌려준다 */
export function findBannedWord(body: string, banned: string[]): string | null {
  const text = String(body ?? "").toLowerCase();
  for (const w of banned) {
    if (w && text.includes(w)) return w;
  }
  return null;
}

/** 한국시간 기준 오늘 0시 (MT 하루 1회 제한의 기준점) */
export function startOfTodayKST(now: Date = new Date()): Date {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  kst.setUTCHours(0, 0, 0, 0);
  return new Date(kst.getTime() - 9 * 60 * 60 * 1000);
}

/**
 * 전화번호 표시 형식 — 010-1234-5678
 *
 * ★ 노출 정책
 *   - 셀러 관리 화면(본인이 받은 문자)  → 전체 번호. 셀러가 응대해야 하므로.
 *   - 방송(유튜브 채팅 · 오버레이 채팅) → 끝 4자리만. 불특정 다수가 보는 곳이므로.
 *     (끝 4자리 처리는 moProvider.maskPhone 사용)
 */
export function formatPhone(raw: string | null | undefined): string {
  const d = String(raw ?? "").replace(/[^0-9]/g, "");
  if (!d) return "-";
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length > 4) return `${d.slice(0, d.length - 8 > 0 ? 4 : 3)}-${d.slice(-8, -4)}-${d.slice(-4)}`;
  return d;
}

/* ────────────────────────────────────────────────────────────
   1588 대표번호 + 셀러 고유번호 4자리
   ──────────────────────────────────────────────────────────── */

/**
 * 임시 대표번호 — 1588 대표번호가 확정되기 전까지 쓰는 값 (1588-1234).
 * 확정되면 서버 .env 의 MO_REPRESENTATIVE_NUMBER 한 줄만 바꾸면 된다(예: 15885678).
 * .env 값이 있으면 그 값이 우선한다.
 */
export const DEFAULT_MO_REPRESENTATIVE = "15881234";

/** 지금 쓰는 대표번호(숫자 8자리). 서버 코드에서 대표번호가 필요하면 반드시 이 함수를 쓴다. */
export function moRepresentative(): string {
  const env = String(process.env.MO_REPRESENTATIVE_NUMBER ?? "").replace(/[^0-9]/g, "");
  return env || DEFAULT_MO_REPRESENTATIVE;
}

/** 셀러 고유번호 자릿수 */
export const MO_CODE_LENGTH = 4;

/** 셀러 고유번호로 쓸 수 있는 값인지 (숫자 4자리) */
export function isValidMoCode(raw: unknown): boolean {
  return typeof raw === "string" && new RegExp(`^\\d{${MO_CODE_LENGTH}}$`).test(raw);
}

/**
 * 이미 쓰고 있는 코드를 피해서 새 코드를 뽑는다.
 * 0000 은 쓰지 않는다(미배정과 헷갈린다). 남는 코드가 없으면 null.
 */
export function nextAvailableMoCode(used: Iterable<string>): string | null {
  const taken = new Set<string>();
  for (const c of used) {
    const s = String(c ?? "").trim();
    if (s) taken.add(s.padStart(MO_CODE_LENGTH, "0"));
  }
  const max = 10 ** MO_CODE_LENGTH;
  for (let n = 1; n < max; n++) {
    const code = String(n).padStart(MO_CODE_LENGTH, "0");
    if (!taken.has(code)) return code;
  }
  return null;
}

/**
 * 화면에 보여줄 전체 수신번호.
 *   representative = "15881234", code = "0007"  →  "1588-1234-0007"
 * 대표번호가 아직 정해지지 않았으면 코드만 돌려준다.
 */
export function formatMoNumber(
  representative: string | null | undefined,
  code: string | null | undefined,
): string {
  const rep = String(representative ?? "").replace(/[^0-9]/g, "");
  const c = String(code ?? "").replace(/[^0-9]/g, "");
  if (!c) return "";
  if (rep.length === 8) return `${rep.slice(0, 4)}-${rep.slice(4)}-${c}`;
  if (!rep) return c;
  return `${rep}-${c}`;
}

/**
 * 수신한 번호에서 셀러 고유번호 4자리를 뽑는다.
 *
 * 인포뱅크가 어떤 모양으로 넘겨줄지 아직 확정되지 않아 두 경우를 모두 받는다.
 *   - 번호를 통째로 준 경우      : "158812340007" → "0007"
 *   - 코드를 따로 준 경우        : explicitCode 를 그대로 쓴다
 * 대표번호가 설정돼 있으면 그 번호로 시작하는지도 확인해 다른 회선 문자를 걸러낸다.
 */
export function extractMoCode(
  toNumber: string | null | undefined,
  opts: { representative?: string | null; explicitCode?: string | null } = {},
): string | null {
  const explicit = String(opts.explicitCode ?? "").replace(/[^0-9]/g, "");
  if (explicit.length === MO_CODE_LENGTH) return explicit;

  const digits = String(toNumber ?? "").replace(/[^0-9]/g, "");
  if (digits.length < MO_CODE_LENGTH) return null;

  const rep = String(opts.representative ?? "").replace(/[^0-9]/g, "");
  if (rep) {
    if (!digits.startsWith(rep)) return null;
    const rest = digits.slice(rep.length);
    return rest.length === MO_CODE_LENGTH ? rest : null;
  }

  return digits.slice(-MO_CODE_LENGTH);
}
