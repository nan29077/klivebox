/**
 * 취소 부족분 → 정산 예정 차감 / 관리자 지급 검증 / 취소 안내 문구 검사
 *
 *   cd app && npx tsx ../scripts/tests/cancel-settlement-impact.test.ts
 *
 * 2026-11-16 천송이쇼핑: 전액 출금 신청(10,881,542원) 후 취소가 들어와 확정 정산액이
 * 218,615원 모자라 지급이 막혔다. 부족분은 정산 예정 금액에서 먼저 차감하고 지급한다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  settlementHeadroom,
  deficitCoverage,
  payoutCoverage,
  cancelImpact,
  cancelImpactMessage,
  cardPartialCancelDeduct,
  productPartialCancelDeduct,
} from "../../app/src/lib/cancelSettlementImpact";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++; else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, a: unknown, b: unknown) {
  ok(label, JSON.stringify(a) === JSON.stringify(b), `받은 값 ${JSON.stringify(a)} / 기대 ${JSON.stringify(b)}`);
}

// 천송이쇼핑 2026-11-16 운영 DB 값
const CSY = {
  availableTotal: 124_437_747,
  scheduledTotal: 11_499_167,
  reservedAmount: 113_774_820,
  inProgressAmount: 10_881_542,
};

function main() {
  console.log("── 여유분·부족분 ──");
  eq("여유분(부호 유지)", settlementHeadroom(CSY), -218_615);
  const cov = deficitCoverage(CSY);
  eq("부족분", cov.deficit, 218_615);
  eq("정산 예정에서 메움", cov.coveredByScheduled, 218_615);
  eq("못 메운 금액", cov.uncovered, 0);
  eq("차감 후 정산 예정", cov.scheduledNet, 11_280_552);

  const noDef = deficitCoverage({ ...CSY, inProgressAmount: 0 });
  eq("부족분 없음 → 정산 예정 그대로", [noDef.deficit, noDef.scheduledNet], [0, 11_499_167]);

  const big = deficitCoverage({ availableTotal: 100, scheduledTotal: 30, reservedAmount: 200, inProgressAmount: 0 });
  eq("정산 예정보다 큰 부족분", [big.deficit, big.coveredByScheduled, big.uncovered, big.scheduledNet], [100, 30, 70, 0]);

  console.log("── 관리자 지급 검증 ──");
  const pay = payoutCoverage(CSY, 10_881_542, true);
  eq("천송이 대기 출금 → 지급 가능", pay.ok, true);
  eq("확정 여유분(이 건 제외)", pay.availableRoom, 10_662_927);
  eq("확정분으로 나가는 금액", pay.fromAvailable, 10_662_927);
  eq("정산 예정 선차감", pay.fromScheduled, 218_615);
  eq("부족 없음", pay.shortfall, 0);

  const payOk = payoutCoverage({ ...CSY, inProgressAmount: 5_000_000 }, 5_000_000, true);
  eq("확정분만으로 충분 → 선차감 0", [payOk.ok, payOk.fromScheduled], [true, 0]);

  const payNo = payoutCoverage({ availableTotal: 1_000, scheduledTotal: 100, reservedAmount: 0, inProgressAmount: 2_000 }, 2_000, true);
  eq("정산 예정까지 모자람 → 막음", [payNo.ok, payNo.shortfall], [false, 900]);

  const payExact = payoutCoverage({ availableTotal: 1_000, scheduledTotal: 1_000, reservedAmount: 0, inProgressAmount: 2_000 }, 2_000, true);
  eq("정산 예정으로 딱 맞게 메움", [payExact.ok, payExact.fromScheduled, payExact.shortfall], [true, 1_000, 0]);

  // 다른 출금이 이미 확정분을 넘긴 상태(기존 부족분)면 정산 예정이 그쪽에 먼저 쓰인다
  const payPrior = payoutCoverage({ availableTotal: 1_000, scheduledTotal: 500, reservedAmount: 1_200, inProgressAmount: 300 }, 300, true);
  eq("기존 부족분 200 + 이번 300 = 정산 예정 500 소진", [payPrior.ok, payPrior.fromScheduled, payPrior.availableRoom], [true, 500, -200]);
  const payPrior2 = payoutCoverage({ availableTotal: 1_000, scheduledTotal: 400, reservedAmount: 1_200, inProgressAmount: 300 }, 300, true);
  eq("기존 부족분 때문에 모자람", [payPrior2.ok, payPrior2.shortfall], [false, 100]);

  console.log("── 취소 영향 ──");
  // 부족분이 없던 셀러가, 출금 신청 후 확정분 주문을 취소
  const base = { availableTotal: 10_000, scheduledTotal: 5_000, reservedAmount: 0, inProgressAmount: 10_000 };
  const r1 = cancelImpact(base, 3_000, "AVAILABLE");
  eq("확정분 취소 → 정산 예정 차감", [r1.level, r1.addedDeficit, r1.coveredByScheduled, r1.uncovered], ["FROM_SCHEDULED", 3_000, 3_000, 0]);
  eq("출금 가능 전·후", [r1.withdrawableBefore, r1.withdrawableAfter], [0, 0]);

  const r2 = cancelImpact(base, 3_000, "SCHEDULED");
  eq("정산 예정분 취소 → 출금 영향 없음", [r2.level, r2.addedDeficit, r2.scheduledAfter], ["OK", 0, 2_000]);

  const r3 = cancelImpact(base, 8_000, "AVAILABLE");
  eq("정산 예정까지 모자람", [r3.level, r3.coveredByScheduled, r3.uncovered], ["SHORTFALL", 5_000, 3_000]);

  const roomy = { availableTotal: 20_000, scheduledTotal: 0, reservedAmount: 0, inProgressAmount: 5_000 };
  const r4 = cancelImpact(roomy, 3_000, "AVAILABLE");
  eq("출금 가능 금액으로 감당", [r4.level, r4.withdrawableBefore, r4.withdrawableAfter], ["OK", 15_000, 12_000]);

  // 기존 부족분이 있는데 정산 예정분 주문 취소로 정산 예정이 모자라지는 경우
  const r5 = cancelImpact({ availableTotal: 0, scheduledTotal: 1_000, reservedAmount: 0, inProgressAmount: 800 }, 500, "SCHEDULED");
  eq("정산 예정 감소로 미충당 발생", [r5.level, r5.uncovered], ["SHORTFALL", 300]);

  // 이미 정산에서 빠진 주문(전액취소 요청 → 취소 진행중): 숫자 변화 없음, 현재 부족분만 보고
  const r6 = cancelImpact(CSY, 99_999, "EXCLUDED");
  eq("EXCLUDED → 차감 0, 현재 부족분 보고", [r6.level, r6.deduct, r6.coveredByScheduled], ["FROM_SCHEDULED", 0, 218_615]);
  const r7 = cancelImpact(roomy, 1_000, "EXCLUDED");
  eq("EXCLUDED + 부족분 없음 → OK", r7.level, "OK");

  console.log("── 부분취소 셀러 몫 ──");
  // 4.5% → 1 − 4.95% = 0.9505
  eq("상품 부분취소 130,000원", productPartialCancelDeduct(130_000, 4.5), 123_565);
  eq("카드 주문서 부분취소 130,000원 (전·후 차)", cardPartialCancelDeduct(260_000, 130_000, 4.5), 247_130 - 123_565);
  eq("카드 주문서 부분취소 반올림 일치", cardPartialCancelDeduct(89_000, 89_000, 4.5), Math.round(89_000 * 0.9505));
  eq("잔액 초과 취소 → 잔액분만", cardPartialCancelDeduct(50_000, 80_000, 4.5), Math.round(50_000 * 0.9505));

  console.log("── 안내 문구 ──");
  eq("OK → 빈 문구", cancelImpactMessage(r4, "seller"), "");
  const m1 = cancelImpactMessage(r1, "seller");
  ok("정산 예정 차감 문구", m1.includes("정산 예정 금액에서 3,000원이 차감됩니다"), m1);
  ok("진행중 출금 금액 표시", m1.includes("진행 중인 출금 신청 10,000원"), m1);
  const m2 = cancelImpactMessage(r3, "admin", "천송이쇼핑");
  ok("관리자 문구에 셀러명", m2.includes("천송이쇼핑 셀러의"), m2);
  ok("미충당 문구", m2.includes("3,000원이 부족합니다"), m2);

  console.log("── 코드 연결 확인 ──");
  const payouts = read("src/app/api/admin/payouts/route.ts");
  ok("관리자 지급 검증이 payoutCoverage 사용", payouts.includes("payoutCoverage(summary, Number(payout.amount), true)"));
  ok("예금주 확인 응답에 선차감 금액", payouts.includes("scheduledAdvance: cover.fromScheduled"));
  const cancelReq = read("src/app/api/orders/[id]/cancel-request/route.ts");
  ok("전액취소 감당 판단이 부호 유지 여유분 사용", cancelReq.includes("settlementHeadroom(summary)"));
  ok("잘린 출금가능액을 더하지 않음", !/summary\.withdrawableAmount\s*\+\s*\n?\s*summary\.scheduledTotal/.test(cancelReq));
  const settle = read("src/lib/settlement.ts");
  ok("정산 요약에 scheduledNetTotal", settle.includes("scheduledNetTotal: coverage.scheduledNet"));
  ok("셀러 새 출금 한도는 그대로(정산 예정 미포함)", settle.includes("const withdrawableAmount = Math.max(0, availableTotal - reservedAmount - inProgressAmount);"));
  for (const f of [
    "src/components/shared/ShopOrderManageModal.tsx",
    "src/components/shared/SellerOrdersTabs.tsx",
    "src/components/shared/OrderManagementClient.tsx",
    "src/app/(dashboard)/admin/social-orders/AdminSocialOrdersClient.tsx",
  ]) {
    ok(`${path.basename(f)} 에 취소 안내 연결`, read(f).includes("fetchCancelImpactMessage") || read(f).includes("useCancelImpactGate"));
  }

  console.log("──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}`);
  if (fail > 0) process.exit(1);
}

main();
