/**
 * 품절주문대기 · 금액 거르기 — 운영 주문서 전체로 확인한다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-order-waiting.ts
 *
 * 읽기만 한다. 운영 주문서를 화면이 쓰는 판정 함수에 그대로 통과시켜
 * 셀러가 목록에서 보게 될 결과를 재현한다.
 *
 * 특히 지키려는 것 — 품절주문대기 건이 '결제 대기' 칸에서 사라지지 않는가.
 * 예전에는 단계 한 칸으로 취급해 그 건들이 통째로 빠졌었다.
 */

import "../../app/scripts/klivebox-sim-guard.cjs";
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");
import {
  ORDER_STATUS_FILTERS,
  ORDER_STATUS_CANCELLED,
  AMOUNT_FILTER_HAS,
  AMOUNT_FILTER_NONE,
  WAITING_FILTER_ONLY,
  WAITING_FILTER_EXCLUDE,
  filterShopOrders,
  hasAmountEntered,
  hasSellerMemo,
  isWaitingOrder,
  orderStatusOf,
} from "../../app/src/lib/shopOrderFilter";
import { SHIPPING_STATUS_AWAITING } from "../../app/src/lib/shopOrderForm";

const prisma: any = new PrismaClient();
let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d?: string) => {
  if (c) pass++; else { fail++; console.log(`  ✗ ${l}${d ? `\n      ${d}` : ""}`); }
};

async function main() {
  const rows = await prisma.socialOrder.findMany({
    select: {
      id: true, title: true, name: true, phone: true, address: true, amount: true,
      paymentStatus: true, shippingStatus: true, cancelStatus: true, status: true,
      sellerMemo: true, isWaiting: true, waitingAt: true, orderType: true,
    },
    orderBy: { createdAt: "desc" },
  });
  // 화면이 받는 모양 그대로 맞춘다 (Decimal → 숫자)
  const orders = rows.map((r: any) => ({ ...r, amount: r.amount != null ? Number(r.amount) : null }));

  console.log(`\n── 운영 주문서 ${orders.length}건 ──────────────────`);
  ok("주문서를 읽어온다", orders.length > 0);

  const waiting = orders.filter((o: any) => isWaitingOrder(o));
  const withAmount = orders.filter((o: any) => hasAmountEntered(o));
  const withMemo = orders.filter((o: any) => hasSellerMemo(o));
  console.log(`  품절주문대기 ${waiting.length}건 · 금액 입력됨 ${withAmount.length}건 · 메모 있음 ${withMemo.length}건`);

  console.log("\n── 한 건은 정확히 한 칸에만 속한다 ──────────");

  const buckets = ORDER_STATUS_FILTERS.filter((f) => f.value !== "ALL").map((f) => f.value);
  let sum = 0;
  const counts: Record<string, number> = {};
  for (const b of buckets) {
    const n = filterShopOrders(orders, { status: b }).length;
    counts[b] = n;
    sum += n;
  }
  ok(`각 칸의 합이 전체와 같다 (${sum} = ${orders.length})`, sum === orders.length,
    JSON.stringify(counts));
  ok("전체 칸은 전부 보여준다", filterShopOrders(orders, { status: "ALL" }).length === orders.length);
  ok("모르는 단계로 새는 건이 없다",
    orders.every((o: any) => buckets.includes(orderStatusOf(o))));

  console.log("\n── ★ 품절주문대기가 결제 대기에서 사라지지 않는가 ──");

  const awaiting = filterShopOrders(orders, { status: SHIPPING_STATUS_AWAITING });
  const waitingNotCancelled = waiting.filter((o: any) => o.cancelStatus !== "COMPLETED");
  const missing = waitingNotCancelled.filter(
    (o: any) => !awaiting.some((a: any) => a.id === o.id),
  );
  ok("품절주문대기 건이 모두 결제 대기에 들어 있다", missing.length === 0,
    missing.map((o: any) => o.title).join(", "));
  console.log(`  결제 대기 ${awaiting.length}건 중 품절주문대기 ${waitingNotCancelled.length}건 포함`);

  console.log("\n── 빠른 거르기 ─────────────────────────────");

  const onlyWaiting = filterShopOrders(orders, { waiting: WAITING_FILTER_ONLY });
  ok("품절주문대기만 걸러진다", onlyWaiting.length === waiting.length);
  ok("걸러진 건이 모두 품절주문대기", onlyWaiting.every((o: any) => isWaitingOrder(o)));

  const exceptWaiting = filterShopOrders(orders, { waiting: WAITING_FILTER_EXCLUDE });
  ok("제외하면 품절주문대기가 하나도 없다", exceptWaiting.every((o: any) => !isWaitingOrder(o)));
  ok("'만' + '제외' 가 전체와 같다",
    onlyWaiting.length + exceptWaiting.length === orders.length,
    `${onlyWaiting.length} + ${exceptWaiting.length} ≠ ${orders.length}`);

  const has = filterShopOrders(orders, { amount: AMOUNT_FILTER_HAS });
  const none = filterShopOrders(orders, { amount: AMOUNT_FILTER_NONE });
  ok("금액 입력됨/미입력이 겹치지 않는다",
    has.length + none.length === orders.length, `${has.length} + ${none.length} ≠ ${orders.length}`);
  ok("입력됨은 모두 금액이 있다", has.every((o: any) => hasAmountEntered(o)));
  ok("미입력은 모두 금액이 없다", none.every((o: any) => !hasAmountEntered(o)));

  console.log("\n── 금액 일괄 입력 대상 ──────────────────────");

  // 화면(editable)과 같은 조건 — 결제 대기이면서 품절주문대기가 아닌 건
  const editable = orders.filter(
    (o: any) => orderStatusOf(o) === SHIPPING_STATUS_AWAITING && !isWaitingOrder(o),
  );
  ok("품절주문대기 건은 대상에서 빠진다",
    editable.every((o: any) => !isWaitingOrder(o)));
  ok("결제된 건은 대상에서 빠진다",
    editable.every((o: any) => o.paymentStatus !== "PAID" && o.status !== "CONFIRMED"));
  ok("취소된 건은 대상에서 빠진다",
    editable.every((o: any) => o.cancelStatus !== "COMPLETED"));
  console.log(`  일괄 입력 대상 ${editable.length}건 (결제 대기 ${awaiting.length}건 중)`);
  ok("대상은 결제 대기보다 많을 수 없다", editable.length <= awaiting.length);

  console.log("\n── 조건을 겹쳐 걸어도 어긋나지 않는가 ───────");

  for (const b of buckets) {
    const both = filterShopOrders(orders, { status: b, waiting: WAITING_FILTER_ONLY });
    const inBucket = filterShopOrders(orders, { status: b });
    ok(`${b} + 품절주문대기 ⊆ ${b}`,
      both.every((o: any) => inBucket.some((x: any) => x.id === o.id)));
  }
  const combo = filterShopOrders(orders, {
    status: SHIPPING_STATUS_AWAITING, waiting: WAITING_FILTER_ONLY, amount: AMOUNT_FILTER_NONE,
  });
  ok("세 조건을 함께 걸어도 결과가 조건을 모두 만족",
    combo.every((o: any) =>
      orderStatusOf(o) === SHIPPING_STATUS_AWAITING && isWaitingOrder(o) && !hasAmountEntered(o)));
  console.log(`  결제대기 + 품절주문대기 + 금액미입력 = ${combo.length}건`);

  console.log("\n── ★ 모아보기에 재고 없는 건이 섞이지 않는가 ──");

  // 모아보기는 목록에 보이는 건을 그대로 담는다 → 목록 필터가 곧 인쇄물이다.
  const amountOnly = filterShopOrders(orders, { amount: AMOUNT_FILTER_HAS });
  const leaked = amountOnly.filter((o: any) => isWaitingOrder(o));
  console.log(`  '금액 입력됨' 만 걸면 ${amountOnly.length}건 · 그중 품절주문대기 ${leaked.length}건`);
  for (const l of leaked) console.log(`      · ${l.title} (${l.amount}원)`);
  ok("금액만 거르면 품절주문대기가 섞일 수 있다(설계상 정상)", true);

  const shippable = filterShopOrders(orders, {
    waiting: WAITING_FILTER_EXCLUDE, amount: AMOUNT_FILTER_HAS,
  });
  console.log(`  '품절주문대기 제외' + '금액 입력됨' = ${shippable.length}건`);
  ok("보낼 수 있는 건만 남는다 — 품절주문대기 0건",
    shippable.every((o: any) => !isWaitingOrder(o)));
  ok("모두 금액이 정해져 있다", shippable.every((o: any) => hasAmountEntered(o)));
  ok(`제외한 만큼 정확히 줄어든다 (${amountOnly.length} - ${leaked.length} = ${shippable.length})`,
    shippable.length === amountOnly.length - leaked.length);

  console.log("\n── 취소된 품절주문대기 ─────────────────────");

  const cancelledWaiting = orders.filter((o: any) => o.isWaiting && o.cancelStatus === "COMPLETED");
  ok("취소된 건은 품절주문대기로 세지 않는다",
    cancelledWaiting.every((o: any) => !isWaitingOrder(o)));
  ok("취소된 건은 취소 칸으로 간다",
    cancelledWaiting.every((o: any) => orderStatusOf(o) === ORDER_STATUS_CANCELLED));
  console.log(`  취소된 품절주문대기 ${cancelledWaiting.length}건`);

  console.log("\n── 관리자 화면이 받을 값 ────────────────────");

  // 관리자 API 는 목록을 그대로 매핑해 내려준다 — isWaiting 이 값으로 존재해야 한다
  const sample = orders[0];
  ok("주문서에 isWaiting 값이 있다", sample && "isWaiting" in sample);
  ok("품절주문대기 건에는 접수 시각이 있다",
    waiting.every((o: any) => o.isWaiting !== true || o.waitingAt != null),
    waiting.filter((o: any) => o.waitingAt == null).length + "건 누락");

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
