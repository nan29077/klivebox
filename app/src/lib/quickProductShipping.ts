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
export function freeShippingHint(plan: ShippingPlan): string | null {
  if (plan.remainForFree <= 0) return null;
  return `${plan.remainForFree.toLocaleString("ko-KR")}원 더 담으면 배송비가 무료예요`;
}

/* ────────────────────────────────────────────────────────────
   같은 방송 안에서 배송비를 한 번만 받기

   같은 사람이 방송 중에 주문서를 두 번 쓰면, 어차피 한 상자로 나가는데
   배송비를 두 번 받게 된다. 그래서 '아직 발송 전인 같은 방송 주문서들' 을
   하나의 묶음으로 보고 이렇게 계산한다.

     묶음이 내야 할 배송비 = 묶음 전체 상품으로 다시 계산한 배송비
                             (함께 보냄은 가장 비싼 것 한 번, 무료 조건도 묶음 기준)
     이번 주문서가 낼 배송비 = 묶음이 내야 할 배송비 − 앞에서 이미 낸 배송비

   결과가 음수면 돌려줘야 한다는 뜻이다. 앞 주문서는 이미 결제가 끝나
   되돌리기 어려우므로, 이번 주문서 청구액에서 빼 주는 방식으로 돌려준다.
   이번 주문서 금액보다 돌려줄 돈이 크면 0원까지만 깎고 남는 금액은 버린다
   (이월하면 '남은 잔액' 이라는 개념이 생겨 셀러도 구매자도 헷갈린다).
   ──────────────────────────────────────────────────────────── */

/** 묶음에 들어가는, 이미 만들어져 있는 주문서 하나 */
export interface BundledOrder {
  /** 그 주문서에 담겼던 상품들 */
  items: ShippingItem[];
  /** 그때 청구한 배송비 */
  shippingFee?: number | null;
  /** 그때 깎아 준 배송비 */
  shippingAdjust?: number | null;
}

export interface BundlePlan {
  /** 이번 주문서의 상품금액 */
  productAmount: number;
  /** 이번 주문서에 청구할 배송비 */
  shippingFee: number;
  /** 이번 주문서에서 깎아 줄 금액(양수) */
  shippingAdjust: number;
  /** 이번 주문서 청구 총액 */
  total: number;
  /** 묶음 전체가 내야 할 배송비 */
  bundleShippingFee: number;
  /** 앞 주문서들이 이미 낸 배송비 */
  alreadyPaid: number;
  /** 돌려줄 돈이 남아서 버린 금액 */
  discarded: number;
  /** 묶음 기준으로 무료 조건을 채웠는가 */
  freeApplied: boolean;
  /** 묶음에 앞 주문서가 있었는가 */
  bundled: boolean;
}

/** 숫자로 안전하게 읽기 */
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 이번 주문서의 배송비를 묶음 기준으로 계산한다.
 *
 * @param items     이번 주문서에 담은 상품
 * @param previous  같은 묶음의 앞 주문서들 (없으면 빈 배열)
 * @param opts      셀러의 조건부 무료 기준액
 */
export function planBundleShipping(
  items: ShippingItem[],
  previous: BundledOrder[],
  opts: { freeShippingThreshold?: number | null } = {},
): BundlePlan {
  const mine = Array.isArray(items) ? items : [];
  const prev = Array.isArray(previous) ? previous : [];

  const own = planShipping(mine, opts);

  // 앞 주문서가 없으면 지금까지와 똑같이 계산한다.
  if (prev.length === 0) {
    return {
      productAmount: own.productAmount,
      shippingFee: own.shippingFee,
      shippingAdjust: 0,
      total: own.total,
      bundleShippingFee: own.shippingFee,
      alreadyPaid: 0,
      discarded: 0,
      freeApplied: own.freeApplied,
      bundled: false,
    };
  }

  // 묶음 전체를 한 주문서처럼 놓고 다시 계산한다.
  const bundleItems: ShippingItem[] = [
    ...prev.flatMap((o) => (Array.isArray(o.items) ? o.items : [])),
    ...mine,
  ];
  const bundle = planShipping(bundleItems, opts);

  // 앞 주문서들이 실제로 낸 배송비 (돌려준 금액은 뺀다).
  // ★ 주문서 하나씩 0 으로 자르면 안 된다. 돌려준 금액은 배송비가 0 인 주문서에
  //   기록되므로(그 주문서는 배송비를 안 냈다), 한 건씩 자르면 환급분이 통째로
  //   사라져 같은 배송비를 두 번 돌려주게 된다. 묶음 전체를 더한 뒤 한 번만 자른다.
  const paidSum = prev.reduce((sum, o) => sum + num(o.shippingFee), 0);
  const refundedSum = prev.reduce((sum, o) => sum + num(o.shippingAdjust), 0);
  const alreadyPaid = Math.max(0, paidSum - refundedSum);

  // 이번에 받을 배송비. 음수면 돌려줘야 한다는 뜻이다.
  const due = bundle.shippingFee - alreadyPaid;

  if (due >= 0) {
    return {
      productAmount: own.productAmount,
      shippingFee: due,
      shippingAdjust: 0,
      total: own.productAmount + due,
      bundleShippingFee: bundle.shippingFee,
      alreadyPaid,
      discarded: 0,
      freeApplied: bundle.freeApplied,
      bundled: true,
    };
  }

  // 돌려줄 금액. 이번 주문서 상품금액까지만 깎고(0원 밑으로 못 간다) 나머지는 버린다.
  const refund = -due;
  const adjust = Math.min(refund, own.productAmount);
  return {
    productAmount: own.productAmount,
    shippingFee: 0,
    shippingAdjust: adjust,
    total: Math.max(0, own.productAmount - adjust),
    bundleShippingFee: bundle.shippingFee,
    alreadyPaid,
    discarded: refund - adjust,
    freeApplied: bundle.freeApplied,
    bundled: true,
  };
}

/** 주문서 화면에 보여줄 조정 안내 — 깎아 준 게 없으면 null */
export function adjustText(plan: BundlePlan): string | null {
  if (plan.shippingAdjust <= 0) return null;
  return `이전 주문 배송비 조정 -${plan.shippingAdjust.toLocaleString("ko-KR")}원`;
}
