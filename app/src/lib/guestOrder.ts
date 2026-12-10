import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";

// ── 비회원(게스트) 주문 접근 제어 ──
// 게스트 주문은 Order.userId 가 null 이고 Order.guestToken 이 발급되어 있다.
// 주문 생성 응답에서 httpOnly 쿠키(gorder_<orderId>)로 토큰을 내려주고,
// 이후 결제 준비·이탈 abort·상태 폴링·완료 페이지가 쿠키 값과 DB 토큰을 대조한다.
// (orderId 는 cuid 라 추측이 어렵지만, id 유출만으로 남의 주문을 조작할 수 없도록 토큰을 요구한다)

// 결제 완료 확인까지 커버하면 충분 — 이후 조회는 주문번호+연락처 조회 페이지를 쓴다.
const GUEST_ORDER_COOKIE_MAX_AGE = 60 * 60 * 24; // 24시간

export function generateGuestToken(): string {
  return randomBytes(24).toString("hex");
}

export function guestOrderCookieName(orderId: string): string {
  return `gorder_${orderId}`;
}

export function setGuestOrderCookie(res: NextResponse, orderId: string, token: string) {
  res.cookies.set(guestOrderCookieName(orderId), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GUEST_ORDER_COOKIE_MAX_AGE,
  });
}

/** 요청 쿠키의 게스트 토큰이 주문의 guestToken 과 일치하는지 확인 (게스트 주문 전용). */
export function verifyGuestOrderCookie(order: {
  id: string;
  userId: string | null;
  guestToken: string | null;
}): boolean {
  if (order.userId || !order.guestToken) return false;
  const cookie = cookies().get(guestOrderCookieName(order.id));
  return !!cookie && cookie.value === order.guestToken;
}

/**
 * 주문 소유자 판정 — 회원 주문은 세션 일치, 게스트 주문은 쿠키 토큰 일치.
 * 결제 준비/abort/상태 폴링 등 구매자 본인 확인이 필요한 곳에서 공통 사용.
 */
export function canAccessOrder(
  order: { id: string; userId: string | null; guestToken: string | null },
  sessionUserId: string | null | undefined,
): boolean {
  if (order.userId) return !!sessionUserId && order.userId === sessionUserId;
  return verifyGuestOrderCookie(order);
}
