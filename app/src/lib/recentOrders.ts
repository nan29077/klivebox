// 대시보드 "최근 주문" — 일반 상품주문과 카드결제 주문서를 한 목록으로 합친다.
//
// 기준 (대시보드 주문 건수와 같다):
//  - 결제된 주문만 보인다. 결제 실패·미결제 주문, 결제 전 카드 주문서는 넣지 않는다.
//  - 결제 후 취소된 주문은 "취소" 배지로 보인다 (결제는 됐던 주문이므로).
//  - 계좌입금 주문서는 넣지 않는다.
//  - 금액은 부분취소를 뺀 실결제액, 시간은 결제 시각(없으면 주문 시각).
//
// prisma 를 쓰지 않는 순수 함수라 테스트에서 그대로 검사할 수 있다.

export type RecentOrderKind = "PRODUCT" | "CARD";
export type RecentOrderState = "PAID" | "PARTIAL" | "CANCELLED" | "SHIPPING" | "DELIVERED" | "CONFIRMED";

export interface RecentOrderItem {
  key: string;
  kind: RecentOrderKind;
  /** 원본 주문 id (상품주문: Order.id / 주문서: SocialOrder.id) — 눌렀을 때 그 주문으로 이동 */
  id?: string;
  title: string;          // 상품주문: 주문번호 / 주문서: 주문서 이름
  buyer: string;          // 구매자 이름
  shopName: string | null; // 어느 셀러샵의 주문인지
  amount: number;         // 실결제액 (부분취소 차감)
  state: RecentOrderState;
  at: Date;               // 정렬 기준 시각
  detail?: string;        // 셀러 화면용: 상품명 등 한 줄 설명
}

export const RECENT_STATE_BADGE: Record<RecentOrderState, { label: string; color: string }> = {
  PAID: { label: "결제완료", color: "bg-emerald-50 text-emerald-700" },
  CONFIRMED: { label: "확인", color: "bg-blue-50 text-blue-700" },
  SHIPPING: { label: "배송중", color: "bg-indigo-50 text-indigo-700" },
  DELIVERED: { label: "완료", color: "bg-green-50 text-green-700" },
  PARTIAL: { label: "부분취소", color: "bg-orange-50 text-orange-700" },
  CANCELLED: { label: "취소", color: "bg-red-50 text-red-700" },
};

const num = (v: unknown) => Math.round(Number(v) || 0);

// 결제가 실제로 된 상품주문인가 (결제 후 취소 포함)
export const PRODUCT_PAID_STATUSES = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;
export function isPaidProductOrder(o: { status: string; pgTid?: string | null; paidAt?: Date | null }): boolean {
  if ((PRODUCT_PAID_STATUSES as readonly string[]).includes(o.status)) return true;
  if (o.status === "CANCELLED" || o.status === "REFUNDED" || o.status === "REFUND_REQUESTED") return Boolean(o.pgTid || o.paidAt);
  return false;
}

export function productToRecent(o: {
  id: string; orderNumber: string; status: string;
  finalAmount: unknown; partialCancelAmount?: unknown;
  paidAt?: Date | null; createdAt: Date; pgTid?: string | null;
  buyerName?: string | null; shopName?: string | null;
}): RecentOrderItem | null {
  if (!isPaidProductOrder(o)) return null;
  const gross = num(o.finalAmount);
  const pc = num(o.partialCancelAmount);
  const cancelled = o.status === "CANCELLED" || o.status === "REFUNDED" || o.status === "REFUND_REQUESTED";
  const state: RecentOrderState = cancelled ? "CANCELLED"
    : pc > 0 ? "PARTIAL"
    : o.status === "SHIPPING" ? "SHIPPING"
    : o.status === "DELIVERED" ? "DELIVERED"
    : o.status === "CONFIRMED" ? "CONFIRMED"
    : "PAID";
  return {
    key: `o:${o.id}`, kind: "PRODUCT", id: o.id, title: o.orderNumber,
    buyer: o.buyerName || "비회원", shopName: o.shopName ?? null,
    amount: cancelled ? gross : Math.max(0, gross - pc),
    state, at: o.paidAt ?? o.createdAt,
  };
}

export function cardToRecent(o: {
  id: string; title?: string | null; name?: string | null; snsNickname?: string | null;
  amount: unknown; paymentAmount?: unknown; partialCancelledAmount?: unknown;
  paymentStatus?: string | null; cancelStatus?: string | null; orderType?: string | null;
  paidAt?: Date | null; createdAt?: Date | null; shopName?: string | null;
}): RecentOrderItem | null {
  if (o.orderType && o.orderType !== "CARD") return null; // 계좌입금 주문서 제외
  const cancelled = o.cancelStatus === "COMPLETED" || o.paymentStatus === "REFUNDED";
  // 결제된 적 없는 주문서는 넣지 않는다
  if (!o.paidAt || (o.paymentStatus !== "PAID" && !cancelled)) return null;
  const gross = num(o.amount ?? o.paymentAmount);
  const pc = num(o.partialCancelledAmount);
  const nick = String(o.snsNickname ?? "").trim();
  const name = String(o.name ?? "").trim();
  return {
    key: `s:${o.id}`, kind: "CARD", id: o.id, title: o.title || "카드 결제 주문서",
    buyer: nick && name && nick !== name ? `${nick}(${name})` : nick || name || "구매자",
    shopName: o.shopName ?? null,
    amount: cancelled ? gross : Math.max(0, gross - pc),
    state: cancelled ? "CANCELLED" : pc > 0 ? "PARTIAL" : "PAID",
    at: o.paidAt ?? o.createdAt ?? new Date(0),
  };
}

/**
 * 최근 주문 한 줄을 눌렀을 때 갈 주소 — 그 주문이 바로 보이게 한다.
 *  관리자: 카드 주문서 → 주문서 관리(그 1건만) / 상품주문 → 주문관리(주문번호 검색)
 *  셀러  : 카드 주문서 → 주문관리 카드 탭(주문서 이름 검색) / 상품주문 → 주문관리(주문번호 검색)
 */
export function recentOrderHref(item: RecentOrderItem, role: "admin" | "seller"): string {
  const enc = encodeURIComponent;
  if (role === "admin") {
    if (item.kind === "CARD") return item.id ? `/admin/social-orders?id=${enc(item.id)}` : "/admin/social-orders";
    return `/admin/orders?q=${enc(item.title)}`;
  }
  if (item.kind === "CARD") return `/seller/orders?tab=card&q=${enc(item.title)}`;
  return `/seller/orders?q=${enc(item.title)}`;
}

// 최신순으로 합쳐 limit 건만
export function mergeRecentOrders(lists: (RecentOrderItem | null)[][], limit: number): RecentOrderItem[] {
  return lists
    .flat()
    .filter((x): x is RecentOrderItem => Boolean(x))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || a.key.localeCompare(b.key))
    .slice(0, Math.max(0, limit));
}
