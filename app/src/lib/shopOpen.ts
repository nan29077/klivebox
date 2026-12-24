/**
 * 셀러샵이 지금 손님을 받아도 되는 상태인가.
 *
 * 승인 전이거나 본사가 계정을 정지한 셀러는 로그인조차 못 하므로, 주문을 받아도 처리할 사람이 없다.
 * 화면만 막으면 이미 열어 둔 화면·예전 링크로 주문이 들어오므로 주문 API 도 같은 기준을 쓴다.
 */
export function isShopOpen(seller: { isApproved: boolean; user: { isActive: boolean } }): boolean {
  return seller.isApproved && seller.user.isActive;
}

export const SHOP_CLOSED_MESSAGE = "지금은 주문을 받지 않는 셀러샵이에요. 잠시 후 다시 확인해 주세요.";

/** 문 닫은 샵을 미리 볼 수 있는 사람 — 셀러 본인·최고관리자. 손님이면 null. */
export function shopPreviewer(
  viewer: { id?: string; role?: string } | null | undefined,
  ownerUserId: string,
): "owner" | "admin" | null {
  if (viewer?.id && viewer.id === ownerUserId) return "owner";
  return viewer?.role === "SUPER_ADMIN" ? "admin" : null;
}
