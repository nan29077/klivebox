// 취소·부분취소가 셀러 출금에 주는 영향 — 서버용 조회 래퍼.
// 계산 자체는 lib/cancelSettlementImpact.ts(순수 함수)에 있고, 여기서는
// 셀러 정산 요약(getSellerSettlementSummary)과 주문 정보를 모아 넘겨줄 뿐이다.
// prisma 를 쓰므로 route handler / 서버 컴포넌트에서만 사용한다.

import { prisma } from "@/lib/prisma";
import { getSellerSettlementSummary, getPlatformFees } from "@/lib/settlement";
import {
  cancelImpact,
  cancelImpactMessage,
  cardPartialCancelDeduct,
  productPartialCancelDeduct,
  type CancelImpact,
  type CancelLineState,
} from "@/lib/cancelSettlementImpact";

export type CancelImpactKind = "ORDER" | "SOCIAL";

export interface CancelImpactResult extends CancelImpact {
  sellerId: string;
  sellerName: string | null;
  /** 셀러용 안내 문구 (level=OK 면 빈 문자열) */
  sellerMessage: string;
  /** 관리자용 안내 문구 (level=OK 면 빈 문자열) */
  adminMessage: string;
}

/**
 * @param kind          ORDER(상품주문) | SOCIAL(카드 주문서)
 * @param id            주문 id
 * @param partialAmount 부분취소 금액 — 없으면 전액취소로 계산
 * @returns 주문이 없거나 셀러를 알 수 없으면 null
 */
export async function estimateCancelImpact(
  kind: CancelImpactKind,
  id: string,
  partialAmount?: number | null,
): Promise<CancelImpactResult | null> {
  let sellerId: string | null = null;
  let orderRate: number | null = null; // 주문 시점 셀러 수수료율 스냅샷(%)

  if (kind === "ORDER") {
    const o = await prisma.order.findUnique({
      where: { id },
      select: { sellerId: true, sellerFeeRateSnap: true },
    });
    if (!o) return null;
    sellerId = o.sellerId;
    orderRate = o.sellerFeeRateSnap != null ? Number(o.sellerFeeRateSnap) : null;
  } else {
    const so = await prisma.socialOrder.findUnique({
      where: { id },
      select: { sellerId: true, settlementRateSnapshot: true } as any,
    });
    if (!so) return null;
    sellerId = (so as any).sellerId ?? null;
    const snap = (so as any).settlementRateSnapshot;
    orderRate = snap != null ? Number(snap) : null;
  }
  if (!sellerId) return null;

  const [fees, profile] = await Promise.all([
    getPlatformFees(),
    prisma.sellerProfile.findUnique({
      where: { id: sellerId },
      select: { shopName: true, commissionRate: true },
    }),
  ]);
  // 부분환불 미리보기는 실제 정산과 같은 계산으로 낸다(2026-12-03 — K 라이브 박스와 같은 방식)
  const summary = await getSellerSettlementSummary(sellerId, fees,
    kind === "ORDER" && partialAmount && partialAmount > 0 ? { orderId: id, additionalRefund: Number(partialAmount) } : undefined,
  );
  const sellerRate =
    profile?.commissionRate != null ? Number(profile.commissionRate) : fees.sellerFeeRate;
  const rate = orderRate != null && Number.isFinite(orderRate) ? orderRate : sellerRate;

  const line = summary.orders.find((o) => o.orderId === id);
  const state: CancelLineState = !line || line.cancelPending
    ? "EXCLUDED"
    : line.available
      ? "AVAILABLE"
      : "SCHEDULED";

  let deduct = 0;
  if (line && state !== "EXCLUDED") {
    const amt = partialAmount != null ? Number(partialAmount) : NaN;
    if (Number.isFinite(amt) && amt > 0) {
      deduct =
        kind === "SOCIAL"
          ? cardPartialCancelDeduct(line.grossAmount, amt, rate)
          : (line.projectedPartialDeduction ?? productPartialCancelDeduct(amt, rate));
      deduct = Math.min(deduct, line.settlementAmount);
    } else {
      deduct = line.settlementAmount;
    }
  }

  const r = cancelImpact(summary, deduct, state);
  const sellerName = profile?.shopName ?? null;
  return {
    ...r,
    sellerId,
    sellerName,
    sellerMessage: cancelImpactMessage(r, "seller"),
    adminMessage: cancelImpactMessage(r, "admin", sellerName),
  };
}
