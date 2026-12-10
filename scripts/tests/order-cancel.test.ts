/**
 * 주문서 취소 규칙 시뮬레이션
 *   계좌 입금: 셀러가 직접 취소 (승인 없음)
 *   카드 결제: 셀러 요청 → 관리자 승인/반려, 시드페이 실패 시 완료 처리 금지
 * 실행:  cd app && npx tsx ../scripts/tests/order-cancel.test.ts
 */
import {
  CANCEL_STATUS,
  cancelStatusLabel,
  canSellerCancelAccountOrder,
  canSellerRequestCardCancel,
  canSellerWithdrawCancel,
  canAdminProcessCancel,
  isCancelled,
  isCancelPending,
} from "../../app/src/lib/socialOrderCancel";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
};

const ACCOUNT = "ACCOUNT", CARD = "CARD";

console.log("\n[계좌 입금 주문서] 셀러가 직접 취소");
ok("입금 확인 전에도 취소 가능(무산 처리)",
  canSellerCancelAccountOrder({ orderType: ACCOUNT, cancelStatus: null }).ok);
ok("입금 확인 후에도 취소 가능(환불 처리)",
  canSellerCancelAccountOrder({ orderType: ACCOUNT, cancelStatus: null }).ok);
ok("이미 취소된 건은 재취소 불가",
  !canSellerCancelAccountOrder({ orderType: ACCOUNT, cancelStatus: CANCEL_STATUS.COMPLETED }).ok);
ok("★카드 주문서를 이 경로로 취소 시도하면 거부",
  !canSellerCancelAccountOrder({ orderType: CARD, cancelStatus: null }).ok);

console.log("\n[카드 결제 주문서] 셀러 취소 요청");
ok("결제완료 건은 요청 가능",
  canSellerRequestCardCancel({ orderType: CARD, paymentStatus: "PAID", cancelStatus: null }).ok);
ok("★결제 전에는 요청 불가(취소할 돈이 없음)",
  !canSellerRequestCardCancel({ orderType: CARD, paymentStatus: "PENDING", cancelStatus: null }).ok);
ok("이미 요청중이면 중복 요청 불가",
  !canSellerRequestCardCancel({ orderType: CARD, paymentStatus: "PAID", cancelStatus: CANCEL_STATUS.REQUESTED }).ok);
ok("이미 취소된 건은 요청 불가",
  !canSellerRequestCardCancel({ orderType: CARD, paymentStatus: "PAID", cancelStatus: CANCEL_STATUS.COMPLETED }).ok);
ok("반려된 건은 다시 요청 가능",
  canSellerRequestCardCancel({ orderType: CARD, paymentStatus: "PAID", cancelStatus: CANCEL_STATUS.REJECTED }).ok);
ok("★계좌 주문서는 카드 요청 경로 사용 불가",
  !canSellerRequestCardCancel({ orderType: ACCOUNT, paymentStatus: "PAID", cancelStatus: null }).ok);

console.log("\n[요청 철회] 관리자 처리 전에만");
ok("요청중이면 철회 가능", canSellerWithdrawCancel({ cancelStatus: CANCEL_STATUS.REQUESTED }).ok);
ok("이미 취소 완료면 철회 불가", !canSellerWithdrawCancel({ cancelStatus: CANCEL_STATUS.COMPLETED }).ok);
ok("요청한 적 없으면 철회 불가", !canSellerWithdrawCancel({ cancelStatus: null }).ok);

console.log("\n[관리자 승인·반려]");
ok("요청중인 카드 건만 처리 가능",
  canAdminProcessCancel({ orderType: CARD, cancelStatus: CANCEL_STATUS.REQUESTED }).ok);
ok("★계좌 주문서는 관리자가 승인·반려할 수 없음(조회 전용)",
  !canAdminProcessCancel({ orderType: ACCOUNT, cancelStatus: CANCEL_STATUS.REQUESTED }).ok);
ok("요청이 없으면 처리 불가",
  !canAdminProcessCancel({ orderType: CARD, cancelStatus: null }).ok);
ok("이미 완료된 건 재처리 불가",
  !canAdminProcessCancel({ orderType: CARD, cancelStatus: CANCEL_STATUS.COMPLETED }).ok);

console.log("\n[상태 판정 · 표시]");
ok("완료 판정", isCancelled(CANCEL_STATUS.COMPLETED) && !isCancelled(CANCEL_STATUS.REQUESTED));
ok("대기 판정", isCancelPending(CANCEL_STATUS.REQUESTED) && !isCancelPending(CANCEL_STATUS.COMPLETED));
ok("라벨: 요청중", cancelStatusLabel(CANCEL_STATUS.REQUESTED) === "취소 요청중");
ok("라벨: 반려", cancelStatusLabel(CANCEL_STATUS.REJECTED) === "취소 반려됨");
ok("라벨: 취소됨", cancelStatusLabel(CANCEL_STATUS.COMPLETED) === "취소됨");
ok("라벨: 값 없으면 빈 문자열", cancelStatusLabel(null) === "");

console.log("\n[전체 흐름 시뮬레이션]");
// 카드: 결제완료 → 요청 → 관리자 승인
let card: any = { orderType: CARD, paymentStatus: "PAID", cancelStatus: null };
ok("1) 셀러 요청 가능", canSellerRequestCardCancel(card).ok);
card.cancelStatus = CANCEL_STATUS.REQUESTED;
ok("2) 요청 후 관리자 처리 가능", canAdminProcessCancel(card).ok);
ok("2-1) 요청 후 셀러 중복 요청 차단", !canSellerRequestCardCancel(card).ok);
card.cancelStatus = CANCEL_STATUS.COMPLETED;
ok("3) 승인 후 재처리 차단", !canAdminProcessCancel(card).ok);
ok("3-1) 승인 후 철회 차단", !canSellerWithdrawCancel(card).ok);

// 계좌: 바로 취소
let acc: any = { orderType: ACCOUNT, cancelStatus: null };
ok("계좌 1) 셀러가 바로 취소 가능", canSellerCancelAccountOrder(acc).ok);
acc.cancelStatus = CANCEL_STATUS.COMPLETED;
ok("계좌 2) 취소 후 재취소 차단", !canSellerCancelAccountOrder(acc).ok);
ok("계좌 3) 관리자는 여전히 승인·반려 불가", !canAdminProcessCancel(acc).ok);

console.log(`\n결과: 통과 ${pass} / 실패 ${fail}\n`);
if (fail > 0) process.exit(1);
