import { prisma } from "@/lib/prisma";
import { releaseOrderStockInTx, voidPendingOrder } from "@/lib/orderStock";
import { partnerTablesReady } from "@/lib/partnerCommission";
import { restoreOrderCoupons } from "@/lib/orderCoupon";
import type { Prisma } from "@/generated/prisma";

// 주문관리 목록(셀러·브랜드·관리자)에 노출할 주문의 공통 필터.
// - PENDING(결제 진행 중·미결제) 제외
// - 결제 흔적이 전혀 없는 CANCELLED 제외: pgTid 가 없으면 PG 승인 이전에 이탈한
//   주문(결제창만 띄우고 닫음/중단)이므로 목록에 노출하지 않는다.
//   반대로 pgTid 가 있는 CANCELLED(실제 결제 후 취소·환불, 혹은 복구 대상)는 노출 유지.
export const VISIBLE_ORDER_FILTER: Prisma.OrderWhereInput = {
  status: { not: "PENDING" },
  NOT: { status: "CANCELLED", pgTid: null },
};

// 결제까지 이어지지 않고 방치된 PENDING 주문을 정리한다.
// 결제 구조상 주문은 결제 전에 PENDING 으로 먼저 생성되므로, 사용자가 결제창을
// 닫고 돌아오지 않으면(abort 미호출) PENDING 이 영구히 남는다. 이를 일정 시간 뒤
// 하드 삭제하여 "이탈 주문이 저장되지 않도록" 한다. 캠페인 카운터·커미션도 롤백.

// 결제 진행에 충분한 여유(결제창 체류·콜백 지연)를 둔 만료 기준.
const STALE_MINUTES = 30;

// 간편계좌(온기) 결제창을 열고 입금하지 않은 주문의 만료 기준(2026-12-08).
// 온기는 나중에 이체하는 방식이라 30분 기준으로는 지우지 않지만, 하루가 지나도 입금이 없으면
// 주문을 '결제 실패(취소)'로 바꾸고 묶여 있던 재고·쿠폰·커미션을 되돌린다.
// 주문 행은 지우지 않으므로, 그 뒤에 입금 통지가 오면 결제 기록에 '환불 확인 필요'로 남고 관리자에게 알림이 간다.
const ONGI_EXPIRE_HOURS = 24;

// 해외결제(알리페이·유니온페이) 결제창을 열고 결제하지 않은 주문의 만료 기준(2026-12-30).
// 결제창에서 바로 결제하는 방식이라 1시간이면 충분하다. 그 뒤에 승인 통지가 오면 최고관리자에게 환불하라고 알린다.
const ARON_EXPIRE_HOURS = 1;

// 정리 트랜잭션 도중 결제 콜백이 도착해 주문이 완료되었음을 알리는 내부 신호.
// 이 예외로 트랜잭션을 롤백하되, 상위에서는 '오류'가 아닌 '안전한 건너뜀'으로 처리한다.
class PaymentCompletedDuringCleanup extends Error {
  constructor(orderNumber: string) {
    super(`PAYMENT_COMPLETED_DURING_CLEANUP:${orderNumber}`);
    this.name = "PaymentCompletedDuringCleanup";
  }
}

/** 승인 전 대기 시간이 지난 방송 주문은 이력을 보존하면서 취소한다. */
export async function expireUnstartedLiveOrder(order: { id: string; createdAt: Date }) {
  if (Date.now() - order.createdAt.getTime() < STALE_MINUTES * 60_000) return false;
  // 승인 시작과 동시에 경합해도 voidPendingOrder의 조건부 갱신으로 한쪽만 성공한다.
  return await voidPendingOrder(order.id) === "VOIDED";
}

export async function cleanupStalePendingOrders(): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_MINUTES * 60 * 1000);

  const stale = await prisma.order.findMany({
    where: {
      status: "PENDING",
      paymentStatus: { not: "COMPLETED" }, // 결제 완료된 건은 절대 건드리지 않음
      paidAt: null,
      createdAt: { lt: cutoff },
      // 승인 요청 중이거나 외부 결제 결과가 불확실한 주문은 시간만으로 해제하지 않는다.
      pgProvider: null, pgTid: null,
    },
    include: { items: true, referralCommissions: true, middleAdminCommissions: true },
  });

  let deleted = 0;
  const partnerReady = stale.length > 0 ? await partnerTablesReady() : false;
  for (const order of stale) {
    try {
      // 방송 주문은 재시도 식별자를 보존해 지연 요청이 새 주문을 만들지 못하게 한다.
      if (order.liveStreamId) {
        if (await expireUnstartedLiveOrder(order)) deleted++;
        continue;
      }
      await prisma.$transaction(async (tx) => {
        // 선점 재고 복원 — 주문 생성 시 차감했던 일반상품·카탈로그 상품·옵션 재고를 되돌린다.
        // abort 라우트(api/orders/[id]/abort)와 동일한 로직. 이 복원이 없으면 결제 없이
        // 이탈한 주문의 차감 재고가 영구히 묶여 재고 1개짜리 상품이 "품절"로 굳는다.
        // (아래 조건부 deleteMany 가 0건이면 throw 되어 트랜잭션 전체가 롤백되므로,
        //  '그새 결제 완료된' 주문의 재고를 잘못 되돌리는 일은 없다.)
        await releaseOrderStockInTx(tx, order.items);

        // 추천 커미션 롤백 (PENDING 적립분 차감 후 삭제)
        for (const c of order.referralCommissions) {
          if (c.status === "PENDING") {
            await tx.sellerProfile
              .update({
                where: { id: c.sellerId },
                data: { totalReferralEarnings: { decrement: Number(c.commissionAmount) } },
              })
              .catch(() => {});
          }
          await tx.referralCommission.delete({ where: { id: c.id } }).catch(() => {});
        }

        // 파트너 마진 롤백 (PENDING 적립 레코드 삭제)
        for (const m of order.middleAdminCommissions) {
          await tx.middleAdminCommission.delete({ where: { id: m.id } }).catch(() => {});
        }

        // 총판 커미션 롤백 (PENDING 적립 레코드 삭제)
        if (partnerReady) {
          await (tx as any).partnerCommission.deleteMany({ where: { orderId: order.id, status: "PENDING" } });
        }

        // 멘토 커미션 롤백 (PENDING 적립 레코드 삭제)
        const mentorComms = await (prisma as any).mentorCommission.findMany({
          where: { orderId: order.id, status: "PENDING" },
          select: { id: true },
        }).catch(() => []);
        for (const mc of mentorComms) {
          await (tx as any).mentorCommission.delete({ where: { id: mc.id } }).catch(() => {});
        }

        // 주문 삭제 (OrderItem 은 onDelete: Cascade).
        // ── 레이스 가드 ──
        // findMany 스냅샷 이후 삭제 직전 사이에 결제 콜백(ONGI 간편계좌 등 비동기 입금)이
        // 도착해 이 주문이 PAID/COMPLETED 로 바뀌었을 수 있다. id 만으로 무조건 삭제하면
        // 방금 결제 완료된 주문까지 지워진다(실 사고 발생). 따라서 아직 '미결제 PENDING'
        // 인 경우에만 삭제되도록 조건부 삭제하고, 0건이면(=그새 결제 완료) throw 하여
        // 트랜잭션 전체(카운터·커미션 롤백 포함)를 원복한다.
        const del = await tx.order.deleteMany({
          where: {
            id: order.id,
            status: "PENDING",
            paymentStatus: { not: "COMPLETED" },
            paidAt: null, pgProvider: null, pgTid: null,
          },
        });
        if (del.count === 0) {
          throw new PaymentCompletedDuringCleanup(order.orderNumber);
        }
      });
      deleted++;
      // 방치 주문의 쿠폰도 다시 쓸 수 있게 돌린다(2026-12-03, 표가 없으면 건너뜀)
      await restoreOrderCoupons(order.id);
    } catch (e) {
      // 정리 도중 결제가 완료되어 안전하게 건너뛴 경우 — 오류가 아니므로 조용히 통과.
      if (e instanceof PaymentCompletedDuringCleanup) {
        continue;
      }
      // 한 건 실패가 전체를 막지 않도록 로깅 후 계속
      console.error(`[orderCleanup] PENDING 주문 정리 실패: ${order.orderNumber}`, e);
    }
  }

  deleted += await expireStaleOngiOrders();
  deleted += await expireOpenedOrders("aron", ARON_EXPIRE_HOURS, "해외결제");
  await import("@/lib/paymentReview").then((m) => m.notifyPaymentReviews()).catch((e) => console.error("[orderCleanup] 결제 확인 필요 알림 실패:", e));
  return deleted;
}

/** 간편계좌 결제창을 연 뒤 하루가 지나도 입금이 없는 주문을 결제 실패로 바꾸고 재고를 되돌린다. @returns 처리한 주문 수 */
export async function expireStaleOngiOrders(): Promise<number> {
  return expireOpenedOrders("ongi", ONGI_EXPIRE_HOURS, "간편계좌 입금");
}

async function expireOpenedOrders(provider: "ongi" | "aron", hours: number, label: string): Promise<number> {
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
  const stale = await prisma.order
    .findMany({
      where: {
        status: "PENDING",
        paymentStatus: "PENDING",
        paidAt: null,
        pgProvider: provider, pgTid: null,
        createdAt: { lt: cutoff },
      },
      select: { id: true, orderNumber: true },
      take: 200,
    })
    .catch(() => [] as { id: string; orderNumber: string }[]);
  let n = 0;
  for (const o of stale) {
    try {
      const r = await voidPendingOrder(o.id, { cancelReason: `${label} 기한(${hours}시간) 지남 — 자동 취소` }, provider);
      if (r === "VOIDED") n++;
    } catch (e) {
      console.error(`[orderCleanup] ${label} 미결제 주문 만료 실패: ${o.orderNumber}`, e);
    }
  }
  return n;
}
