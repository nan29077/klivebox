/**
 * 평생번호 구매링크 — 순수 로직 (DB·외부 연동 없음).
 *
 * 시청자가 셀러의 평생번호로 "3번" 이라고 문자를 보내면
 * 3번 상품이 미리 담긴 주문서 링크를 문자로 회신한다.
 *
 *   링크 모양 :  /o/{셀러}/3        → 3번 상품 1개
 *               /o/{셀러}/3x2      → 3번 상품 2개
 *               /o/{셀러}/3x2-5    → 3번 2개 + 5번 1개
 *
 *   문자 요금이 글자 수로 갈리므로 구분자는 한 글자(x, -)만 쓴다.
 *   쉼표는 문자 앱이 링크 끝으로 오해하는 경우가 있어 쓰지 않는다.
 */

export interface MoLinkItem {
  /** 상품 번호 (SellerQuickProduct.linkNo) */
  no: number;
  /** 수량 (1 이상) */
  qty: number;
}

/** 한 링크에 담을 수 있는 최대 상품 종류 */
export const MO_LINK_MAX_ITEMS = 5;
/** 문자에서 읽어 줄 최대 수량 — 그 이상은 잘못 읽은 것으로 보고 1 로 둔다 */
export const MO_LINK_MAX_QTY = 99;

/* ───────────────── 링크 주소 ───────────────── */

/** 링크 경로 조각 — [{no:3,qty:2},{no:5,qty:1}] → "3x2-5" */
export function buildMoLinkSegment(items: MoLinkItem[]): string {
  return normalizeMoLinkItems(items)
    .map((it) => (it.qty > 1 ? `${it.no}x${it.qty}` : String(it.no)))
    .join("-");
}

/** 링크 경로 — /o/{slug}/3x2-5 */
export function buildMoLinkPath(slug: string, items: MoLinkItem[]): string {
  const seg = buildMoLinkSegment(items);
  return `/o/${encodeURIComponent(slug)}${seg ? `/${seg}` : ""}`;
}

/** "3x2-5" → [{no:3,qty:2},{no:5,qty:1}]. 이상한 조각은 버린다. */
export function parseMoLinkSegment(seg: string | null | undefined): MoLinkItem[] {
  const out: MoLinkItem[] = [];
  for (const part of String(seg ?? "").split(/[-_,]/)) {
    const m = part.trim().match(/^(\d{1,4})(?:x(\d{1,2}))?$/i);
    if (!m) continue;
    const no = Number(m[1]);
    const qty = m[2] ? Number(m[2]) : 1;
    if (no <= 0) continue;
    out.push({ no, qty: qty > 0 ? qty : 1 });
  }
  return normalizeMoLinkItems(out);
}

/** 같은 번호는 합치고, 수량 상한을 적용하고, 개수를 제한한다 */
export function normalizeMoLinkItems(items: MoLinkItem[]): MoLinkItem[] {
  const map = new Map<number, number>();
  for (const it of items) {
    const no = Math.trunc(Number(it?.no));
    const qty = Math.trunc(Number(it?.qty));
    if (!Number.isFinite(no) || no <= 0) continue;
    const q = Number.isFinite(qty) && qty > 0 ? Math.min(qty, MO_LINK_MAX_QTY) : 1;
    map.set(no, Math.min((map.get(no) ?? 0) + q, MO_LINK_MAX_QTY));
  }
  return [...map.entries()].slice(0, MO_LINK_MAX_ITEMS).map(([no, qty]) => ({ no, qty }));
}

/** DB 에 남길 번호 문자열 — "3" / "3,5" */
export function formatLinkNos(items: MoLinkItem[]): string {
  return items.map((it) => it.no).join(",");
}

/* ───────────────── 회신 문구 ───────────────── */

/**
 * 구매링크 회신 기본 문구.
 * 상품이 무엇인지 확인시키고 링크를 준다. 링크가 없으면 renderMoLinkTemplate 이 끝에 붙인다.
 */
export const DEFAULT_MO_LINK_TEMPLATE =
  "{{셀러명}}입니다. {{번호}}번 {{상품명}} 주문 링크입니다.\n{{구매링크}}";

export const MO_LINK_TEMPLATE_VARS = [
  { key: "{{구매링크}}", label: "구매링크", hint: "상품이 담긴 주문서를 여는 링크", isLink: true },
  { key: "{{번호}}", label: "상품 번호", hint: "시청자가 보낸 번호 (예: 3)", isLink: false },
  { key: "{{상품명}}", label: "상품명", hint: "번호에 해당하는 상품 이름", isLink: false },
  { key: "{{가격}}", label: "가격", hint: "상품 가격 합계 (예: 29,000원)", isLink: false },
  { key: "{{셀러명}}", label: "내 샵 이름", hint: "샵 이름으로 바뀜", isLink: false },
] as const;

export interface MoLinkRenderContext {
  shopName: string;
  /** 상품이 담긴 주문서 링크 (절대 주소) */
  linkUrl: string;
  /** "3" / "3, 5" */
  numbers: string;
  /** "블랙 티셔츠" / "블랙 티셔츠 2개, 모자" */
  productNames: string;
  /** "29,000원" */
  priceText: string;
}

/** 회신 문구 치환. 링크가 문구에 없으면 맨 끝에 붙인다. */
export function renderMoLinkTemplate(
  template: string | null | undefined,
  ctx: MoLinkRenderContext,
): string {
  const base = String(template ?? "").trim() || DEFAULT_MO_LINK_TEMPLATE;
  let text = base
    .replace(/\{\{\s*구매링크\s*\}\}/g, ctx.linkUrl ?? "")
    .replace(/\{\{\s*번호\s*\}\}/g, ctx.numbers ?? "")
    .replace(/\{\{\s*상품명\s*\}\}/g, ctx.productNames ?? "")
    .replace(/\{\{\s*가격\s*\}\}/g, ctx.priceText ?? "")
    .replace(/\{\{\s*셀러명\s*\}\}/g, ctx.shopName ?? "");
  if (ctx.linkUrl && !text.includes(ctx.linkUrl)) {
    text = `${text}\n${ctx.linkUrl}`;
  }
  return text.slice(0, 1000);
}

/** 문구용 상품 설명 — 상품명 + (수량이 2 이상이면) "N개" */
export function describeLinkProducts(
  items: { name: string; qty: number }[],
): string {
  return items.map((it) => (it.qty > 1 ? `${it.name} ${it.qty}개` : it.name)).join(", ");
}

export function wonText(n: number): string {
  return `${(Number(n) || 0).toLocaleString("ko-KR")}원`;
}

/* ───────────────── 문자 의도 읽기 (규칙 기반) ───────────────── */

/**
 * AI 없이 문자에서 상품 번호·수량을 읽어낸다.
 * AI 키가 없거나 호출이 실패했을 때의 대체 수단이며, 확실한 모양만 받아들인다.
 *
 *   "3"  "3번"  "3번이요"  "3번 2개"  "3번, 5번 주세요"  "3번 살게요"
 *
 * 질문("있나요", "얼마", "?")은 구매가 아니라고 본다.
 * available 에 없는 번호는 버린다 — 없는 번호로 링크를 보내면 빈 주문서가 열린다.
 */
export function parseLinkIntentByRegex(
  body: string,
  available: Set<number>,
): MoLinkItem[] {
  const text = String(body ?? "").trim();
  if (!text) return [];
  if (/[?？]|있나요|있어요\s*\?|얼마|언제|어떻게|뭐예요|뭔가요|인가요|맞나요/.test(text)) {
    return [];
  }

  const items: MoLinkItem[] = [];

  // 숫자만 있는 문자 — "3", "3 2" 는 3번 1개로 본다 (두 번째 숫자를 수량으로 넘겨짚지 않는다)
  if (/^\d{1,4}$/.test(text)) {
    const no = Number(text);
    if (available.has(no)) items.push({ no, qty: 1 });
    return items;
  }

  // "3번", "3번 2개", "3번x2", "3 번 2 개"
  const re = /(\d{1,4})\s*번(?:\s*(?:[xX×]\s*(\d{1,2})|(\d{1,2})\s*개))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const no = Number(m[1]);
    if (!available.has(no)) continue;
    const qty = Number(m[2] ?? m[3] ?? 1);
    items.push({ no, qty: qty > 0 ? qty : 1 });
  }
  return normalizeMoLinkItems(items);
}
