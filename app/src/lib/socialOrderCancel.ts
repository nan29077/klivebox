/**
 * 셀러샵 주문서 취소 — 상태 정의와 공용 판정 로직.
 *
 * 계좌 입금 주문서: 실제 결제 연동이 없다. 셀러가 직접 환불 송금한 뒤
 *                   주문서를 취소로 기록한다. 관리자 승인 절차 없음.
 * 카드 결제 주문서: 실제 결제가 있다. 셀러가 요청 → 관리자가 승인 →
 *                   시드페이 취소 API 성공 시에만 취소 완료로 기록한다.
 */

export const CANCEL_STATUS = {
  /** 셀러가 취소를 요청함 (카드 전용) */
  REQUESTED: "REQUESTED",
  PROCESSING: "APPROVED",
  /** 관리자가 반려함 (카드 전용) */
  REJECTED: "REJECTED",
  /** 취소 완료 */
  COMPLETED: "COMPLETED",
} as const;

export type CancelStatus = (typeof CANCEL_STATUS)[keyof typeof CANCEL_STATUS];

export function cancelStatusLabel(v?: string | null): string {
  if (v === CANCEL_STATUS.REQUESTED) return "취소 요청중";
  if (v === CANCEL_STATUS.PROCESSING) return "환불 처리 중";
  if (v === CANCEL_STATUS.REJECTED) return "취소 반려됨";
  if (v === CANCEL_STATUS.COMPLETED) return "취소됨";
  return "";
}

/** 이미 취소가 끝난 주문서인가 */
export function isCancelled(cancelStatus?: string | null): boolean {
  return cancelStatus === CANCEL_STATUS.COMPLETED;
}

/** 취소 요청이 관리자 처리를 기다리는 중인가 */
export function isCancelPending(cancelStatus?: string | null): boolean {
  return cancelStatus === CANCEL_STATUS.REQUESTED;
}

/**
 * 계좌 입금 주문서를 셀러가 직접 취소할 수 있는가.
 * 입금 확인 전(무산)이든 후(환불 완료)든 가능하다. 이미 취소된 건만 막는다.
 */
export function canSellerCancelAccountOrder(order: {
  orderType?: string | null;
  cancelStatus?: string | null;
}): { ok: boolean; reason?: string } {
  if (String(order.orderType ?? "").toUpperCase() === "CARD") {
    return { ok: false, reason: "카드 결제 주문서는 관리자 승인이 필요합니다." };
  }
  if (isCancelled(order.cancelStatus)) {
    return { ok: false, reason: "이미 취소된 주문서입니다." };
  }
  return { ok: true };
}

/**
 * 카드 결제 주문서에 셀러가 취소를 요청할 수 있는가.
 * 결제가 완료된 건만 요청할 수 있다(결제 전이면 취소할 돈이 없다).
 */
export function canSellerRequestCardCancel(order: {
  orderType?: string | null;
  paymentStatus?: string | null;
  cancelStatus?: string | null;
}): { ok: boolean; reason?: string } {
  if (String(order.orderType ?? "").toUpperCase() !== "CARD") {
    return { ok: false, reason: "카드 결제 주문서만 취소 요청을 할 수 있습니다." };
  }
  if (order.paymentStatus !== "PAID") {
    return { ok: false, reason: "결제가 완료된 주문서만 취소 요청을 할 수 있습니다." };
  }
  if (isCancelled(order.cancelStatus)) {
    return { ok: false, reason: "이미 취소된 주문서입니다." };
  }
  if (isCancelPending(order.cancelStatus) || order.cancelStatus === CANCEL_STATUS.PROCESSING) {
    return { ok: false, reason: "이미 취소 요청이 접수되어 처리를 기다리고 있습니다." };
  }
  return { ok: true };
}

/** 관리자가 승인/반려할 수 있는 상태인가 */
export function canAdminProcessCancel(order: {
  orderType?: string | null;
  cancelStatus?: string | null;
}): { ok: boolean; reason?: string } {
  if (String(order.orderType ?? "").toUpperCase() !== "CARD") {
    return { ok: false, reason: "카드 결제 주문서만 승인·반려할 수 있습니다." };
  }
  if (!isCancelPending(order.cancelStatus)) {
    return { ok: false, reason: "취소 요청 상태인 주문서만 처리할 수 있습니다." };
  }
  return { ok: true };
}

/** 셀러가 요청을 철회할 수 있는가 (관리자 처리 전에만) */
export function canSellerWithdrawCancel(order: {
  cancelStatus?: string | null;
}): { ok: boolean; reason?: string } {
  if (!isCancelPending(order.cancelStatus)) {
    return { ok: false, reason: "취소 요청 상태에서만 철회할 수 있습니다." };
  }
  return { ok: true };
}
