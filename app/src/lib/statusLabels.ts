/**
 * 화면에 보이는 상태 라벨·배지 색(tone)을 한 곳에 모은다.
 *
 * - 각 맵은 `{ [DB/API 상태값]: { label, tone } }` 형태. 상태값(키)은 DB·API 가 쓰는 문자열 그대로다.
 * - 화면에서는 `getXxxStatus(status)` 로 꺼내 `<StatusBadge {...getXxxStatus(s)} />` 처럼 쓴다.
 * - 맵에 없는 값은 `{ label: 원래 값, tone: "neutral" }` 로 보인다(빈 값이면 "-").
 *
 * tone 규칙: 성공·완료 = success, 대기 = pending, 진행 중 = info(라이브 방송 중만 live),
 *            실패·반려 = danger, 종료·취소 = neutral.
 *
 * 이 파일은 prisma·브라우저 API 를 쓰지 않는 순수 모듈이라 서버/클라이언트 어디서나 import 할 수 있다.
 */
import { SHIPPING_STATUS_OPTIONS, shippingStatusLabel } from "@/lib/shopOrderForm";
import { CANCEL_STATUS } from "@/lib/socialOrderCancel";

export type StatusTone = "success" | "pending" | "info" | "danger" | "neutral" | "live";

export interface StatusInfo {
  label: string;
  tone: StatusTone;
}

export type StatusMap = Readonly<Record<string, StatusInfo>>;

/** 맵에서 상태를 찾는다. 없으면 원래 값을 라벨로, tone 은 neutral. */
export function lookupStatus(map: StatusMap, status: string | null | undefined): StatusInfo {
  const key = status == null ? "" : String(status);
  if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  return { label: key || "-", tone: "neutral" };
}

/* ─── 상품 주문 (Order.status) ─────────────────────────────────────── */
export const ORDER_STATUS: StatusMap = {
  PENDING: { label: "결제 대기", tone: "pending" },
  PAID: { label: "결제 완료", tone: "success" },
  CONFIRMED: { label: "주문 확인", tone: "info" },
  SHIPPING: { label: "배송중", tone: "info" },
  DELIVERED: { label: "배송 완료", tone: "success" },
  CANCELLED: { label: "취소됨", tone: "neutral" },
  REFUND_REQUESTED: { label: "환불 요청", tone: "pending" },
  REFUNDED: { label: "환불 완료", tone: "neutral" },
};
export const getOrderStatus = (s: string | null | undefined) => lookupStatus(ORDER_STATUS, s);

/* ─── 상품 주문 배송 단계 (Order.deliveryStatus) ───────────────────── */
export const DELIVERY_STATUS: StatusMap = {
  PAYMENT_COMPLETED: { label: "결제 완료", tone: "success" },
  PREPARING: { label: "상품 준비중", tone: "info" },
  SHIPPED: { label: "배송 준비중", tone: "info" },
  DELIVERING: { label: "배송중", tone: "info" },
  DELIVERED: { label: "배송 완료", tone: "success" },
  CANCELLED: { label: "취소됨", tone: "neutral" },
  CANCEL_REQUESTED: { label: "취소 요청중", tone: "pending" },
  CANCEL_COMPLETED: { label: "취소 완료", tone: "neutral" },
};
export const getDeliveryStatus = (s: string | null | undefined) => lookupStatus(DELIVERY_STATUS, s);

/* ─── 상품 주문 전액취소 (Order.cancelStatus) ──────────────────────── */
export const ORDER_CANCEL_STATUS: StatusMap = {
  REQUESTED: { label: "취소 요청중", tone: "pending" },
  DEPOSIT_CONFIRMED: { label: "취소 요청중(입금 완료)", tone: "pending" },
  APPROVED: { label: "취소 승인됨", tone: "info" },
  COMPLETED: { label: "취소 완료", tone: "neutral" },
};
export const getOrderCancelStatus = (s: string | null | undefined) => lookupStatus(ORDER_CANCEL_STATUS, s);

/* ─── 대시보드 최근 주문 (lib/recentOrders RecentOrderState) ───────── */
export const RECENT_ORDER_STATE: StatusMap = {
  PAID: { label: "결제 완료", tone: "success" },
  CONFIRMED: { label: "주문 확인", tone: "info" },
  SHIPPING: { label: "배송중", tone: "info" },
  DELIVERED: { label: "배송 완료", tone: "success" },
  PARTIAL: { label: "부분취소", tone: "neutral" },
  CANCELLED: { label: "취소됨", tone: "neutral" },
};
export const getRecentOrderState = (s: string | null | undefined) => lookupStatus(RECENT_ORDER_STATE, s);

/* ─── 주문서 진행 단계 (SocialOrder.shippingStatus) ─────────────────
 * 라벨은 lib/shopOrderForm.ts 의 SHIPPING_STATUS_OPTIONS / shippingStatusLabel 을 그대로 쓴다.
 * 계좌 입금 주문서(isCard=false)는 '결제' 대신 '입금'(결제 완료 → 입금 완료).
 */
const SOCIAL_ORDER_TONE: Record<string, StatusTone> = {
  AWAITING_PAYMENT: "pending",
  PAID: "success",
  PENDING: "pending",
  PREPARING: "info",
  SHIPPING: "info",
  DELIVERED: "success",
};
export const SOCIAL_ORDER_STATUS: StatusMap = Object.fromEntries(
  SHIPPING_STATUS_OPTIONS.map((o) => [o.value, { label: o.label, tone: SOCIAL_ORDER_TONE[o.value] ?? "neutral" }]),
);
/** 주문서 진행 단계. 값이 비어 있으면 '결제 대기'(작성 직후 기본값)로 본다. */
export function getSocialOrderStatus(s: string | null | undefined, isCard: boolean = true): StatusInfo {
  const key = s == null || String(s).trim() === "" ? "AWAITING_PAYMENT" : String(s);
  if (!Object.prototype.hasOwnProperty.call(SOCIAL_ORDER_STATUS, key)) return { label: key, tone: "neutral" };
  return { label: shippingStatusLabel(key, isCard), tone: SOCIAL_ORDER_STATUS[key].tone };
}

/* ─── 주문서 취소 (SocialOrder.cancelStatus, lib/socialOrderCancel) ── */
export const SOCIAL_ORDER_CANCEL_STATUS: StatusMap = {
  [CANCEL_STATUS.REQUESTED]: { label: "취소 요청중", tone: "pending" },
  [CANCEL_STATUS.REJECTED]: { label: "취소 반려", tone: "danger" },
  [CANCEL_STATUS.COMPLETED]: { label: "취소됨", tone: "neutral" },
};
export const getSocialOrderCancelStatus = (s: string | null | undefined) =>
  lookupStatus(SOCIAL_ORDER_CANCEL_STATUS, s);

/* ─── 출금 요청 (PayoutRequest.status) ─────────────────────────────── */
export const PAYOUT_STATUS: StatusMap = {
  REQUESTED: { label: "요청됨", tone: "pending" },
  APPROVED: { label: "승인됨", tone: "info" },
  PAID: { label: "지급 완료", tone: "success" },
  REJECTED: { label: "반려", tone: "danger" },
  // DB enum 은 위 4개뿐이지만, 다른 값이 내려와도 '요청됨' 으로 잘못 보이지 않게 둔다
  PENDING: { label: "처리 중", tone: "info" },
  PROCESSING: { label: "처리 중", tone: "info" },
  COMPLETED: { label: "지급 완료", tone: "success" },
  CANCELLED: { label: "취소됨", tone: "neutral" },
};
export const getPayoutStatus = (s: string | null | undefined) => lookupStatus(PAYOUT_STATUS, s);

/* ─── 패키지 발주서 (PackagePurchaseOrder.status) ──────────────────── */
export const PACKAGE_ORDER_STATUS: StatusMap = {
  PENDING: { label: "발주 대기", tone: "pending" },
  CONFIRMED: { label: "발주 확인", tone: "info" },
  SHIPPED: { label: "배송중", tone: "info" },
  COMPLETED: { label: "완료", tone: "success" },
};
export const getPackageOrderStatus = (s: string | null | undefined) => lookupStatus(PACKAGE_ORDER_STATUS, s);

/* ─── 라이브 (LiveStream.status) ───────────────────────────────────── */
export const LIVE_STATUS: StatusMap = {
  SCHEDULED: { label: "예정", tone: "pending" },
  LIVE: { label: "방송 중", tone: "live" },
  ENDED: { label: "종료", tone: "neutral" },
  CANCELLED: { label: "취소됨", tone: "neutral" },
};
export const getLiveStatus = (s: string | null | undefined) => lookupStatus(LIVE_STATUS, s);

/* ─── 게임 (Game.status: IDLE | RUNNING | FINISHED) ────────────────── */
export const GAME_STATUS: StatusMap = {
  IDLE: { label: "대기", tone: "pending" },
  RUNNING: { label: "진행 중", tone: "info" },
  FINISHED: { label: "종료", tone: "neutral" },
};
export const getGameStatus = (s: string | null | undefined) => lookupStatus(GAME_STATUS, s);

/* ─── 콘텐츠 (셀러 콘텐츠 목록의 pending | published | draft) ──────── */
export const CONTENT_STATUS: StatusMap = {
  pending: { label: "승인 대기", tone: "pending" },
  published: { label: "공개", tone: "success" },
  draft: { label: "비공개", tone: "neutral" },
};
export const getContentStatus = (s: string | null | undefined) => lookupStatus(CONTENT_STATUS, s);

/* ─── 승인 (셀러·멘티 isApproved, SNS 구독 인증 VerificationStatus 등) ─ */
export const APPROVAL_STATUS: StatusMap = {
  PENDING: { label: "승인 대기", tone: "pending" },
  APPROVED: { label: "승인됨", tone: "success" },
  REJECTED: { label: "반려", tone: "danger" },
};
/** boolean(isApproved)도 받는다: true → 승인됨, false → 승인 대기 */
export function getApprovalStatus(s: string | boolean | null | undefined): StatusInfo {
  if (typeof s === "boolean") return APPROVAL_STATUS[s ? "APPROVED" : "PENDING"];
  return lookupStatus(APPROVAL_STATUS, s);
}
