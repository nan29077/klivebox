/**
 * 주문서 간편 상품 등록 공용 유틸.
 *
 * 셀러샵 주문서에서 "무엇을 샀는지" 를 남기는 방식은 셀러마다 다르다.
 *  - NONE  : 상품 입력 없음 (기존 주문서 그대로 — 예외 셀러)
 *  - TEXT  : 구매자가 닉네임 아래에 상품명을 직접 적는다 (일반 셀러 기본값)
 *  - QUICK : 셀러가 미리 등록해 둔 간편 상품을 드롭다운에서 고른다 (중복 선택 가능)
 *
 * QUICK 으로 고른 상품은 주문 시점의 이름·가격을 그대로 스냅샷(JSON)으로 남긴다.
 * 상품이 나중에 수정·삭제돼도 과거 주문서의 내용이 바뀌지 않아야 하기 때문이다.
 */

export const PRODUCT_INPUT_MODE = {
  NONE: "NONE",
  TEXT: "TEXT",
  QUICK: "QUICK",
} as const;
export type ProductInputMode = (typeof PRODUCT_INPUT_MODE)[keyof typeof PRODUCT_INPUT_MODE];

export const PRODUCT_INPUT_MODE_VALUES: string[] = Object.values(PRODUCT_INPUT_MODE);

/** 알 수 없는 값은 기본값(TEXT)으로 떨어뜨린다. */
export function normalizeProductInputMode(v: unknown): ProductInputMode {
  const s = String(v ?? "").toUpperCase();
  return (PRODUCT_INPUT_MODE_VALUES.includes(s) ? s : PRODUCT_INPUT_MODE.TEXT) as ProductInputMode;
}

/**
 * 화면에 그대로 쓰는 한국어 레이블·설명.
 *
 * 관리자 화면과 셀러 화면이 같은 말을 쓰도록 여기 한 곳에만 둔다.
 * 코드값(NONE/TEXT/QUICK)은 사용자에게 노출하지 않는다.
 */
export const PRODUCT_INPUT_MODE_OPTIONS = [
  {
    value: PRODUCT_INPUT_MODE.NONE,
    label: "상품명 미입력",
    desc: "구매자 주문서에 상품명 입력 칸이 표시되지 않습니다",
  },
  {
    value: PRODUCT_INPUT_MODE.TEXT,
    label: "상품명 직접 입력",
    desc: "구매자가 유튜브 닉네임 아래에 상품명을 직접 입력",
  },
  {
    value: PRODUCT_INPUT_MODE.QUICK,
    label: "간편 상품 선택",
    desc: "셀러가 등록한 상품을 구매자가 드롭다운으로 선택",
  },
] as const;

function modeOption(v: unknown) {
  const mode = normalizeProductInputMode(v);
  // normalizeProductInputMode 가 항상 셋 중 하나를 주므로 실제로는 undefined 가 될 수 없다.
  return PRODUCT_INPUT_MODE_OPTIONS.find((o) => o.value === mode) ?? PRODUCT_INPUT_MODE_OPTIONS[1];
}

/** 모드의 한국어 레이블 (예: "간편 상품 선택") */
export function productInputModeLabel(v: unknown): string {
  return modeOption(v).label;
}

/** 모드의 안내 설명 한 줄 */
export function productInputModeDesc(v: unknown): string {
  return modeOption(v).desc;
}

/* ───────────────── 간편 상품이 노출될 주문서 유형 ───────────────── */

export const QUICK_ORDER_TYPE = {
  ACCOUNT: "ACCOUNT",
  CARD: "CARD",
  ALL: "ALL",
} as const;
export type QuickOrderType = (typeof QUICK_ORDER_TYPE)[keyof typeof QUICK_ORDER_TYPE];

export const QUICK_ORDER_TYPE_VALUES: string[] = Object.values(QUICK_ORDER_TYPE);

/** 알 수 없는 값은 기본값(ALL = 두 주문서 모두)으로 떨어뜨린다. */
export function normalizeQuickOrderType(v: unknown): QuickOrderType {
  const s = String(v ?? "").toUpperCase();
  return (QUICK_ORDER_TYPE_VALUES.includes(s) ? s : QUICK_ORDER_TYPE.ALL) as QuickOrderType;
}

export const QUICK_ORDER_TYPE_OPTIONS = [
  { value: QUICK_ORDER_TYPE.ALL, label: "전체" },
  { value: QUICK_ORDER_TYPE.ACCOUNT, label: "계좌입금 주문서" },
  { value: QUICK_ORDER_TYPE.CARD, label: "카드결제 주문서" },
] as const;

export function quickOrderTypeLabel(v: unknown): string {
  const t = normalizeQuickOrderType(v);
  return QUICK_ORDER_TYPE_OPTIONS.find((o) => o.value === t)?.label ?? "전체";
}

/**
 * 이 간편 상품이 지금 작성 중인 주문서(계좌/카드)에 나와야 하는가.
 * ALL 로 등록된 상품은 두 주문서 모두에 나온다.
 */
export function quickProductMatchesOrderType(productOrderType: unknown, orderType: unknown): boolean {
  const p = normalizeQuickOrderType(productOrderType);
  if (p === QUICK_ORDER_TYPE.ALL) return true;
  const o = String(orderType ?? "").toUpperCase();
  return p === o;
}

/* ───────────────── 상품 옵션 타입 ───────────────── */

/** 옵션 값 항목 (예: "블랙", "+2,000원", 품절여부) */
export interface QuickProductOptionValue {
  label: string;
  /** 이 옵션 선택 시 기본 가격에 추가되는 금액. 0 이면 추가금 없음 */
  addPrice: number;
  soldOut: boolean;
}

/** 옵션 하나 (예: "색상" → ["블랙", "화이트"]) */
export interface QuickProductOption {
  name: string;
  values: QuickProductOptionValue[];
}

/** 옵션 JSON 파싱 — 형식이 어긋난 항목은 조용히 버린다 */
export function parseQuickProductOptions(value: unknown): QuickProductOption[] {
  let arr: unknown = value;
  if (typeof value === "string") {
    if (!value.trim()) return [];
    try {
      arr = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  // 같은 이름의 옵션이 두 개면 주문 검증(이름으로 매칭)이 항상 첫 옵션만 잡아
  // 두 번째 옵션 값을 고를 수 없거나 유료 옵션을 건너뛸 수 있다 → 이름 기준으로 첫 항목만 남긴다.
  const seenNames = new Set<string>();
  return arr
    .map((raw): QuickProductOption | null => {
      if (!raw || typeof raw !== "object") return null;
      const o = raw as Record<string, unknown>;
      const name = String(o.name ?? "").trim().slice(0, 50);
      if (!name) return null;
      if (seenNames.has(name)) return null;
      const valuesRaw = Array.isArray(o.values) ? o.values : [];
      const seenLabels = new Set<string>();
      const values: QuickProductOptionValue[] = valuesRaw
        .map((v: unknown): QuickProductOptionValue | null => {
          if (!v || typeof v !== "object") return null;
          const vv = v as Record<string, unknown>;
          const label = String(vv.label ?? "").trim();
          if (!label) return null;
          // 같은 옵션값(라벨)이 두 개면 라벨로 매칭하는 주문 검증이 첫 값만 잡는다 → 첫 값만 남긴다.
          if (seenLabels.has(label)) return null;
          seenLabels.add(label);
          return {
            label,
            addPrice: Math.round(Math.max(0, Number(vv.addPrice) || 0)),
            soldOut: vv.soldOut === true,
          };
        })
        .filter((v): v is QuickProductOptionValue => v !== null);
      if (values.length === 0) return null;
      seenNames.add(name);
      return { name, values };
    })
    .filter((v): v is QuickProductOption => v !== null)
    .slice(0, 5); // 최대 5개 옵션
}

/**
 * 셀러가 보낸 옵션 입력을 저장 전에 검사한다. 문제가 있으면 안내 문구, 없으면 null.
 * parseQuickProductOptions 는 중복을 조용히 버리므로, 저장 API 에서는 이 함수로 먼저 거절해
 * 셀러가 입력한 옵션이 말없이 사라지지 않게 한다.
 */
export function validateQuickProductOptionsInput(value: unknown): string | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return "옵션 형식이 올바르지 않습니다.";
  const names = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const name = String(o.name ?? "").trim().slice(0, 50);
    if (!name) continue;
    if (names.has(name)) return `옵션 이름 "${name}"이(가) 중복됩니다. 옵션 이름은 서로 달라야 합니다.`;
    names.add(name);
    const labels = new Set<string>();
    for (const v of Array.isArray(o.values) ? o.values : []) {
      if (!v || typeof v !== "object") continue;
      const label = String((v as Record<string, unknown>).label ?? "").trim();
      if (!label) continue;
      if (labels.has(label)) return `옵션 "${name}"의 값 "${label}"이(가) 중복됩니다.`;
      labels.add(label);
    }
  }
  return null;
}

/**
 * 셀러 화면에서 저장 버튼을 누르기 전 옵션 입력 검사. 문제가 있으면 안내 문구, 없으면 null.
 * (빈 이름·빈 값은 parseQuickProductOptions 가 조용히 버리므로 화면에서 먼저 막는다)
 */
export function validateOptionDraft(options: QuickProductOption[]): string | null {
  for (const opt of options) {
    if (!opt.name.trim()) return "옵션 이름을 입력해 주세요.";
    if (!opt.values || opt.values.length === 0) return "옵션값을 최소 1개 입력해 주세요.";
    for (const val of opt.values) {
      if (!val.label.trim()) return "옵션값 이름을 입력해 주세요.";
    }
    const labels = opt.values.map((v) => v.label.trim());
    if (new Set(labels).size !== labels.length) return "옵션값 이름이 중복됩니다.";
  }
  // 옵션 이름 중복 — 주문 검증이 이름으로 옵션을 찾으므로 같은 이름이 둘이면 두 번째 옵션을 고를 수 없다.
  const optionNames = options.map((o) => o.name.trim());
  if (new Set(optionNames).size !== optionNames.length) return "옵션 이름이 중복됩니다. 옵션 이름은 서로 달라야 합니다.";
  return null;
}

/** 구매자가 고른 옵션 하나 */
export interface SelectedOption {
  name: string;
  label: string;
}

/**
 * 구매자가 고른 옵션을 상품의 옵션(DB)과 맞춰 본다.
 * 옵션이 있는 상품은 옵션마다 정확히 한 번씩 골라야 하고, 품절 값은 고를 수 없다.
 * 추가금은 DB 값만 쓴다(클라이언트가 보낸 금액은 믿지 않는다).
 * 성공하면 옵션 순서대로 정리한 선택값·추가금 합계·주문 내역용 표기("색상: 블랙 / 사이즈: L")를 돌려준다.
 */
export function resolveSelectedOptions(
  dbOptions: QuickProductOption[],
  selected: unknown,
): { error: string } | { selected: SelectedOption[]; addPrice: number; label: string | null } {
  const req: SelectedOption[] = (Array.isArray(selected) ? selected : [])
    .filter((o): o is Record<string, unknown> => !!o && typeof o === "object")
    .map((o) => ({ name: String(o.name ?? ""), label: String(o.label ?? "") }));
  if (dbOptions.length === 0) {
    return { selected: [], addPrice: 0, label: null };
  }
  if (req.length !== dbOptions.length) return { error: "모든 옵션을 선택해 주세요." };
  if (new Set(req.map((o) => o.name)).size !== req.length) {
    return { error: "같은 옵션이 중복 선택되었습니다. 옵션을 다시 골라 주세요." };
  }
  const out: SelectedOption[] = [];
  let addPrice = 0;
  for (const dbOpt of dbOptions) {
    const r = req.find((o) => o.name === dbOpt.name);
    if (!r) return { error: `"${dbOpt.name}" 옵션을 선택해 주세요.` };
    const v = dbOpt.values.find((x) => x.label === r.label && !x.soldOut);
    if (!v) return { error: "품절되었거나 유효하지 않은 옵션입니다." };
    out.push({ name: dbOpt.name, label: v.label });
    addPrice += v.addPrice;
  }
  return { selected: out, addPrice, label: out.map((o) => `${o.name}: ${o.label}`).join(" / ") };
}

/* ───────────────── 주문서에 저장되는 선택 상품 스냅샷 ───────────────── */

export interface QuickProductItem {
  /** 선택 당시의 SellerQuickProduct.id (삭제됐을 수 있으므로 참조용) */
  id: string;
  name: string;
  price: number;
  quantity: number;
  /**
   * 주문 당시의 배송비. 상품이 나중에 바뀌어도 그때 얼마를 받았는지 남긴다.
   * ★ 옛 주문서에는 없으므로 선택 항목이다(없으면 0 으로 본다).
   * ★ 저장되는 값은 언제나 서버가 DB 에서 다시 읽어 넣는다 —
   *   구매자가 보낸 값은 믿지 않는다.
   */
  shippingFee?: number;
  /** 주문 당시 '따로 보냄' 상품이었는가 */
  shipSeparately?: boolean;
  /**
   * 구매자가 선택한 옵션 스냅샷 (배열, 다중 옵션 지원).
   * 옵션이 없는 상품이거나 선택하지 않은 경우 없다.
   * 기존 단일 selectedOption 은 파싱 시 배열로 래핑되어 이 필드에 들어간다.
   */
  selectedOptions?: {
    /** 옵션 이름 (예: "색상") */
    name: string;
    /** 선택한 값 (예: "블랙") */
    label: string;
    /** 옵션 추가금 (원) */
    addPrice: number;
  }[];
}

/** 상품 하나를 몇 개까지 담을 수 있는지 — 오타로 수백 개가 들어가는 것만 막는다. */
export const QUICK_ITEM_MAX_QUANTITY = 999;
/** 한 주문서에 담을 수 있는 서로 다른 상품 수 (선택 수 자체는 제한하지 않는다) */
export const QUICK_ITEM_MAX_LINES = 100;

/**
 * SocialOrder.quickProductItems(JSON TEXT) 파싱.
 * 형식이 어긋난 항목은 조용히 버린다 — 주문서 화면이 깨지면 안 된다.
 */
export function parseQuickProductItems(value: unknown): QuickProductItem[] {
  let arr: unknown = value;
  if (typeof value === "string") {
    if (!value.trim()) return [];
    try {
      arr = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((raw): QuickProductItem | null => {
      if (!raw || typeof raw !== "object") return null;
      const o = raw as Record<string, unknown>;
      const name = String(o.name ?? "").trim();
      if (!name) return null;
      const price = Number(o.price);
      const quantity = Number(o.quantity);
      const shippingFee = Number(o.shippingFee);
      // 선택 옵션 배열 — selectedOptions(새 형식) 또는 selectedOption(구 형식) 모두 처리.
      let selectedOptions: QuickProductItem["selectedOptions"] | undefined;
      if (Array.isArray(o.selectedOptions) && o.selectedOptions.length > 0) {
        // 새 형식: selectedOptions 배열
        const parsed = (o.selectedOptions as unknown[])
          .map((v): { name: string; label: string; addPrice: number } | null => {
            if (!v || typeof v !== "object") return null;
            const vv = v as Record<string, unknown>;
            const label = String(vv.label ?? "").trim();
            if (!label) return null;
            return {
              name: String(vv.name ?? "").trim(),
              label,
              addPrice: Math.round(Math.max(0, Number(vv.addPrice) || 0)),
            };
          })
          .filter((v): v is { name: string; label: string; addPrice: number } => v !== null);
        if (parsed.length > 0) selectedOptions = parsed;
      } else {
        // 구 형식: selectedOption 단일 객체 → 배열로 래핑
        const selOpt = o.selectedOption as Record<string, unknown> | null | undefined;
        if (selOpt && typeof selOpt === "object" && String(selOpt.label ?? "").trim()) {
          selectedOptions = [{
            name: String(selOpt.name ?? "").trim(),
            label: String(selOpt.label ?? "").trim(),
            addPrice: Math.round(Math.max(0, Number(selOpt.addPrice) || 0)),
          }];
        }
      }
      return {
        id: String(o.id ?? ""),
        name: name.slice(0, 191),
        price: Number.isFinite(price) && price >= 0 ? Math.round(price) : 0,
        quantity:
          Number.isFinite(quantity) && quantity > 0
            ? Math.min(Math.round(quantity), QUICK_ITEM_MAX_QUANTITY)
            : 1,
        // 배송비 정보는 있으면 살리고 없으면 넣지 않는다(옛 주문서 호환).
        ...(Number.isFinite(shippingFee) && shippingFee > 0
          ? { shippingFee: Math.round(shippingFee) }
          : {}),
        ...(o.shipSeparately === true ? { shipSeparately: true } : {}),
        ...(selectedOptions ? { selectedOptions } : {}),
      };
    })
    .filter((v): v is QuickProductItem => v !== null)
    .slice(0, QUICK_ITEM_MAX_LINES);
}

/** 선택 상품 합계 금액 */
export function sumQuickProductItems(items: QuickProductItem[]): number {
  return items.reduce((sum, it) => sum + it.price * it.quantity, 0);
}

/** 목록·인쇄용 한 줄 요약 — "블랙 티셔츠 x2 / 머그컵" */
export function formatQuickProductItems(items: QuickProductItem[]): string {
  if (!items.length) return "";
  return items.map((it) => (it.quantity > 1 ? `${it.name} x${it.quantity}` : it.name)).join(" / ");
}
