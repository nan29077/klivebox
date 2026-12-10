// 셀러 승인 시각 기록 (2026-12-06, K 라이브 박스 핵심 지표 "신규 셀러 유입")
// - 승인 처리(isApproved=true)가 끝난 뒤 따로 호출한다. 승인 자체와 분리해, 이 기록이 실패해도 승인은 그대로 된다.
// - seller_profiles.approvedAt 칸이 아직 DB 에 없으면(SQL 실행 전) 조용히 넘어간다.
// - 이미 승인 시각이 있는 셀러(다시 승인)는 덮어쓰지 않는다 — 처음 승인된 시각을 지킨다.
import { prisma } from "@/lib/prisma";

export async function markSellerApproved(where: { id: string } | { userId: string }, at: Date = new Date()): Promise<void> {
  try {
    await (prisma as any).sellerProfile.updateMany({ where: { ...where, isApproved: true, approvedAt: null }, data: { approvedAt: at } });
  } catch (e) {
    console.error("[sellerApproval] 승인 시각 기록 실패(승인은 정상 처리됨):", (e as Error)?.message ?? e);
  }
}

/** 몰에서 가입한 인플루언서의 셀러 기능을 열었을 때(셀러 승인) — 이때가 K 라이브 박스 셀러로 승인된 시각이므로 덮어쓴다 */
export async function markSellerdaEnabled(userId: string, at: Date = new Date()): Promise<void> {
  try {
    await (prisma as any).sellerProfile.updateMany({ where: { userId, isApproved: true }, data: { approvedAt: at } });
  } catch (e) {
    console.error("[sellerApproval] 셀러 승인 시각 기록 실패(승인은 정상 처리됨):", (e as Error)?.message ?? e);
  }
}
