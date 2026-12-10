/**
 * 카드 결제 주문서 — 결제 가능 여부 · 콜백 방어 테스트
 *
 *   cd app && npx tsx ../scripts/tests/pay-guard.test.ts
 *
 * 여기서 막지 못하면 남이 결제하거나, 결제된 건이 취소로 덮어써진다.
 * 2026-06 결제-주문상태 불일치 사고와 같은 패턴을 재발하지 않게 하는 것이 목적이다.
 */

import {
  PAY_BLOCK,
  checkPayGate,
  isPaidAmountMatched,
  shouldIgnorePaymentCallback,
} from "../../app/src/lib/formPayGuard";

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

const BUYER = "user_buyer_1";
const OTHER = "user_other_2";
const BASE = { paymentStatus: "PENDING", amount: 187000, cancelStatus: null };

function main() {
  console.log("\n── 본인 확인 ────────────────────────────────");

  const okCase = checkPayGate({ ...BASE, viewerId: BUYER, ownerId: BUYER });
  ok("주문한 본인은 결제할 수 있다", okCase.ok);
  ok("본인이면 작성자 확정은 필요 없다", okCase.claim === false);

  const noLogin = checkPayGate({ ...BASE, viewerId: null, ownerId: BUYER });
  ok("비로그인은 막힌다", !noLogin.ok);
  eq("비로그인 사유", noLogin.reason, PAY_BLOCK.NEED_LOGIN);

  const wrong = checkPayGate({ ...BASE, viewerId: OTHER, ownerId: BUYER });
  ok("다른 계정은 막힌다", !wrong.ok);
  eq("다른 계정 사유", wrong.reason, PAY_BLOCK.WRONG_ACCOUNT);
  ok("다른 계정일 때 작성자를 덮어쓰지 않는다", wrong.claim === false);

  const undefinedViewer = checkPayGate({ ...BASE, viewerId: undefined, ownerId: BUYER });
  ok("viewerId 가 undefined 여도 막힌다", !undefinedViewer.ok);

  const emptyViewer = checkPayGate({ ...BASE, viewerId: "", ownerId: BUYER });
  ok("빈 문자열 계정도 비로그인으로 본다", emptyViewer.reason === PAY_BLOCK.NEED_LOGIN);

  console.log("\n── 작성자 기록이 없는 옛 주문서 ──────────────");

  const legacy = checkPayGate({ ...BASE, viewerId: BUYER, ownerId: null });
  ok("옛 주문서는 로그인만 하면 결제된다", legacy.ok);
  ok("그때 작성자로 확정한다", legacy.claim === true);

  const legacyNoLogin = checkPayGate({ ...BASE, viewerId: null, ownerId: null });
  ok("옛 주문서도 비로그인은 막힌다", !legacyNoLogin.ok);
  ok("비로그인이면 작성자를 확정하지 않는다", legacyNoLogin.claim === false);

  console.log("\n── 결제완료 · 취소 · 금액 ────────────────────");

  const paid = checkPayGate({ ...BASE, paymentStatus: "PAID", viewerId: BUYER, ownerId: BUYER });
  ok("이미 결제된 건은 다시 결제할 수 없다", !paid.ok);
  eq("결제완료 사유", paid.reason, PAY_BLOCK.ALREADY_PAID);

  const paidByOther = checkPayGate({
    ...BASE, paymentStatus: "PAID", viewerId: OTHER, ownerId: BUYER,
  });
  ok("결제완료 판정이 본인 확인보다 먼저다", paidByOther.reason === PAY_BLOCK.ALREADY_PAID);

  const cancelled = checkPayGate({
    ...BASE, cancelStatus: "COMPLETED", viewerId: BUYER, ownerId: BUYER,
  });
  ok("취소된 주문서는 결제할 수 없다", !cancelled.ok);
  eq("취소 사유", cancelled.reason, PAY_BLOCK.CANCELLED);

  const noAmount = checkPayGate({ ...BASE, amount: 0, viewerId: BUYER, ownerId: BUYER });
  ok("금액이 없으면 결제할 수 없다", !noAmount.ok);
  eq("금액 미설정 사유", noAmount.reason, PAY_BLOCK.NO_AMOUNT);

  const nullAmount = checkPayGate({ ...BASE, amount: null, viewerId: BUYER, ownerId: BUYER });
  ok("금액이 null 이어도 막힌다", !nullAmount.ok);

  const negative = checkPayGate({ ...BASE, amount: -1000, viewerId: BUYER, ownerId: BUYER });
  ok("음수 금액도 막힌다", !negative.ok);

  ok(
    "금액 미설정일 때 작성자를 확정하지 않는다",
    checkPayGate({ ...BASE, amount: 0, viewerId: BUYER, ownerId: null }).claim === false,
  );

  console.log("\n── 결제 결과 콜백 방어 (2026-06 사고) ────────");

  ok("이미 결제완료면 콜백을 무시한다", shouldIgnorePaymentCallback("PAID"));
  ok("대기중이면 콜백을 처리한다", !shouldIgnorePaymentCallback("PENDING"));
  ok("값이 없어도 처리한다", !shouldIgnorePaymentCallback(null));
  ok("빈 값도 처리한다", !shouldIgnorePaymentCallback(undefined));

  console.log("\n── 결제 금액 대조 ───────────────────────────");

  ok("같은 금액이면 통과", isPaidAmountMatched(187000, 187000));
  ok("문자열로 와도 통과", isPaidAmountMatched(187000, "187000"));
  ok("소수점이 붙어도 반올림해 비교", isPaidAmountMatched("187000.00", 187000));
  ok("1원이라도 다르면 거부", !isPaidAmountMatched(187000, 186999));
  ok("10배로 부풀린 금액 거부", !isPaidAmountMatched(187000, 1870000));
  ok("빈 값 거부", !isPaidAmountMatched(187000, ""));
  ok("숫자가 아니면 거부", !isPaidAmountMatched(187000, "abc"));
  ok("null 거부", !isPaidAmountMatched(null, 187000));
  ok("0원끼리는 같다고 본다", isPaidAmountMatched(0, 0));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
