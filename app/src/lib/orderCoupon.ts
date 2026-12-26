/**
 * 주문이 쓴 쿠폰 기록 · 되돌리기 (2026-12-03)
 *
 * 쿠폰은 주문을 만드는 순간 "사용함"으로 바뀐다. 그런데 결제 실패·결제창 이탈로 주문이 무효가 되면
 * 재고·수수료 기록은 되돌렸지만 쿠폰은 그대로 "사용함"으로 남아, 구매자가 다시 주문하면
 * 쿠폰이 조용히 빠진 금액으로 주문이 만들어졌다.
 *
 * 그래서 주문을 만들 때 어떤 쿠폰을 썼는지 order_coupon_uses 표에 남기고,
 * 결제 전에 무효가 된 주문(voidPendingOrder · 30분 방치 주문 정리)에서만 쿠폰을 다시 쓸 수 있게 돌린다.
 *  · 결제 완료 뒤 취소(환불)는 쿠폰을 돌리지 않는다(지금 규칙 그대로).
 *  · 주문 트랜잭션 안에서 실패하면 주문·쿠폰을 함께 롤백한다.
 *  · 되돌리기는 restoredAt 을 조건부로 먼저 채운 호출만 진행하므로 두 번 불러도 한 번만 돌린다.
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

export type OrderCouponUseInput = {
  orderId: string;
  userId: string;
  liveCouponId?: string | null;
  userCouponId?: string | null;
  userGameCouponId?: string | null;
  createdUserCoupon?: boolean;
};

/** 쿠폰 사용 기록도 주문과 함께 확정한다. */
export async function recordOrderCouponUse(input: OrderCouponUseInput, tx?: Prisma.TransactionClient): Promise<void> {
  if (!input.userCouponId && !input.userGameCouponId) return;
  try {
    await (tx ?? prisma).orderCouponUse.create({
      data: {
        orderId: input.orderId,
        userId: input.userId,
        liveCouponId: input.liveCouponId ?? null,
        userCouponId: input.userCouponId ?? null,
        userGameCouponId: input.userGameCouponId ?? null,
        createdUserCoupon: !!input.createdUserCoupon,
      },
    });
  } catch (e) {
    if (tx) throw e;
    console.error("[order-coupon] 쿠폰 사용 기록 실패", input.orderId, (e as Error)?.message);
  }
}

/**
 * 결제 전에 무효가 된 주문의 쿠폰을 다시 쓸 수 있게 돌린다.
 * @returns 실제로 돌린 쿠폰 수 (기록이 없거나 이미 돌렸으면 0)
 */
export async function restoreOrderCoupons(orderId: string, tx?: Prisma.TransactionClient): Promise<number> {
  const db = tx ?? prisma;
  try {
    const row = await db.orderCouponUse.findUnique({ where: { orderId } });
    if (!row || row.restoredAt) return 0;
    const claimed = await db.orderCouponUse.updateMany({
      where: { id: row.id, restoredAt: null },
      data: { restoredAt: new Date() },
    });
    if (claimed.count !== 1) return 0; // 다른 요청이 먼저 돌렸다
    let restored = 0;
    if (row.userCouponId) {
      const r = await db.userCoupon.updateMany({ where: { id: row.userCouponId, usedAt: { not: null } }, data: { usedAt: null } });
      restored += r.count;
    }
    if (row.userGameCouponId) {
      const r = await db.userGameCoupon.updateMany({ where: { id: row.userGameCouponId, usedAt: { not: null } }, data: { usedAt: null } });
      restored += r.count;
    }
    return restored;
  } catch (e) {
    if (tx) throw e;
    console.error("[order-coupon] 쿠폰 되돌리기 실패", orderId, (e as Error)?.message);
    return 0;
  }
}
