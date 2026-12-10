/**
 * 셀러 주문관리 — 주문서 목록 검색·필터.
 *
 * 화면(SellerOrdersTabs)에서 바로 쓰지만, 판정 규칙만 순수 함수로 떼어 두어
 * 단독으로 테스트할 수 있게 한다. 주문서가 쌓일수록 셀러가 특정 건을 찾는
 * 유일한 수단이라 조용히 어긋나면 안 된다.
 */

import {
  SHIPPING_STATUS_AWAITING,
  SHIPPING_STATUS_OPTIONS,
  SHIPPING_STATUS_PAID,
} from "@/lib/shopOrderForm";

export interface ShopOrderSearchable {
  id: string;
  title?: string | null;
  productName?: string | null;
  name?: string | null;
  depositorName?: string | null;
  phone?: string | null;
  address?: string | null;
  snsPlatform?: string | null;
  snsHandle?: string | null;
  snsNickname?: string | null;
  snsAccounts?: { platform: string; handle: string }[] | null;
  amount?: number | null;
  price?: number | null;
  paymentStatus?: string | null;
  shippingStatus?: string | null;
  cancelStatus?: string | null;
  status?: string | null;
  /** 셀러가 남긴 메모 — 검색으로 찾을 수 있어야 한다 */
  sellerMemo?: string | null;
  /** 품절주문대기 — 재고 마감 상태에서 접수만 된 건 (재고를 잡고 있지 않다) */
  isWaiting?: boolean | null;
  /** 주문서 접수 시각 — 기간 필터의 기준 */
  createdAt?: string | Date | null;
}

/* ───────────── 진행 상태 필터 (하나로 통합) ───────────── */

/**
 * 주문서는 아래 칸 중 '정확히 하나' 에만 속한다.
 *
 *   대기 → 결제 대기 → 결제 완료 → 배송 대기 → 배송 준비중 → 배송중 → 배송 완료
 *   (취소된 건은 어느 단계였든 '취소됨' 으로만 잡힌다)
 *
 * 예전에는 결제 필터와 배송 필터가 따로 있어 '결제 완료' 가 양쪽에 중복으로
 * 나왔다. 한 줄로 합쳐 셀러가 한 번만 고르게 한다.
 *
 * '대기' 는 재고가 마감된 상태에서 접수만 된 주문서다. 아직 재고를 잡고 있지 않아
 * 일반 결제 대기 건과 섞이면 안 되므로 별도 칸으로 둔다.
 */
export const ORDER_STATUS_CANCELLED = "CANCELLED";
export const ORDER_STATUS_WAITING = "WAITING";

/**
 * 진행 상태 — 주문서가 '정확히 한 칸' 에만 속한다.
 *
 * ★ 품절주문대기는 여기에 두지 않는다.
 *   그것은 단계가 아니라 성질이다 — 재고를 못 잡았다는 뜻이지, 결제 전인지
 *   후인지와는 다른 이야기다. 예전에는 한 칸으로 넣어 두어서 품절주문대기 건이
 *   '결제 대기' 칸에서 통째로 사라졌다. 셀러가 결제 대기를 걸러 보면 그 건들이
 *   보이지 않았다. 지금은 아래 '세부 조건' 으로 따로 빼서 진행 상태와 곱한다.
 */
export const ORDER_STATUS_FILTERS = [
  { value: "ALL", label: "전체" },
  ...SHIPPING_STATUS_OPTIONS.map((s) => ({ value: s.value as string, label: s.label as string })),
  { value: ORDER_STATUS_CANCELLED, label: "취소됨" },
] as const;

/** 재고 마감으로 대기 접수만 된 주문서인가 (취소·결제된 건은 대기가 아니다) */
export function isWaitingOrder(o: ShopOrderSearchable): boolean {
  if (o.isWaiting !== true) return false;
  return !isCancelledOrder(o) && !isPaidOrder(o);
}

export type OrderStatusFilter = string;

/** 취소 완료된 주문서인가 */
export function isCancelledOrder(o: ShopOrderSearchable): boolean {
  return o.cancelStatus === "COMPLETED";
}

/**
 * 돈이 실제로 들어온 주문서인가.
 * 목록 화면의 '결제완료' 배지와 같은 판정을 써야 배지와 필터가 어긋나지 않는다.
 */
export function isPaidOrder(o: ShopOrderSearchable): boolean {
  if (isCancelledOrder(o)) return false;
  return o.paymentStatus === "PAID" || o.status === "CONFIRMED";
}

/** 셀러가 결제 후에 직접 고르는 배송 단계들 */
const DELIVERY_STAGES: string[] = SHIPPING_STATUS_OPTIONS
  .map((s) => String(s.value))
  .filter((v) => v !== SHIPPING_STATUS_AWAITING && v !== SHIPPING_STATUS_PAID);

/**
 * 이 주문서가 지금 어느 칸에 속하는지 하나로 정한다.
 *
 * ★ 저장된 값을 그대로 믿지 않고 '결제 여부' 에서 끌어낸다.
 *
 *   결제 전에는 배송 단계에 있을 수 없다 — 이것이 유일하고 확실한 규칙이다.
 *   저장값은 배포 시점 차이·데이터 이관·수동 수정 등으로 얼마든지 어긋날 수 있어
 *   (실제로 배포 직전 접수분 13건이 '배송 대기' 로 저장된 적이 있다),
 *   화면·필터·상세가 모두 이 함수 하나만 보고 판단하게 한다.
 */
export function orderStatusOf(o: ShopOrderSearchable): string {
  if (isCancelledOrder(o)) return ORDER_STATUS_CANCELLED;

  // ★ 품절주문대기는 여기서 가리지 않는다.
  //   재고를 못 잡았을 뿐 '결제 대기' 인 것은 그대로다. 따로 표시·거르기 한다.

  // 아직 돈이 안 들어왔으면 저장값이 무엇이든 '결제(입금) 대기'
  if (!isPaidOrder(o)) return SHIPPING_STATUS_AWAITING;

  // 결제가 끝난 뒤에만 배송 단계를 인정한다
  const s = String(o.shippingStatus ?? "").trim();
  if (DELIVERY_STAGES.includes(s)) return s;
  return SHIPPING_STATUS_PAID;
}

/**
 * 셀러가 배송 단계를 고를 수 있는 상태인가.
 * 입금 확인 또는 카드 결제가 끝나야 배송 단계로 넘어갈 수 있다.
 */
export function canChooseDeliveryStage(o: ShopOrderSearchable): boolean {
  return !isCancelledOrder(o) && isPaidOrder(o);
}

export function matchesOrderStatusFilter(
  o: ShopOrderSearchable,
  filter: OrderStatusFilter,
): boolean {
  if (!filter || filter === "ALL") return true;
  return orderStatusOf(o) === filter;
}

/** 계좌 입금 주문서에서는 '결제' 대신 '입금' 이라고 부른다 */
export function orderStatusFilterLabel(label: string, isCard: boolean): string {
  return isCard ? label : label.replace("결제", "입금");
}

/* ───────────── 세부 조건 (진행 상태와 '그리고' 로 묶인다) ───────────── */

/** 화면에 쓰는 이름 — 그냥 '대기' 라고 하면 입금 대기와 헷갈린다 */
export const WAITING_LABEL = "품절주문대기";

/**
 * 품절주문대기 거르기 — 세 가지 상태.
 *
 * '보기' 만으로는 부족했다. 품절주문대기 건에도 금액이 들어가 있을 수 있어서,
 * '금액 입력됨' 으로 걸러 모아보기를 열면 재고가 없는 건이 인쇄물에 섞였다.
 * 모아보기는 포장·발송에 쓰는 화면이라 보낼 수 없는 건이 들어가면 안 된다.
 * 그래서 '빼고 보기' 를 따로 둔다.
 */
export const WAITING_FILTER_ANY = "ANY";
export const WAITING_FILTER_ONLY = "ONLY";
export const WAITING_FILTER_EXCLUDE = "EXCLUDE";
export type WaitingFilter =
  | typeof WAITING_FILTER_ANY
  | typeof WAITING_FILTER_ONLY
  | typeof WAITING_FILTER_EXCLUDE;

export const WAITING_FILTERS = [
  { value: WAITING_FILTER_ONLY, label: `${WAITING_LABEL}만` },
  { value: WAITING_FILTER_EXCLUDE, label: `${WAITING_LABEL} 제외` },
] as const;

export function matchesWaitingFilter(o: ShopOrderSearchable, filter: WaitingFilter): boolean {
  if (filter === WAITING_FILTER_ONLY) return isWaitingOrder(o);
  if (filter === WAITING_FILTER_EXCLUDE) return !isWaitingOrder(o);
  return true;
}

/** 셀러가 금액을 정했는가 — 0원이나 빈 값은 아직 안 정한 것으로 본다 */
export function hasAmountEntered(o: ShopOrderSearchable): boolean {
  const v = Number(o.amount);
  return Number.isFinite(v) && v > 0;
}

/** 셀러가 메모를 남겼는가 (목록에 아이콘으로 표시) */
export function hasSellerMemo(o: ShopOrderSearchable): boolean {
  return String(o.sellerMemo ?? "").trim().length > 0;
}

export const AMOUNT_FILTER_ANY = "ANY";
export const AMOUNT_FILTER_HAS = "HAS";
export const AMOUNT_FILTER_NONE = "NONE";
export type AmountFilter =
  | typeof AMOUNT_FILTER_ANY
  | typeof AMOUNT_FILTER_HAS
  | typeof AMOUNT_FILTER_NONE;

export const AMOUNT_FILTERS = [
  { value: AMOUNT_FILTER_HAS, label: "금액 입력됨" },
  { value: AMOUNT_FILTER_NONE, label: "금액 미입력" },
] as const;

export function matchesAmountFilter(o: ShopOrderSearchable, filter: AmountFilter): boolean {
  if (filter === AMOUNT_FILTER_HAS) return hasAmountEntered(o);
  if (filter === AMOUNT_FILTER_NONE) return !hasAmountEntered(o);
  return true;
}

/* ───────────── 텍스트 검색 ───────────── */

/** 검색 대상이 되는 모든 텍스트를 한 줄로 모은다 (소문자) */
export function orderSearchText(o: ShopOrderSearchable): string {
  const parts: (string | number | null | undefined)[] = [
    o.title,
    o.productName,
    o.name,
    o.depositorName,
    o.phone,
    o.address,
    o.snsPlatform,
    o.snsHandle,
    o.snsNickname,
    o.sellerMemo,
    o.amount,
    o.price,
  ];
  for (const a of o.snsAccounts ?? []) {
    parts.push(a?.platform, a?.handle);
  }
  return parts
    .filter((v) => v !== null && v !== undefined && v !== "")
    .map((v) => String(v))
    .join(" ")
    .toLowerCase();
}

/** 숫자만 남긴 값 — 010-1234-5678 을 '01012345678' 로도 찾을 수 있게 */
function digitsOnly(v: string): string {
  return v.replace(/[^0-9]/g, "");
}

/**
 * 글자 없이 숫자와 구분기호로만 이루어진 낱말인가.
 * 전화번호("010-1234-5678")·금액("187,000") 처럼 표기가 제각각인 값을
 * 숫자만 남겨 비교하기 위한 판정이다.
 */
const NUMERIC_TOKEN = /^[0-9\s.,\-()+]+$/;

/**
 * 검색어가 주문서와 맞는가.
 *
 * 공백으로 나눈 낱말이 '모두' 들어 있어야 한다(AND). "김영희 유튜브" 처럼
 * 두 조건을 한 번에 걸 수 있다. 낱말이 숫자로만 되어 있으면 하이픈·공백을
 * 지운 값과도 비교해 전화번호·금액을 자연스럽게 찾는다.
 */
export function matchesShopOrderQuery(o: ShopOrderSearchable, query: string): boolean {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;

  const text = orderSearchText(o);
  const numeric = digitsOnly(text);

  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => {
      if (text.includes(token)) return true;
      // 전화번호·금액은 하이픈/쉼표 표기가 저장값과 다를 수 있어 숫자만 남겨 비교한다
      if (!NUMERIC_TOKEN.test(token)) return false;
      const d = digitsOnly(token);
      return d.length > 0 && numeric.includes(d);
    });
}

/* ───────────── 기간 (접수일 기준) ───────────── */

/**
 * 주문서가 고른 기간 안에 접수됐는가. 주문관리 탭의 기간 필터와 같은 규칙이다.
 *
 * ★ "YYYY-MM-DD" 를 그대로 new Date() 에 넣으면 UTC 자정으로 읽혀
 *   한국 시간 오전 접수분이 전날로 밀린다. 시각을 붙여 '보는 사람의 하루' 로 자른다.
 *
 * 접수 시각을 알 수 없는 건은 기간을 걸었을 때 빠진다 — 언제 것인지 모르는 건을
 * 특정 기간 결과에 섞을 수 없다.
 */
export function matchesDateRange(
  o: ShopOrderSearchable,
  dateFrom?: string,
  dateTo?: string,
): boolean {
  if (!dateFrom && !dateTo) return true;
  const t = o.createdAt ? new Date(o.createdAt).getTime() : NaN;
  if (!Number.isFinite(t)) return false;
  if (dateFrom && t < new Date(`${dateFrom}T00:00:00`).getTime()) return false;
  if (dateTo && t > new Date(`${dateTo}T23:59:59.999`).getTime()) return false;
  return true;
}

/* ───────────── 합치기 ───────────── */

export interface ShopOrderFilterInput {
  query?: string;
  /** 진행 상태 한 칸 ("ALL" 이면 전체) */
  status?: OrderStatusFilter;
  /** 품절주문대기 — 전체 / 그것만 / 빼고 */
  waiting?: WaitingFilter;
  /** 금액 입력 여부 */
  amount?: AmountFilter;
  /** 접수일 기간 — "YYYY-MM-DD" (비우면 그쪽 끝은 제한 없음) */
  dateFrom?: string;
  dateTo?: string;
}

export function filterShopOrders<T extends ShopOrderSearchable>(
  orders: T[],
  input: ShopOrderFilterInput,
): T[] {
  const query = input.query ?? "";
  const status = input.status ?? "ALL";
  const waiting = input.waiting ?? WAITING_FILTER_ANY;
  const amount = input.amount ?? AMOUNT_FILTER_ANY;
  // 조건은 모두 '그리고' 로 묶인다 — 결제대기 + 품절주문대기 제외 + 금액 입력됨 처럼 겹쳐 걸 수 있다
  return orders.filter(
    (o) =>
      matchesOrderStatusFilter(o, status) &&
      matchesWaitingFilter(o, waiting) &&
      matchesAmountFilter(o, amount) &&
      matchesDateRange(o, input.dateFrom, input.dateTo) &&
      matchesShopOrderQuery(o, query),
  );
}

/** 필터가 하나라도 걸려 있는지 (안내 문구·초기화 버튼 노출용) */
export function hasActiveFilter(input: ShopOrderFilterInput): boolean {
  return (
    Boolean(String(input.query ?? "").trim()) ||
    (input.status ?? "ALL") !== "ALL" ||
    (input.waiting ?? WAITING_FILTER_ANY) !== WAITING_FILTER_ANY ||
    (input.amount ?? AMOUNT_FILTER_ANY) !== AMOUNT_FILTER_ANY ||
    Boolean(input.dateFrom) ||
    Boolean(input.dateTo)
  );
}
