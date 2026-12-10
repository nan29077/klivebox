/**
 * 주문서 정산 규칙 테스트
 *
 *   cd app && npx tsx ../scripts/tests/shop-order-settlement.test.ts
 *
 * 핵심 안전장치:
 *  - 계좌이체 주문서 금액이 정산액에 절대 섞이면 안 된다(이중 지급 방지)
 *  - 카드 주문서는 셀러별 수수료를 떼고 정산된다
 *  - 취소된 건은 어느 쪽에도 잡히지 않는다
 */

import {
  accountDepositToday,
  buildCardOrderLines,
  cardOrderCommissionAmount,
  cardOrderSettlementAmount,
  isAccountOrder,
  isCancelPendingForSettlement,
  isCardOrder,
  isMoneyReceived,
  shopOrderSaleDate,
  startOfTodaySeoul,
  summarizeAccountDeposits,
} from "../../app/src/lib/shopOrderSettlement";

let pass = 0;
let fail = 0;

function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass++;
  else {
    fail++;
    console.log(`  ✗ ${label}\n      기대: ${e}\n      실제: ${a}`);
  }
}
function ok(label: string, cond: boolean) {
  if (cond) pass++;
  else {
    fail++;
    console.log(`  ✗ ${label}`);
  }
}

const paid = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  orderType: "CARD",
  amount: 100000,
  paymentStatus: "PAID",
  cancelStatus: null,
  paidAt: new Date("2026-08-20T05:00:00Z"),
  createdAt: new Date("2026-08-19T05:00:00Z"),
  title: "테스트 주문건",
  ...over,
});

function main() {
  console.log("\n── 주문서 유형 구분 ──────────────────────────");

  ok("CARD 는 카드 주문서", isCardOrder("CARD"));
  ok("소문자도 인식", isCardOrder("card"));
  ok("ACCOUNT 는 계좌 주문서", isAccountOrder("ACCOUNT"));
  ok("값이 비면 계좌로 본다(과거 데이터)", isAccountOrder(null));
  ok("빈 문자열도 계좌", isAccountOrder(""));
  ok("카드가 아니면 전부 계좌", isAccountOrder("UNKNOWN"));

  console.log("\n── 돈이 들어온 건만 센다 ─────────────────────");

  ok("입금 확인된 건은 센다", isMoneyReceived(paid()));
  ok("대기중은 안 센다", !isMoneyReceived(paid({ paymentStatus: "PENDING" })));
  ok("값이 없으면 안 센다", !isMoneyReceived(paid({ paymentStatus: null })));
  ok("취소 완료된 건은 안 센다", !isMoneyReceived(paid({ cancelStatus: "COMPLETED" })));
  ok("취소 요청중은 아직 센다", isMoneyReceived(paid({ cancelStatus: "REQUESTED" })));
  ok("취소 반려된 건은 센다", isMoneyReceived(paid({ cancelStatus: "REJECTED" })));

  console.log("\n── 카드 주문서 정산액 (셀러별 수수료) ────────");

  // 5% → 수수료 5.5%(부가세 포함) → 정산 94.5%
  eq("10만원 · 5% → 94,500원", cardOrderSettlementAmount(100000, 5), 94500);
  eq("10만원 · 5% 수수료 5,500원", cardOrderCommissionAmount(100000, 5), 5500);
  ok("정산액 + 수수료 = 결제금액",
    cardOrderSettlementAmount(100000, 5) + cardOrderCommissionAmount(100000, 5) === 100000);

  // 셀러마다 수수료율이 다를 수 있다
  eq("10만원 · 3% → 96,700원", cardOrderSettlementAmount(100000, 3), 96700);
  eq("10만원 · 10% → 89,000원", cardOrderSettlementAmount(100000, 10), 89000);
  eq("10만원 · 0% → 전액", cardOrderSettlementAmount(100000, 0), 100000);
  ok("수수료율이 다르면 정산액도 다르다",
    cardOrderSettlementAmount(100000, 3) !== cardOrderSettlementAmount(100000, 10));

  eq("187,000원 · 5%", cardOrderSettlementAmount(187000, 5), 176715);
  ok("187,000원 정산+수수료 = 원금",
    cardOrderSettlementAmount(187000, 5) + cardOrderCommissionAmount(187000, 5) === 187000);

  eq("0원은 0원", cardOrderSettlementAmount(0, 5), 0);
  eq("음수는 0원", cardOrderSettlementAmount(-5000, 5), 0);
  ok("정산액이 결제금액을 넘지 않는다", cardOrderSettlementAmount(50000, 5) <= 50000);

  console.log("\n── 계좌이체 집계는 모니터링 전용 ─────────────");

  const mixed = [
    paid({ id: "a1", orderType: "ACCOUNT", amount: 50000 }),
    paid({ id: "a2", orderType: "ACCOUNT", amount: 30000 }),
    paid({ id: "a3", orderType: null, amount: 20000 }), // 과거 데이터 = 계좌
    paid({ id: "c1", orderType: "CARD", amount: 100000 }),
    paid({ id: "a4", orderType: "ACCOUNT", amount: 90000, paymentStatus: "PENDING" }),
    paid({ id: "a5", orderType: "ACCOUNT", amount: 70000, cancelStatus: "COMPLETED" }),
  ];

  const dep = summarizeAccountDeposits(mixed);
  eq("입금 확인된 계좌 건수", dep.count, 3);
  eq("계좌 입금 합계", dep.total, 100000);
  ok("카드 금액은 계좌 합계에 안 섞인다", dep.total === 50000 + 30000 + 20000);
  ok("미입금 건은 제외", !String(dep.total).includes("90000"));

  eq("계좌 주문서가 없으면 0", summarizeAccountDeposits([paid()]), { count: 0, total: 0 });
  eq("빈 목록", summarizeAccountDeposits([]), { count: 0, total: 0 });

  console.log("\n── 정산 대상 카드 주문서 추리기 ──────────────");

  const lines = buildCardOrderLines(mixed, 5);
  eq("카드 주문서만 뽑힌다", lines.length, 1);
  eq("뽑힌 건", lines[0].id, "c1");
  eq("결제금액", lines[0].grossAmount, 100000);
  eq("정산액", lines[0].settlementAmount, 94500);
  eq("수수료", lines[0].commissionAmount, 5500);
  ok("취소 대기 아님", lines[0].cancelPending === false);

  // ★ 가장 중요한 안전장치 — 계좌 금액이 정산 합계에 절대 안 들어간다
  const settleTotal = lines.reduce((s, l) => s + l.settlementAmount, 0);
  ok("계좌 입금액이 정산 합계에 섞이지 않았다", settleTotal === 94500);
  ok("계좌 합계와 정산 합계는 별개", dep.total !== settleTotal);

  const cancelled = buildCardOrderLines(
    [paid({ id: "c2", cancelStatus: "COMPLETED" })], 5);
  eq("취소 완료된 카드 주문서는 제외", cancelled.length, 0);

  const pendingCancel = buildCardOrderLines(
    [paid({ id: "c3", cancelStatus: "REQUESTED" })], 5);
  eq("취소 요청중은 목록에 남는다", pendingCancel.length, 1);
  ok("다만 취소 대기 표시가 붙는다", pendingCancel[0].cancelPending === true);

  const unpaid = buildCardOrderLines([paid({ paymentStatus: "PENDING" })], 5);
  eq("미결제 카드 주문서는 제외", unpaid.length, 0);

  const zero = buildCardOrderLines([paid({ amount: 0 })], 5);
  eq("금액 0원은 제외", zero.length, 0);

  console.log("\n── 취소 대기 판정 ────────────────────────────");

  ok("요청중", isCancelPendingForSettlement("REQUESTED"));
  ok("입금확인", isCancelPendingForSettlement("DEPOSIT_CONFIRMED"));
  ok("승인", isCancelPendingForSettlement("APPROVED"));
  ok("완료는 대기가 아님", !isCancelPendingForSettlement("COMPLETED"));
  ok("반려는 대기가 아님", !isCancelPendingForSettlement("REJECTED"));
  ok("값 없음", !isCancelPendingForSettlement(null));

  console.log("\n── 정산 기준일 ───────────────────────────────");

  eq("결제완료 시각을 쓴다",
    shopOrderSaleDate(paid()).toISOString(), "2026-08-20T05:00:00.000Z");
  eq("결제 시각이 없으면 작성일",
    shopOrderSaleDate(paid({ paidAt: null })).toISOString(), "2026-08-19T05:00:00.000Z");
  ok("둘 다 없어도 유효한 날짜",
    !Number.isNaN(shopOrderSaleDate(paid({ paidAt: null, createdAt: null })).getTime()));

  console.log("\n── 오늘(한국시간) 기준 자르기 ────────────────");

  // 한국시간 2026-08-29 09:00 = UTC 00:00 → 오늘 0시는 UTC 2026-08-28T15:00Z
  const nowKst = new Date("2026-08-29T00:00:00Z");
  eq("서울 기준 오늘 0시",
    startOfTodaySeoul(nowKst).toISOString(), "2026-08-28T15:00:00.000Z");

  // UTC 로는 날이 안 바뀌었지만 한국은 이미 다음날인 시각
  const lateNight = new Date("2026-08-29T16:00:00Z"); // KST 8/30 01:00
  eq("한국이 자정을 넘겼으면 오늘도 넘어간다",
    startOfTodaySeoul(lateNight).toISOString(), "2026-08-29T15:00:00.000Z");

  const todayDep = (over: Record<string, unknown> = {}) =>
    paid({ orderType: "ACCOUNT", amount: 50000, ...over });

  eq("오늘 입금 확인된 건만 센다",
    accountDepositToday([
      todayDep({ id: "t1", paidAt: new Date("2026-08-28T16:00:00Z") }), // KST 8/29 01:00 → 오늘
      todayDep({ id: "t2", paidAt: new Date("2026-08-28T14:00:00Z") }), // KST 8/28 23:00 → 어제
    ], nowKst),
    50000);

  eq("어제 주문서라도 오늘 입금 확인했으면 오늘로 센다",
    accountDepositToday([
      todayDep({ id: "t3", amount: 70000,
            createdAt: new Date("2026-08-20T00:00:00Z"),
            paidAt: new Date("2026-08-28T16:30:00Z") }),
    ], nowKst),
    70000);

  eq("카드 주문서는 안 센다",
    accountDepositToday([
      todayDep({ id: "t4", orderType: "CARD", paidAt: new Date("2026-08-28T16:00:00Z") }),
    ], nowKst),
    0);

  eq("미입금 건은 안 센다",
    accountDepositToday([
      todayDep({ id: "t5", paymentStatus: "PENDING", paidAt: new Date("2026-08-28T16:00:00Z") }),
    ], nowKst),
    0);

  eq("취소된 건은 안 센다",
    accountDepositToday([
      todayDep({ id: "t6", cancelStatus: "COMPLETED", paidAt: new Date("2026-08-28T16:00:00Z") }),
    ], nowKst),
    0);

  eq("빈 목록", accountDepositToday([], nowKst), 0);

  ok("오늘 합계는 전체 합계를 넘지 않는다",
    accountDepositToday([todayDep({ paidAt: new Date("2026-08-28T16:00:00Z") })], nowKst)
      <= summarizeAccountDeposits([todayDep({ paidAt: new Date("2026-08-28T16:00:00Z") })]).total);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
