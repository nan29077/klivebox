/**
 * 취소(전액/부분) 승인 후 셀러 정산·출금 가능 금액에 실제로 반영됐는지 점검한다. (읽기 전용)
 *
 * 사용법 (app 폴더에서):
 *   npx tsx scripts/check-cancel-settlement.ts 천송이            ← 샵이름 일부
 *   npx tsx scripts/check-cancel-settlement.ts 천송이 2026-10-29 ← 기준일(기본: 오늘)
 */
import { prisma } from "@/lib/prisma";
import { getSellerSettlementSummary, getPlatformFees } from "@/lib/settlement";

const won = (n: unknown) => Math.round(Number(n ?? 0)).toLocaleString() + "원";

async function main() {
  const keyword = process.argv[2];
  if (!keyword) { console.log("샵이름(일부)을 넣어주세요. 예) npx tsx scripts/check-cancel-settlement.ts 천송이"); return; }
  const ymd = process.argv[3] ?? new Date().toISOString().slice(0, 10);
  const dayStart = new Date(`${ymd}T00:00:00+09:00`);
  const dayEnd = new Date(`${ymd}T23:59:59.999+09:00`);

  const sellers = await prisma.sellerProfile.findMany({
    where: { shopName: { contains: keyword } },
    select: { id: true, shopName: true, userId: true, commissionRate: true },
  });
  if (sellers.length === 0) { console.log(`"${keyword}" 를 포함한 샵이 없습니다.`); return; }

  const fees = await getPlatformFees();

  for (const s of sellers) {
    console.log(`\n==================== ${s.shopName} (sellerId=${s.id}) ====================`);

    // 1) 기준일에 취소/환불 처리된 일반 주문
    const orders = await (prisma.order.findMany as any)({
      where: {
        sellerId: s.id,
        OR: [
          { cancelApprovedAt: { gte: dayStart, lte: dayEnd } },
          { refundedAt: { gte: dayStart, lte: dayEnd } },
          { partialCancelledAt: { gte: dayStart, lte: dayEnd } },
          { cancelledAt: { gte: dayStart, lte: dayEnd } },
        ],
      },
      select: {
        id: true, orderNumber: true, status: true, paymentStatus: true, cancelStatus: true,
        cancelType: true, cancelFromSettlement: true, finalAmount: true, partialCancelAmount: true,
        cancelApprovedAt: true, refundedAt: true, partialCancelledAt: true, cancelledAt: true, pgAuthData: true,
      },
    });

    // 2) 기준일에 처리된 부분취소 요청
    const pcr = await prisma.partialCancelRequest.findMany({
      where: { sellerId: s.id, processedAt: { gte: dayStart, lte: dayEnd } },
      select: { id: true, orderId: true, socialOrderId: true, amount: true, status: true, processedAt: true },
    });

    // 3) 기준일에 취소된 셀러샵 주문서(카드)
    const socialOrders = await (prisma.socialOrder.findMany as any)({
      where: {
        sellerId: s.id,
        OR: [
          { cancelledAt: { gte: dayStart, lte: dayEnd } },
          { cancelApprovedAt: { gte: dayStart, lte: dayEnd } },
          { id: { in: pcr.map((p) => p.socialOrderId).filter(Boolean) as string[] } },
        ],
      },
      select: { id: true, title: true, orderType: true, amount: true, paymentStatus: true, cancelStatus: true, cancelAmount: true, partialCancelledAmount: true, cancelledAt: true },
    });

    // 4) 수기 조정 / 출금
    const manual = await (prisma as any).manualSettlement.findMany({
      where: { recipientType: "SELLER", recipientId: s.userId },
      orderBy: { createdAt: "desc" }, take: 10,
    });
    const payouts = await prisma.payoutRequest.findMany({
      where: { sellerId: s.id, status: { in: ["REQUESTED", "APPROVED", "PAID"] } },
      orderBy: { requestedAt: "desc" }, take: 10,
      select: { id: true, amount: true, status: true, requestedAt: true, processedAt: true },
    });

    // 5) 현재 정산 요약 (셀러 화면 "출금 가능 금액"과 동일한 함수)
    const summary = await getSellerSettlementSummary(s.id, fees);
    const inSummary = new Map(summary.orders.map((o) => [o.orderId, o]));

    console.log(`\n[A] ${ymd} 에 취소/환불 처리된 일반 주문: ${orders.length}건`);
    for (const o of orders) {
      const line = inSummary.get(o.id);
      const cancels = (() => { try { return JSON.parse(o.pgAuthData ?? "{}")?.cancels ?? []; } catch { return []; } })();
      console.log(`  - ${o.orderNumber}  status=${o.status}/${o.paymentStatus}  cancelStatus=${o.cancelStatus ?? "-"}  type=${o.cancelType ?? "-"}  정산차감형=${o.cancelFromSettlement ?? "-"}`);
      console.log(`      결제 ${won(o.finalAmount)}  부분취소누적 ${won(o.partialCancelAmount)}  PG취소이력 ${cancels.length}건${cancels.some((c: any) => c.skippedPg) ? " (PG호출없이 승인 포함)" : ""}`);
      if (["CANCELLED", "REFUNDED"].includes(o.status)) {
        console.log(`      → 전액취소: 정산 집계에서 ${line ? "★ 아직 포함됨 (문제!)" : "제외됨 ✓"}`);
      } else if (line) {
        console.log(`      → 부분취소: 정산집계 판매금액 ${won(line.grossAmount)} / 정산액 ${won(line.settlementAmount)} (차감반영 ${won(line.partialCancelAmount)}) ${line.cancelPending ? "[취소진행중]" : line.available ? "[출금가능]" : "[정산예정]"} ✓`);
      } else {
        console.log(`      → 정산 집계에 없음 (결제상태 ${o.paymentStatus} 확인 필요)`);
      }
    }

    console.log(`\n[B] ${ymd} 에 처리된 부분취소 요청: ${pcr.length}건`);
    for (const p of pcr) console.log(`  - ${p.status} ${won(p.amount)}  order=${p.orderId ?? "-"} socialOrder=${p.socialOrderId ?? "-"}  ${p.processedAt?.toISOString()}`);

    console.log(`\n[C] ${ymd} 에 취소된 셀러샵 주문서: ${socialOrders.length}건`);
    for (const so of socialOrders) {
      const line = inSummary.get(so.id);
      console.log(`  - "${so.title}" ${so.orderType} 결제 ${won(so.amount)} paymentStatus=${so.paymentStatus} cancelStatus=${so.cancelStatus ?? "-"} 취소액 ${won(so.cancelAmount)} 부분취소누적 ${won(so.partialCancelledAmount)}`);
      if (so.cancelStatus === "COMPLETED") console.log(`      → 전액취소: 정산 집계에서 ${line ? "★ 아직 포함됨 (문제!)" : "제외됨 ✓"}`);
      else if (line) console.log(`      → 정산집계 판매금액 ${won(line.grossAmount)} / 정산액 ${won(line.settlementAmount)} ${line.cancelPending ? "[취소진행중]" : line.available ? "[출금가능]" : "[정산예정]"}`);
    }

    console.log(`\n[D] 수기 조정(최근 10건) 합계 반영값 manualAdjustment=${won(summary.manualAdjustment)}`);
    for (const m of manual) console.log(`  - ${m.createdAt.toISOString().slice(0,10)} ${won(m.amount)} ${m.memo ?? ""}`);
    console.log(`\n[E] 출금 요청(최근 10건)`);
    for (const p of payouts) console.log(`  - ${p.status} ${won(p.amount)} 요청 ${p.requestedAt.toISOString().slice(0,10)}`);

    console.log(`\n[F] 현재 정산 요약 (셀러 화면과 동일 계산)`);
    console.log(`  정산 가능(availableTotal)   ${won(summary.availableTotal)}`);
    console.log(`  정산 예정(scheduledTotal)   ${won(summary.scheduledTotal)}`);
    console.log(`  취소 진행중(cancelPending)  ${won(summary.cancelPendingTotal)}`);
    console.log(`  지급완료 차감(reserved)     ${won(summary.reservedAmount)}`);
    console.log(`  진행중 출금 차감(inProgress) ${won(summary.inProgressAmount)}`);
    console.log(`  ★ 출금 가능 금액             ${won(summary.withdrawableAmount)}`);
    if (summary.carryOverDeficit > 0) console.log(`  ⚠ 이미 지급액이 정산액 초과(이월 필요) ${won(summary.carryOverDeficit)}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
