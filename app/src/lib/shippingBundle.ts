/**
 * 배송비 묶음 조회 — "같은 방송에서 여러 번 주문해도 배송비는 한 번"
 *
 * 어떤 주문서를 한 묶음으로 볼지는 사장님이 정하신 세 조건을 모두 만족해야 한다.
 *
 *   1) 같은 방송  — 주문 당시 진행 중이던 방송이 같아야 한다.
 *                   방송을 켜지 않고 받은 주문은 방송 값이 비어 있으므로,
 *                   그때는 방송 조건을 빼고 '같은 날' 만으로 본다.
 *   2) 같은 날    — 한국시간 기준 오늘 것만. 열어 두면 한 달 전 주문까지
 *                   끌려와 배송비가 계속 깎인다.
 *   3) 발송 전    — 이미 나간 상자의 배송비를 되돌릴 수는 없다.
 *
 * 여기에 더해 당연히 같은 구매자·같은 셀러여야 하고,
 * 취소된 주문서와 금액이 확정되지 않은 대기 주문서는 묶지 않는다.
 */

import { prisma } from "@/lib/prisma";
import { parseQuickProductItems } from "@/lib/quickProduct";
import type { BundledOrder } from "@/lib/quickProductShipping";

/** 아직 발송하지 않은 단계 — 이 상태의 주문서만 배송비를 되돌릴 수 있다 */
export const PRE_SHIP_STATUSES = ["AWAITING_PAYMENT", "PAID", "PENDING", "PREPARING"] as const;

/** 한국시간 기준 오늘 0시 */
export function startOfTodayKST(now: Date = new Date()): Date {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  kst.setUTCHours(0, 0, 0, 0);
  return new Date(kst.getTime() - 9 * 60 * 60 * 1000);
}

export interface BundleQuery {
  /** SellerProfile.id */
  sellerId: string;
  /** 주문서를 쓴 구매자 계정 */
  buyerUserId: string;
  /** 주문 당시 진행 중이던 방송. 없으면 '같은 날' 조건만 쓴다 */
  liveStreamId: string | null;
  /** 기준 시각 (검사에서 바꿔 넣는다) */
  now?: Date;
}

/**
 * 이번 주문서와 묶어야 할 앞 주문서들을 읽어 온다.
 *
 * 하나도 없으면 빈 배열이다 — 그러면 배송비는 지금까지와 똑같이 계산된다.
 */
export async function loadShippingBundle(q: BundleQuery): Promise<BundledOrder[]> {
  if (!q.sellerId || !q.buyerUserId) return [];

  const rows = await prisma.socialOrder.findMany({
    where: {
      sellerId: q.sellerId,
      buyerUserId: q.buyerUserId,
      createdAt: { gte: startOfTodayKST(q.now) },
      // 방송 중이면 그 방송 건만, 방송이 없으면 오늘 것 전체를 본다.
      ...(q.liveStreamId ? { liveStreamId: q.liveStreamId } : {}),
      // 아직 나가지 않은 주문서만.
      // ★ shippingStatus 가 비어 있는 옛 주문서도 발송 전으로 본다.
      //   { NOT: {...} } 로 쓰면 NULL 인 행이 통째로 빠지는 함정이 있다.
      OR: [{ shippingStatus: null }, { shippingStatus: { in: [...PRE_SHIP_STATUSES] } }],
      // 취소된 건은 묶지 않는다.
      AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }],
      // 금액이 확정되지 않은 대기 주문서는 묶지 않는다.
      isWaiting: false,
      // 간편상품이 담긴 주문서만 — 상품이 없으면 배송비도 없다.
      NOT: { quickProductItems: null },
    },
    orderBy: { createdAt: "asc" },
    select: {
      quickProductItems: true,
      shippingFee: true,
      shippingAdjust: true,
    },
    // 한 방송에서 수십 번 주문하는 경우는 없다. 혹시 몰라 상한만 둔다.
    take: 50,
  });

  return rows.map((r) => ({
    items: parseQuickProductItems(r.quickProductItems),
    shippingFee: r.shippingFee != null ? Number(r.shippingFee) : 0,
    shippingAdjust: r.shippingAdjust != null ? Number(r.shippingAdjust) : 0,
  }));
}
