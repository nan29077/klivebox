/**
 * 대시보드 최근 주문 · 셀러 주문 수 시뮬레이션 (운영 DB 읽기 전용)
 *
 *   cd app && npx tsx ../scripts/sim/simulate-recent-orders.ts
 *
 * 최고관리자·셀러(천송이쇼핑) 대시보드와 같은 조건으로 최근 주문을 만들어,
 * 결제된 것만 있는지 / 셀러샵 이름이 붙는지 / 계좌입금 주문서가 없는지 확인한다.
 * 셀러 주문 수는 예전 계산(상품주문만, 서버 시각 기준)과 새 계산을 나란히 보여 준다.
 */

import { prisma } from "@/lib/prisma";
import { VISIBLE_ORDER_FILTER } from "@/lib/orderCleanup";
import { productToRecent, cardToRecent, mergeRecentOrders, RECENT_STATE_BADGE } from "@/lib/recentOrders";
import { cardOrderNetAmount } from "@/lib/shopOrderSettlement";

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) { if (cond) { pass++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); } }
const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const kst = (d: Date) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
const COMPLETED = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;
const CARD_SEL = { id: true, title: true, name: true, snsNickname: true, amount: true, paymentAmount: true, partialCancelledAmount: true, paymentStatus: true, cancelStatus: true, orderType: true, paidAt: true, createdAt: true, sellerId: true } as const;

async function main() {
  // ── 최고관리자 ──
  console.log("\n── 최고관리자 최근 주문 ─────────────────────────");
  const prod = await prisma.order.findMany({
    where: { AND: [{ OR: [{ status: { in: [...COMPLETED] } }, { status: { in: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] }, pgTid: { not: null } }] }] },
    select: { id: true, orderNumber: true, status: true, finalAmount: true, partialCancelAmount: true, paidAt: true, createdAt: true, pgTid: true, shippingName: true, user: { select: { name: true } }, seller: { select: { shopName: true } } },
    orderBy: { createdAt: "desc" }, take: 5,
  });
  const cards = await prisma.socialOrder.findMany({ where: { orderType: "CARD", paidAt: { not: null }, paymentStatus: { in: ["PAID", "REFUNDED"] } }, select: CARD_SEL, orderBy: { paidAt: "desc" }, take: 5 });
  const names = new Map((await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set(cards.map((c) => c.sellerId))] } }, select: { id: true, shopName: true } })).map((s) => [s.id, s.shopName]));
  const list = mergeRecentOrders([
    prod.map((o) => productToRecent({ ...o, buyerName: o.user?.name || o.shippingName, shopName: o.seller?.shopName })),
    cards.map((r) => cardToRecent({ ...r, shopName: names.get(r.sellerId) ?? null })),
  ], 5);
  for (const i of list) console.log(`   ${kst(i.at)}  ${i.kind === "CARD" ? "[카드 주문서] " : ""}${i.title} | ${i.buyer} · ${i.shopName} | ${won(i.amount)} ${RECENT_STATE_BADGE[i.state].label}`);
  ok("5건이 나온다", list.length === 5, `${list.length}건`);
  ok("모두 셀러샵 이름이 있다", list.every((i) => !!i.shopName));
  ok("최신순", list.every((i, k) => k === 0 || list[k - 1].at >= i.at));
  ok("예전에 보이던 결제 실패 건은 없다", !list.some((i) => i.kind === "PRODUCT" && i.state === "CANCELLED" && !prod.find((p) => `o:${p.id}` === i.key)?.pgTid));
  const allIds = list.filter((i) => i.kind === "CARD").map((i) => i.key.slice(2));
  const accounts = allIds.length ? await prisma.socialOrder.count({ where: { id: { in: allIds }, NOT: { orderType: "CARD" } } }) : 0;
  ok("계좌입금 주문서 0건", accounts === 0);
  const unpaid = allIds.length ? await prisma.socialOrder.count({ where: { id: { in: allIds }, paidAt: null } }) : 0;
  ok("결제 전 주문서 0건", unpaid === 0);
  // 예전 목록(상품주문 최신 5건, 상태 무관)과 비교
  const old = await prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { orderNumber: true, status: true, pgTid: true } });
  console.log(`   (예전 목록: ${old.map((o) => `${o.orderNumber} ${o.status}${o.pgTid ? "" : "·결제기록없음"}`).join(", ")})`);

  // ── 셀러 (천송이쇼핑) ──
  console.log("\n── 셀러 대시보드 (천송이쇼핑) ───────────────────");
  const seller = await prisma.sellerProfile.findFirst({ where: { shopName: { contains: "천송이" } }, select: { id: true } });
  const KST = 9 * 3600e3; const nowKST = new Date(Date.now() + KST);
  const y = nowKST.getUTCFullYear(), m = nowKST.getUTCMonth(), d = nowKST.getUTCDate();
  const todayStart = new Date(Date.UTC(y, m, d) - KST);
  const weekStart = new Date(Date.UTC(y, m, d - ((nowKST.getUTCDay() + 6) % 7)) - KST);
  const monthStart = new Date(Date.UTC(y, m, 1) - KST);
  // 예전: 서버(UTC) 시각으로 자르던 경계
  const oldToday = new Date(); oldToday.setHours(0, 0, 0, 0);
  console.log(`   오늘 시작: 새 ${kst(todayStart)} KST / 예전 ${kst(oldToday)} KST (서버 시간대 ${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
  ok("새 기준 '오늘'은 한국 시간 0시", kst(todayStart).endsWith("00:00"));

  const orders = await prisma.order.findMany({ where: { ...VISIBLE_ORDER_FILTER, sellerId: seller!.id }, select: { createdAt: true } });
  const cardPaid = await prisma.socialOrder.findMany({ where: { sellerId: seller!.id, paymentStatus: "PAID", orderType: "CARD", AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }] }, select: { amount: true, partialCancelledAmount: true, paidAt: true, createdAt: true } });
  const cnt = (from: Date) => orders.filter((o) => o.createdAt >= from).length;
  const ccnt = (from: Date) => cardPaid.filter((c) => cardOrderNetAmount(c) > 0 && (c.paidAt ?? c.createdAt ?? new Date(0)) >= from).length;
  const cardTotal = cardPaid.filter((c) => cardOrderNetAmount(c) > 0).length;
  console.log(`   오늘   예전 ${orders.filter((o) => o.createdAt >= oldToday).length}건 → 새 ${cnt(todayStart) + ccnt(todayStart)}건 (상품 ${cnt(todayStart)} + 카드 주문서 ${ccnt(todayStart)})`);
  console.log(`   이번주 → 새 ${cnt(weekStart) + ccnt(weekStart)}건 (상품 ${cnt(weekStart)} + 카드 주문서 ${ccnt(weekStart)})`);
  console.log(`   이번달 → 새 ${cnt(monthStart) + ccnt(monthStart)}건 (상품 ${cnt(monthStart)} + 카드 주문서 ${ccnt(monthStart)})`);
  console.log(`   총 주문 예전 ${orders.length}건 → 새 ${orders.length + cardTotal}건`);
  ok("오늘 ≤ 이번주 ≤ 이번달 ≤ 총", cnt(todayStart) + ccnt(todayStart) <= cnt(weekStart) + ccnt(weekStart) && cnt(weekStart) + ccnt(weekStart) <= cnt(monthStart) + ccnt(monthStart) && cnt(monthStart) + ccnt(monthStart) <= orders.length + cardTotal);
  const sqlCard = Number(((await prisma.$queryRawUnsafe("SELECT COUNT(*) n FROM social_orders WHERE sellerId=? AND orderType='CARD' AND paymentStatus='PAID' AND (cancelStatus IS NULL OR cancelStatus<>'COMPLETED') AND (ROUND(COALESCE(amount,0)) - partialCancelledAmount) > 0", seller!.id)) as any[])[0].n);
  ok(`카드 주문서 결제 건수 SQL 대조 (${cardTotal} = ${sqlCard})`, cardTotal === sqlCard);

  const sCards = await prisma.socialOrder.findMany({ where: { sellerId: seller!.id, orderType: "CARD", paidAt: { not: null }, paymentStatus: { in: ["PAID", "REFUNDED"] } }, select: CARD_SEL, orderBy: { paidAt: "desc" }, take: 6 });
  const sProd = await prisma.order.findMany({ where: { ...VISIBLE_ORDER_FILTER, sellerId: seller!.id }, include: { user: { select: { name: true } }, items: { select: { productName: true } } }, orderBy: { createdAt: "desc" }, take: 6 });
  const sList = mergeRecentOrders([sProd.map((o) => productToRecent({ ...o, buyerName: o.user?.name || o.shippingName })), sCards.map((r) => cardToRecent(r))], 6);
  for (const i of sList) console.log(`   ${kst(i.at)}  ${i.kind === "CARD" ? "[카드 주문서] " : ""}${i.title} | ${i.buyer} | ${won(i.amount)} ${RECENT_STATE_BADGE[i.state].label}`);
  ok("셀러 최근 주문 6건, 최신순", sList.length === 6 && sList.every((i, k) => k === 0 || sList[k - 1].at >= i.at));
  ok("셀러 최근 주문은 본인 샵 것만", sCards.every((c) => c.sellerId === seller!.id));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}
main().finally(() => prisma.$disconnect());
