/**
 * 간편상품 배송비 · 구매수량 규칙.
 *
 * DB·화면에 의존하지 않는 순수 계산만 모아 둔다. 구매자 화면과 서버가
 * 같은 함수를 써야 "화면에 보인 금액"과 "실제로 청구된 금액"이 어긋나지 않는다.
 *
 * ── 배송비 규칙 ──────────────────────────────────────────────
 *   셀러 한 명에게 주문하므로 여러 셀러를 묶는 개념은 없다.
 *   한 주문서 안에서:
 *
 *     1) '따로 보냄' 상품 — 각자 배송비를 그대로 받는다.
 *        냉장·대형·산지직송처럼 반드시 별도로 나가는 것들이라
 *        조건부 무료 대상에서도 뺀다(3만원어치 샀다고 아이스박스 택배비를
 *        셀러가 떠안으면 손해가 크다).
 *
 *     2) '함께 보냄' 상품 — 한 상자에 담겨 한 번 나가므로
 *        그중 가장 비싼 배송비 한 번만 받는다.
 *        여기서 합산하면 "한 번에 왔는데 왜 배송비를 두 번 받나" 가 된다.
 *
 *     3) 조건부 무료 — 상품금액 합계가 셀러가 정한 기준액 이상이면
 *        (2) 의 배송비만 0 으로 만든다. (1) 은 그대로다.
 *
 *   배송비는 '상품 종류당' 한 번이지 수량만큼 곱하지 않는다.
 *   같은 상품 두 개는 한 상자에 들어가기 때문이다.
 */

/** 배송비 계산에 필요한 최소 정보 */
export interface ShippingItem {
  price: number;
  quantity: number;
  shippingFee?: number | null;
  shipSeparately?: boolean | null;
  /** 이 상품에만 적용할 무료배송 기준액. 값이 없으면(undefined) 계산할 때 넘긴 셀러 기준액을 쓴다 */
  freeShippingThreshold?: number | null;
}

export interface ShippingPlan {
  /** 상품금액 합계 (배송비 제외) */
  productAmount: number;
  /** '함께 보냄' 무리의 대표 배송비 — 조건부 무료 적용 전 값 */
  groupFee: number;
  /** '따로 보냄' 배송비 합계 — 조건부 무료 대상이 아니다 */
  separateFee: number;
  /** 실제로 청구하는 배송비 */
  shippingFee: number;
  /** 조건부 무료가 적용됐는가 */
  freeApplied: boolean;
  /** 셀러가 정한 무료 기준액. 없으면 null */
  threshold: number | null;
  /** 무료까지 얼마 남았는가. 이미 충족했거나 기준이 없으면 0 */
  remainForFree: number;
  /** 상품금액 + 배송비 */
  total: number;
}

/** 배송비로 넣을 수 있는 최대값 (오타로 억 단위가 들어가는 것만 막는다) */
export const SHIPPING_FEE_MAX = 999_999;
/** 조건부 무료배송을 적용할 주문 금액의 최댓값 */
export const FREE_SHIPPING_THRESHOLD_MAX = 99_999_999;
/** 1인 최대 구매수량으로 넣을 수 있는 최대값 */
export const MAX_QTY_LIMIT = 999;
/** 상품마다 따로 지정하지 않았을 때의 1인 최대 구매수량 */
export const DEFAULT_MAX_QTY = 1;

/** 배송비 입력값 정리 — 0 이상 정수만. 어긋나면 null(저장하지 않음) */
export function cleanShippingFee(v: unknown): number | null {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > SHIPPING_FEE_MAX) return null;
  return n;
}

/** 1인 최대 구매수량 정리 — 1 이상 정수만 */
export function cleanMaxQty(v: unknown): number | null {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 1 || n > MAX_QTY_LIMIT) return null;
  return n;
}

/**
 * 조건부 무료 기준액 정리.
 * 빈 값·0·음수는 모두 null(조건부 무료 없음) 로 본다 —
 * 0 을 그대로 두면 "0원 이상이면 무료" 가 되어 전부 공짜가 된다.
 */
export function cleanFreeShippingThreshold(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0 || n > FREE_SHIPPING_THRESHOLD_MAX) return null;
  return n;
}

/** 안전한 배송비 읽기 — 값이 없거나 이상하면 0 */
function feeOf(it: ShippingItem): number {
  const n = Number(it.shippingFee);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * 한 주문서의 배송비를 계산한다.
 *
 * 고른 상품이 하나도 없으면 전부 0 이다 — 상품을 안 고른 주문서에
 * 배송비만 붙는 일이 없어야 한다.
 */
export function planShipping(
  items: ShippingItem[],
  opts: { freeShippingThreshold?: number | null } = {},
): ShippingPlan {
  const list = Array.isArray(items) ? items : [];

  let productAmount = 0;
  let groupFee = 0;
  let separateFee = 0;

  for (const it of list) {
    const price = Number(it?.price);
    const qty = Number(it?.quantity);
    const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
    const safeQty = Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 0;
    productAmount += safePrice * safeQty;

    // 수량이 0 인 줄은 담기지 않은 것으로 보고 배송비도 세지 않는다.
    if (safeQty <= 0) continue;

    const fee = feeOf(it);
    if (fee <= 0) continue;
    if (it?.shipSeparately === true) separateFee += fee;
    else groupFee = Math.max(groupFee, fee);
  }

  const threshold = cleanFreeShippingThreshold(opts.freeShippingThreshold);
  // 받을 배송비가 없으면 '무료 적용' 이라고 말할 것도 없다.
  const freeApplied = threshold !== null && groupFee > 0 && productAmount >= threshold;
  const shippingFee = (freeApplied ? 0 : groupFee) + separateFee;
  const remainForFree =
    threshold !== null && groupFee > 0 && !freeApplied
      ? Math.max(0, threshold - productAmount)
      : 0;

  return {
    productAmount,
    groupFee,
    separateFee,
    shippingFee,
    freeApplied,
    threshold,
    remainForFree,
    total: productAmount + shippingFee,
  };
}

/** 수량 상한 판정에 필요한 상품 정보 */
export interface QtyCapSource {
  maxQty?: number | null;
  useStock?: boolean | null;
  stock?: number | null;
}

/**
 * 이 상품을 몇 개까지 담을 수 있는가.
 *
 * 셀러가 정한 1인 최대 구매수량과 남은 재고 중 작은 쪽이다.
 * 재고가 0(품절)이어도 1 은 돌려준다 — 대기 신청 대상이기 때문이다.
 * 실제 초과 판매 차단은 서버의 조건부 재고 차감이 맡고, 여기서는 화면 안내용이다.
 */
export function quantityCap(p: QtyCapSource | null | undefined): number {
  const raw = Math.round(Number(p?.maxQty));
  let cap = Number.isFinite(raw) && raw >= 1 ? Math.min(raw, MAX_QTY_LIMIT) : DEFAULT_MAX_QTY;
  if (p?.useStock === true) cap = Math.min(cap, Math.max(1, Number(p?.stock) || 0));
  return Math.max(1, cap);
}

/** 요청 수량을 상한 안으로 접는다 */
export function clampQuantity(qty: unknown, p: QtyCapSource | null | undefined): number {
  const n = Math.round(Number(qty));
  const safe = Number.isFinite(n) && n > 0 ? n : 1;
  return Math.min(safe, quantityCap(p));
}

/** 화면에 보여줄 배송비 문구 */
export function shippingText(plan: ShippingPlan): string {
  if (plan.shippingFee <= 0) {
    return plan.freeApplied ? "무료배송" : "배송비 없음";
  }
  return `${plan.shippingFee.toLocaleString("ko-KR")}원`;
}

/** "3,000원만 더 담으면 무료배송" — 기준액이 있고 아직 못 채웠을 때만 */
export function freeShippingHint(plan: { remainForFree: number }): string | null {
  if (plan.remainForFree <= 0) return null;
  return `${plan.remainForFree.toLocaleString("ko-KR")}원 더 담으면 배송비가 무료예요`;
}

/* ────────────────────────────────────────────────────────────
   나눠 결제해도 배송비는 처음 한 번만 (2026-12-26 규칙)

   같은 사람이 같은 셀러에게서 두 번 결제하면 어차피 함께 묶여 나간다.
   어떤 앞 주문을 한 묶음으로 볼지는 lib/shippingBundle.ts 가 정하고, 여기서는 금액만 계산한다.

     1) 앞에서 배송비를 이미 냈으면 이번 '함께 보냄' 배송비는 0원이다.
        3,000원을 냈고 이번 상품이 4,000원이어도 차액을 받지 않는다.
     2) 앞 주문과 합친 상품금액이 무료배송 기준을 넘으면 이번 배송비는 0원이고,
        앞에서 낸 배송비를 이번 결제 금액에서 뺀다.
     3) '따로 보냄' 상품은 상자가 따로 나가므로 위 두 규칙과 상관없이 각자 받는다.

   앞 주문은 이미 결제가 끝나 되돌리기 어려우므로 이번 청구액에서 빼 주는 방식으로 돌려준다.
   결제창은 0원 결제를 못 하므로 100원은 남기고, 다 빼지 못한 금액은 다음 주문에서 마저 빠진다.
   ──────────────────────────────────────────────────────────── */

/** 배송비를 빼 준 뒤에도 결제창에 남겨 둘 최소 금액 */
export const MIN_PAYABLE = 100;

/** 묶음에 들어가는, 이미 만들어져 있는 주문 하나 (셀러샵 주문서·일반 상품 주문 공용) */
export interface BundledOrder {
  /** 그 주문에 담겼던 상품들 */
  items: ShippingItem[];
  /** 그때 청구한 배송비 */
  shippingFee?: number | null;
  /** 그때 깎아 준 배송비 */
  shippingAdjust?: number | null;
  /** 부분취소로 돌려준 금액 — 무료배송 기준을 셀 때 상품금액에서 뺀다 */
  cancelledAmount?: number | null;
}

export interface BundlePlan {
  previousAmount: number;
  /** 이번 주문의 상품금액 */
  productAmount: number;
  /** 이번 주문에 청구할 배송비 */
  shippingFee: number;
  /** 이번 주문에서 빼 줄 앞 배송비(양수) */
  shippingAdjust: number;
  /** 이번 주문 청구 총액(할인 반영 뒤) */
  total: number;
  /** '따로 보냄' 상품 배송비 */
  separateFee: number;
  /** 앞 주문들이 이미 낸 '함께 보냄' 배송비 */
  alreadyPaid: number;
  /** 이번에 다 빼지 못해 남은 금액 */
  leftover: number;
  /** 합친 금액으로 무료배송 기준을 채웠는가 */
  freeApplied: boolean;
  /** 무료배송까지 남은 금액. 기준이 없거나 이미 배송비를 냈으면 0 */
  remainForFree: number;
  /** 앞 주문이 있었는가 */
  bundled: boolean;
}

/** 숫자로 안전하게 읽기 */
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** 무리의 배송비 — 기준액을 넘긴 상품은 0원으로 보고 그중 가장 비싼 것 한 번 */
function groupShipping(items: ShippingItem[], amount: number, fallback: number | null | undefined) {
  let fee = 0;
  let waived = false;
  let nextThreshold = 0;
  for (const it of items) {
    if (it?.shipSeparately === true || num(it?.quantity) <= 0) continue;
    const own = feeOf(it);
    if (own <= 0) continue;
    const threshold = cleanFreeShippingThreshold(it.freeShippingThreshold === undefined ? fallback : it.freeShippingThreshold);
    if (threshold !== null && amount >= threshold) waived = true;
    else {
      fee = Math.max(fee, own);
      nextThreshold = threshold === null ? Infinity : Math.max(nextThreshold, threshold);
    }
  }
  return { fee, waived, nextThreshold };
}

/**
 * 이번 주문의 배송비를 앞 주문과 묶어 계산한다. 화면과 서버가 같은 함수를 쓴다.
 *
 * @param items     이번 주문에 담은 상품
 * @param previous  같은 묶음의 앞 주문들 (없으면 빈 배열)
 * @param opts      셀러의 무료배송 기준액, 이번 주문의 할인액
 */
export function planBundleShipping(
  items: ShippingItem[],
  previous: BundledOrder[],
  opts: { freeShippingThreshold?: number | null; discount?: number } = {},
): BundlePlan {
  const mine = Array.isArray(items) ? items : [];
  const prev = Array.isArray(previous) ? previous : [];
  const own = planShipping(mine);

  let previousAmount = 0;
  let previousSeparate = 0;
  let paid = 0;
  for (const o of prev) {
    const part = planShipping(o.items);
    previousAmount += Math.max(0, part.productAmount - Math.max(0, num(o.cancelledAmount)));
    previousSeparate += part.separateFee;
    paid += num(o.shippingFee) - num(o.shippingAdjust);
  }
  // 빼 준 금액은 배송비가 0원인 주문에 적히므로, 한 건씩 자르지 않고 묶음을 다 더한 뒤 한 번만 0 으로 막는다.
  const alreadyPaid = Math.max(0, paid - previousSeparate);

  const amount = own.productAmount + previousAmount;
  const bundle = groupShipping([...prev.flatMap((o) => o.items), ...mine], amount, opts.freeShippingThreshold);
  const group = groupShipping(mine, amount, opts.freeShippingThreshold);
  const freeApplied = bundle.waived && bundle.fee === 0;

  const shippingFee = (alreadyPaid > 0 || freeApplied ? 0 : group.fee) + own.separateFee;
  const payable = Math.max(0, own.productAmount - Math.max(0, num(opts.discount)) + shippingFee);
  const refund = freeApplied ? alreadyPaid : 0;
  const shippingAdjust = Math.min(refund, Math.max(0, payable - MIN_PAYABLE));

  return {
    previousAmount,
    productAmount: own.productAmount,
    shippingFee,
    shippingAdjust,
    total: payable - shippingAdjust,
    separateFee: own.separateFee,
    alreadyPaid,
    leftover: refund - shippingAdjust,
    freeApplied,
    remainForFree: shippingFee > own.separateFee && Number.isFinite(group.nextThreshold) ? Math.max(0, group.nextThreshold - amount) : 0,
    bundled: prev.length > 0,
  };
}

const wonText = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** 앞서 낸 배송비를 빼고 결제할 때(결제 전 안내) / 결제가 끝난 뒤 안내 */
export function refundNotice(refund: number, total: number, done = false): string {
  return `앞 주문과 합쳐서 무료배송 기준을 넘어, 앞서 낸 배송비 ${wonText(refund)}을 빼고 ${wonText(total)}만 결제${done ? "됐어요" : "돼요"}.`;
}
/** 앞에서 배송비를 이미 냈을 때 안내 */
export const BUNDLED_NOTICE = "앞서 배송비를 결제하셔서 이번 주문은 함께 발송돼요.";

/** 결제 화면에 보여 줄 배송비 안내 — 앞 주문과 상관없으면 null */
export function bundleNotice(plan: BundlePlan): string | null {
  if (!plan.bundled) return null;
  if (plan.shippingAdjust > 0) return refundNotice(plan.shippingAdjust, plan.total);
  if (plan.alreadyPaid > 0) return BUNDLED_NOTICE;
  if (plan.freeApplied) return "앞 주문과 합쳐서 무료배송 기준을 넘어 배송비가 없어요.";
  return null;
}
