/**
 * 셀러 주문서 목록 정렬.
 *
 * 예전에는 접수일 최신순으로 고정돼 있어 셀러가 바꿀 수 없었다.
 * "결제된 건부터 보고 싶다", "밀린 건부터 처리하고 싶다" 같은 요구를 위해
 * 정렬 기준을 고를 수 있게 한다.
 *
 * ★ 화면·엑셀·인쇄가 모두 이 함수를 거친다. 따로 정렬하면 보이는 것과
 *   내려받는 것의 순서가 달라진다.
 */

export const ORDER_SORT = {
  /** 주문서 작성(접수) 최신순 — 지금까지의 기본 동작 */
  CREATED_DESC: "CREATED_DESC",
  /** 주문서 작성(접수) 오래된순 — 밀린 주문부터 */
  CREATED_ASC: "CREATED_ASC",
  /** 결제(입금) 확인 최신순 — 방금 돈이 들어온 건부터 */
  PAID_DESC: "PAID_DESC",
  /** 결제(입금) 확인 오래된순 — 결제된 지 오래된 건부터 발송 */
  PAID_ASC: "PAID_ASC",
} as const;

export type OrderSort = (typeof ORDER_SORT)[keyof typeof ORDER_SORT];

/** 기본 정렬 — 예전과 똑같이 접수 최신순 */
export const DEFAULT_ORDER_SORT: OrderSort = ORDER_SORT.CREATED_DESC;

export const ORDER_SORT_OPTIONS = [
  { value: ORDER_SORT.CREATED_DESC, label: "주문완료 최신순" },
  { value: ORDER_SORT.CREATED_ASC, label: "주문완료 오래된순" },
  { value: ORDER_SORT.PAID_DESC, label: "결제완료 최신순" },
  { value: ORDER_SORT.PAID_ASC, label: "결제완료 오래된순" },
] as const;

const SORT_VALUES: string[] = Object.values(ORDER_SORT);

/** 저장·주소에서 읽어 온 값을 안전한 정렬로 바꾼다 */
export function normalizeOrderSort(v: unknown): OrderSort {
  const s = String(v ?? "").trim().toUpperCase();
  return (SORT_VALUES.includes(s) ? s : DEFAULT_ORDER_SORT) as OrderSort;
}

/** 화면에 보여줄 이름 */
export function orderSortLabel(v: unknown): string {
  const s = normalizeOrderSort(v);
  return ORDER_SORT_OPTIONS.find((o) => o.value === s)?.label ?? "주문완료 최신순";
}

/** 정렬에 필요한 최소 정보 */
export interface ShopOrderSortable {
  id?: string;
  createdAt?: string | Date | null;
  paidAt?: string | Date | null;
  paymentStatus?: string | null;
  status?: string | null;
}

/** 날짜를 숫자로. 없거나 이상하면 null */
function timeOf(v: unknown): number | null {
  if (!v) return null;
  const t = new Date(v as any).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * 결제(입금)가 확인된 건인가.
 * 옛 주문서는 입금 확인을 status="CONFIRMED" 로만 남겼으므로 둘 다 본다.
 */
export function isPaidForSort(o: ShopOrderSortable): boolean {
  return o.paymentStatus === "PAID" || o.status === "CONFIRMED";
}

/**
 * 목록 정렬.
 *
 * ★ 원본 배열을 건드리지 않는다(slice). 부모가 들고 있는 목록이 바뀌면
 *   다른 화면(모아보기·일괄입력)에서 엉뚱한 순서가 된다.
 *
 * ★ 결제완료순에서 아직 결제 안 된 건은 기준 날짜가 없다. 이런 건은
 *   방향과 상관없이 항상 맨 뒤로 보낸다. 앞에 섞이면 "결제된 건부터 보려고"
 *   고른 정렬이 무의미해진다.
 *
 * ★ 기준이 같으면 접수 최신순으로 한 번 더 정렬해 순서가 흔들리지 않게 한다.
 */
export function sortShopOrders<T extends ShopOrderSortable>(orders: T[], sort: unknown): T[] {
  const mode = normalizeOrderSort(sort);
  const list = Array.isArray(orders) ? orders.slice() : [];

  const createdOf = (o: T) => timeOf(o.createdAt) ?? 0;
  // 결제 확인 시각이 비어 있는 옛 결제완료 건은 접수일로 대신한다.
  const paidOf = (o: T): number | null => {
    if (!isPaidForSort(o)) return null;
    return timeOf(o.paidAt) ?? timeOf(o.createdAt);
  };

  return list.sort((a, b) => {
    if (mode === ORDER_SORT.CREATED_DESC) return createdOf(b) - createdOf(a);
    if (mode === ORDER_SORT.CREATED_ASC) return createdOf(a) - createdOf(b);

    const pa = paidOf(a);
    const pb = paidOf(b);
    // 결제 안 된 건은 언제나 뒤로
    if (pa === null && pb === null) return createdOf(b) - createdOf(a);
    if (pa === null) return 1;
    if (pb === null) return -1;

    const diff = mode === ORDER_SORT.PAID_DESC ? pb - pa : pa - pb;
    return diff !== 0 ? diff : createdOf(b) - createdOf(a);
  });
}
