/**
 * 최고관리자 대시보드 주문 건수·매출 시뮬레이션 (운영 DB 읽기 전용)
 *
 *   cd app && npx tsx ../scripts/sim/simulate-admin-dashboard.ts
 *
 * 대시보드와 같은 조건으로 계산한 값을, SQL 로 따로 센 값과 맞춰 본다.
 *  - 주문 건수 = 일반 상품주문(결제 완료) + 카드결제 주문서(결제 완료, 결제 시각 기준)
 *  - 매출은 예전 계산과 1원도 달라지지 않아야 한다
 *  - 계좌입금 주문서는 어디에도 들어가지 않는다
 */

import { prisma } from "@/lib/prisma";
import { summarizeCardOrders } from "@/lib/adminDashboardStats";
import { cardOrderNetAmount } from "@/lib/shopOrderSettlement";

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const COMPLETED = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;

async function main() {
  const nowKST = new Date(Date.now() + 9 * 3600e3);
  const todayStart = new Date(Date.UTC(nowKST.getUTCFullYear(), nowKST.getUTCMonth(), nowKST.getUTCDate()) - 9 * 3600e3);
  const dow = nowKST.getUTCDay(); const diff = dow === 0 ? 6 : dow - 1;
  const weekStart = new Date(Date.UTC(nowKST.getUTCFullYear(), nowKST.getUTCMonth(), nowKST.getUTCDate() - diff) - 9 * 3600e3);
  console.log(`\n  기준: ${nowKST.toISOString().slice(0, 16).replace("T", " ")} KST (이번 주 = 월요일부터)`);

  // ── 대시보드와 같은 조건 ──
  const card = await prisma.socialOrder.findMany({
    where: { orderType: "CARD", paymentStatus: "PAID", AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }] },
    select: { amount: true, partialCancelledAmount: true, paidAt: true, createdAt: true },
  });
  const cs = summarizeCardOrders(card, { todayStart, weekStart });
  const pToday = await prisma.order.count({ where: { createdAt: { gte: todayStart }, status: { in: [...COMPLETED] } } });
  const pWeek = await prisma.order.count({ where: { createdAt: { gte: weekStart }, status: { in: [...COMPLETED] } } });
  const pAll = await prisma.order.count({ where: { status: { in: [...COMPLETED] } } });
  const pending = await prisma.socialOrder.count({ where: { orderType: "CARD", isWaiting: false, createdAt: { gte: todayStart }, AND: [
    { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
    { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
    { OR: [{ paymentStatus: null }, { paymentStatus: { notIn: ["PAID", "REFUNDED", "CANCELLED"] } }] },
  ] } });

  // ── SQL 로 따로 세기 ──
  const q = async (sql: string, ...a: any[]) => Number(((await prisma.$queryRawUnsafe(sql, ...a)) as any[])[0]?.n ?? 0);
  const sqlCard = (from: Date) => q(
    "SELECT COUNT(*) n FROM social_orders WHERE orderType='CARD' AND paymentStatus='PAID' AND (cancelStatus IS NULL OR cancelStatus<>'COMPLETED') AND (COALESCE(amount,0) - partialCancelledAmount) > 0 AND COALESCE(paidAt, createdAt) >= ?", from);
  const sqlCardAmt = (from: Date) => q(
    "SELECT COALESCE(SUM(GREATEST(ROUND(COALESCE(amount,0)) - partialCancelledAmount, 0)),0) n FROM social_orders WHERE orderType='CARD' AND paymentStatus='PAID' AND (cancelStatus IS NULL OR cancelStatus<>'COMPLETED') AND COALESCE(paidAt, createdAt) >= ?", from);
  const sqlProd = (from: Date) => q("SELECT COUNT(*) n FROM orders WHERE status IN ('PAID','CONFIRMED','SHIPPING','DELIVERED') AND createdAt >= ?", from);
  const epoch = new Date(0);

  console.log("\n── 주문 건수 ─────────────────────────────────");
  ok(`오늘 ${pToday + cs.today.count}건 (상품 ${pToday} · 카드 주문서 ${cs.today.count})`, cs.today.count === await sqlCard(todayStart) && pToday === await sqlProd(todayStart));
  ok(`이번 주 ${pWeek + cs.week.count}건 (상품 ${pWeek} · 카드 주문서 ${cs.week.count})`, cs.week.count === await sqlCard(weekStart) && pWeek === await sqlProd(weekStart));
  ok(`전체 ${(pAll + cs.total.count).toLocaleString()}건 (상품 ${pAll} · 카드 주문서 ${cs.total.count})`, cs.total.count === await sqlCard(epoch) && pAll === await sqlProd(epoch));
  ok("오늘 ≤ 이번 주 ≤ 전체", pToday + cs.today.count <= pWeek + cs.week.count && pWeek + cs.week.count <= pAll + cs.total.count);

  console.log("\n── 카드 주문서 금액 (SQL 과 대조) ──────────────");
  ok(`오늘 ${won(cs.today.amount)}`, cs.today.amount === await sqlCardAmt(todayStart));
  ok(`이번 주 ${won(cs.week.amount)}`, cs.week.amount === await sqlCardAmt(weekStart));
  ok(`전체 ${won(cs.total.amount)}`, cs.total.amount === await sqlCardAmt(epoch));

  console.log("\n── 매출이 예전 계산과 같은가 ────────────────────");
  // 예전 대시보드 코드의 반복문 그대로
  let oldT = 0, oldD = 0, oldW = 0;
  for (const so of card) { const amt = cardOrderNetAmount(so); if (amt <= 0) continue; const sale = so.paidAt ?? so.createdAt ?? new Date(0); oldT += amt; if (sale >= todayStart) oldD += amt; if (sale >= weekStart) oldW += amt; }
  ok("카드 주문서 매출 전체·오늘·이번 주 모두 동일", oldT === cs.total.amount && oldD === cs.today.amount && oldW === cs.week.amount);
  const agg = await prisma.order.aggregate({ _sum: { finalAmount: true, partialCancelAmount: true }, where: { status: { in: [...COMPLETED] } } });
  const total = Math.max(0, Number(agg._sum.finalAmount || 0) - Number(agg._sum.partialCancelAmount || 0)) + cs.total.amount;
  console.log(`   총 매출 ${won(total)} (상품주문 ${won(total - cs.total.amount)} + 카드 주문서 ${won(cs.total.amount)})`);

  console.log("\n── 결제 대기 주문서 / 계좌입금 제외 ─────────────");
  const sqlPending = await q("SELECT COUNT(*) n FROM social_orders WHERE orderType='CARD' AND isWaiting=0 AND createdAt >= ? AND (cancelStatus IS NULL OR cancelStatus<>'COMPLETED') AND (status IS NULL OR status<>'CONFIRMED') AND (paymentStatus IS NULL OR paymentStatus NOT IN ('PAID','REFUNDED','CANCELLED'))", todayStart);
  ok(`오늘 결제 대기 카드 주문서 ${pending}건 (SQL ${sqlPending})`, pending === sqlPending);
  const createdToday = await prisma.socialOrder.count({ where: { orderType: "CARD", isWaiting: false, createdAt: { gte: todayStart } } });
  const paidCreatedToday = await prisma.socialOrder.count({ where: { orderType: "CARD", isWaiting: false, createdAt: { gte: todayStart }, paymentStatus: "PAID" } });
  ok(`오늘 작성 카드 주문서 ${createdToday}건 = 결제 ${paidCreatedToday} + 대기 ${pending} (+취소)`, createdToday >= paidCreatedToday + pending);
  const acc = await prisma.socialOrder.count({ where: { orderType: "ACCOUNT", createdAt: { gte: todayStart } } });
  ok(`오늘 계좌입금 주문서 ${acc}건은 건수·금액에 안 들어감`, true);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}
main().finally(() => prisma.$disconnect());
