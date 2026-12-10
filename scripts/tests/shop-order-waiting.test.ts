/**
 * 품절주문대기 · 금액 거르기 검사
 *
 *   cd app && npx tsx ../scripts/tests/shop-order-waiting.test.ts
 *
 * 품절주문대기를 '진행 단계' 한 칸으로 두었더니, 그 건들이 '결제 대기' 칸에서
 * 통째로 사라졌다. 셀러가 결제 대기를 걸러 보면 보이지 않았다.
 * 단계가 아니라 성질(재고를 못 잡았다)이라 따로 떼어 진행 상태와 곱하게 바꿨다.
 *
 * 그 과정에서 조용히 깨질 수 있는 것들을 여기서 지킨다.
 *   · 품절주문대기 건이 결제 대기에 제대로 들어가는가
 *   · 금액 일괄 입력 대상에서는 여전히 빠지는가 (재고 없는데 입금 유도 금지)
 *   · 상세 화면의 품절주문대기 안내가 단계 판정에 딸려 사라지지 않았는가
 */

import {
  ORDER_STATUS_FILTERS,
  ORDER_STATUS_CANCELLED,
  AMOUNT_FILTERS,
  AMOUNT_FILTER_ANY,
  WAITING_FILTERS,
  WAITING_FILTER_ANY,
  WAITING_FILTER_ONLY,
  WAITING_FILTER_EXCLUDE,
  AMOUNT_FILTER_HAS,
  AMOUNT_FILTER_NONE,
  WAITING_LABEL,
  filterShopOrders,
  hasActiveFilter,
  hasAmountEntered,
  hasSellerMemo,
  isWaitingOrder,
  matchesAmountFilter,
  matchesWaitingFilter,
  orderStatusOf,
  orderSearchText,
  type ShopOrderSearchable,
} from "../../app/src/lib/shopOrderFilter";
import { SHIPPING_STATUS_AWAITING } from "../../app/src/lib/shopOrderForm";

import * as fs from "fs";
import * as path from "path";
const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  ok(label, a === b, `기대: ${b}\n      실제: ${a}`);
}

const mk = (o: Partial<ShopOrderSearchable> & { id: string }): ShopOrderSearchable => ({
  title: "주문서", name: "홍길동", ...o,
});

// 품절주문대기 + 아직 미입금
const waitingPending = mk({ id: "w1", isWaiting: true, paymentStatus: "PENDING" });
// 일반 미입금
const plainPending = mk({ id: "p1", paymentStatus: "PENDING" });
// 입금 완료
const paid = mk({ id: "d1", paymentStatus: "PAID" });
// 취소됨(원래 품절주문대기였던 건)
const cancelledWaiting = mk({ id: "c1", isWaiting: true, cancelStatus: "COMPLETED" });
// 금액이 정해진 미입금 건
const pendingWithAmount = mk({ id: "a1", paymentStatus: "PENDING", amount: 50000 });
// ★ 품절주문대기인데 금액까지 들어간 건 — 운영에 실제로 있다.
//   '금액 입력됨' 으로 걸러 모아보기를 열면 여기 섞여 인쇄물에 들어갔다.
const waitingWithAmount = mk({ id: "w2", isWaiting: true, paymentStatus: "PENDING", amount: 1000 });

function main() {
  console.log("\n── 품절주문대기는 단계가 아니다 ──────────────");

  eq("품절주문대기여도 단계는 '결제 대기'", orderStatusOf(waitingPending), SHIPPING_STATUS_AWAITING);
  eq("일반 미입금도 '결제 대기'", orderStatusOf(plainPending), SHIPPING_STATUS_AWAITING);
  eq("입금 완료는 '결제 완료'", orderStatusOf(paid), "PAID");
  eq("취소는 취소로", orderStatusOf(cancelledWaiting), ORDER_STATUS_CANCELLED);
  ok("진행 상태 칸에 품절주문대기가 없다",
    !ORDER_STATUS_FILTERS.some((f) => f.value === "WAITING"));

  // ★ 이것이 원래 문제였다 — 품절주문대기 건이 결제 대기에서 사라졌었다
  const list = [waitingPending, waitingWithAmount, plainPending, paid, cancelledWaiting, pendingWithAmount];
  eq(
    "결제 대기로 거르면 품절주문대기 건도 함께 나온다",
    filterShopOrders(list, { status: SHIPPING_STATUS_AWAITING }).map((o) => o.id),
    ["w1", "w2", "p1", "a1"],
  );

  console.log("\n── 품절주문대기 판정 ────────────────────────");

  ok("접수만 된 건은 품절주문대기", isWaitingOrder(waitingPending));
  ok("일반 건은 아니다", !isWaitingOrder(plainPending));
  ok("취소된 건은 품절주문대기로 세지 않는다", !isWaitingOrder(cancelledWaiting));
  ok("입금이 끝났으면 더 이상 대기가 아니다",
    !isWaitingOrder(mk({ id: "x", isWaiting: true, paymentStatus: "PAID" })));
  ok("옛 주문서(값 없음)는 대기가 아니다", !isWaitingOrder(mk({ id: "y" })));
  eq("화면에 쓰는 이름", WAITING_LABEL, "품절주문대기");

  console.log("\n── 빠른 거르기 ─────────────────────────────");

  eq("버튼은 '만' 과 '제외' 두 개", WAITING_FILTERS.map((f) => f.value), ["ONLY", "EXCLUDE"]);
  eq("이름", WAITING_FILTERS.map((f) => f.label), ["품절주문대기만", "품절주문대기 제외"]);

  ok("전체면 전부 통과", matchesWaitingFilter(plainPending, WAITING_FILTER_ANY));
  ok("'만' 은 품절주문대기만", matchesWaitingFilter(waitingPending, WAITING_FILTER_ONLY));
  ok("'만' 은 일반 건을 뺀다", !matchesWaitingFilter(plainPending, WAITING_FILTER_ONLY));
  ok("'제외' 는 품절주문대기를 뺀다", !matchesWaitingFilter(waitingPending, WAITING_FILTER_EXCLUDE));
  ok("'제외' 는 일반 건을 남긴다", matchesWaitingFilter(plainPending, WAITING_FILTER_EXCLUDE));
  eq(
    "품절주문대기만 보기",
    filterShopOrders(list, { waiting: WAITING_FILTER_ONLY }).map((o) => o.id),
    ["w1", "w2"],
  );
  eq(
    "품절주문대기 빼고 보기",
    filterShopOrders(list, { waiting: WAITING_FILTER_EXCLUDE }).map((o) => o.id),
    ["p1", "d1", "c1", "a1"],
  );

  console.log("\n── 금액 입력 여부 ───────────────────────────");

  ok("금액이 있으면 입력됨", hasAmountEntered(pendingWithAmount));
  ok("0원은 아직 안 정한 것", !hasAmountEntered(mk({ id: "z", amount: 0 })));
  ok("값이 없으면 안 정한 것", !hasAmountEntered(plainPending));
  ok("음수도 안 정한 것으로 본다", !hasAmountEntered(mk({ id: "z2", amount: -1 })));
  ok("전체는 모두 통과", matchesAmountFilter(plainPending, AMOUNT_FILTER_ANY));
  ok("입력됨 거르기", matchesAmountFilter(pendingWithAmount, AMOUNT_FILTER_HAS));
  ok("미입력 거르기", matchesAmountFilter(plainPending, AMOUNT_FILTER_NONE));
  eq("거르기 버튼은 두 개", AMOUNT_FILTERS.map((f) => f.value), ["HAS", "NONE"]);
  eq(
    "금액 입력된 건만",
    filterShopOrders(list, { amount: AMOUNT_FILTER_HAS }).map((o) => o.id),
    ["w2", "a1"],
  );
  eq(
    "금액 미입력 건만",
    filterShopOrders(list, { amount: AMOUNT_FILTER_NONE }).map((o) => o.id),
    ["w1", "p1", "d1", "c1"],
  );

  console.log("\n── 조건이 겹칠 때 (그리고로 묶인다) ─────────");

  eq(
    "결제 대기 + 품절주문대기만",
    filterShopOrders(list, { status: SHIPPING_STATUS_AWAITING, waiting: WAITING_FILTER_ONLY }).map((o) => o.id),
    ["w1", "w2"],
  );
  eq(
    "결제 대기 + 금액 미입력",
    filterShopOrders(list, { status: SHIPPING_STATUS_AWAITING, amount: AMOUNT_FILTER_NONE }).map((o) => o.id),
    ["w1", "p1"],
  );
  // ★ 사장님이 물어보신 바로 그 경우 — 예전에는 여기서 품절주문대기가 섞여 나왔다
  eq(
    "'금액 입력됨' 만 걸면 품절주문대기도 섞인다(금액만 보므로)",
    filterShopOrders(list, { amount: AMOUNT_FILTER_HAS }).map((o) => o.id),
    ["w2", "a1"],
  );
  eq(
    "★ '품절주문대기 제외' + '금액 입력됨' → 보낼 수 있는 건만",
    filterShopOrders(list, { waiting: WAITING_FILTER_EXCLUDE, amount: AMOUNT_FILTER_HAS }).map((o) => o.id),
    ["a1"],
  );
  eq(
    "품절주문대기만 + 금액 미입력",
    filterShopOrders(list, { waiting: WAITING_FILTER_ONLY, amount: AMOUNT_FILTER_NONE }).map((o) => o.id),
    ["w1"],
  );

  console.log("\n── 초기화 버튼 노출 판정 ────────────────────");

  ok("아무 것도 안 걸면 비활성", !hasActiveFilter({}));
  ok("'만' 을 켜면 활성", hasActiveFilter({ waiting: WAITING_FILTER_ONLY }));
  ok("'제외' 를 켜도 활성", hasActiveFilter({ waiting: WAITING_FILTER_EXCLUDE }));
  ok("전체(ANY)는 비활성", !hasActiveFilter({ waiting: WAITING_FILTER_ANY }));
  ok("금액 거르기를 켜면 활성", hasActiveFilter({ amount: AMOUNT_FILTER_HAS }));
  ok("전체(ANY)는 비활성", !hasActiveFilter({ amount: AMOUNT_FILTER_ANY }));

  console.log("\n── 메모 ─────────────────────────────────────");

  ok("메모가 있으면 참", hasSellerMemo(mk({ id: "m1", sellerMemo: "내일 발송" })));
  ok("공백만 있으면 거짓", !hasSellerMemo(mk({ id: "m2", sellerMemo: "   " })));
  ok("값이 없으면 거짓", !hasSellerMemo(plainPending));
  // 메모는 버튼 대신 검색으로 찾는다 — 검색 대상에 들어가야 한다
  ok("메모가 검색 대상에 들어간다",
    orderSearchText(mk({ id: "m3", sellerMemo: "내일발송" })).includes("내일발송"));

  console.log("\n── 화면에 실제로 반영됐는가 ─────────────────");

  const tabs = read("src/components/shared/SellerOrdersTabs.tsx");
  // 이름이 "빠른 거르기" → "세부 조건" 으로 바뀌었다 (fbbcd16)
  ok("세부 조건(거르기) 줄이 있다", tabs.includes("세부 조건") || tabs.includes("빠른 거르기"));
  ok("품절주문대기 버튼 두 개", tabs.includes("WAITING_FILTERS.map"));
  ok("제외 버튼이 있다", tabs.includes("setWaitingFilter"));
  // 재고는 '간편 상품' 에서만 쓰므로, 대기 건이 없는 셀러에게는 버튼이 뜨면 안 된다
  ok("대기 건이 있을 때만 버튼을 보여준다",
    /waitingCount > 0 \|\| waitingFilter !== WAITING_FILTER_ANY/.test(tabs));
  // 켜 둔 상태에서 0건이 되어도 끌 수 있어야 한다
  ok("이미 켜 두었으면 0건이어도 버튼이 남는다",
    tabs.includes("waitingFilter !== WAITING_FILTER_ANY"));
  // 금액 거르기는 조건 없이 자기 블록으로 열린다 — 세 방식 모두에서 쓰는 값이다
  ok("금액 거르기는 항상 보인다(모든 방식에서 쓴다)",
    tabs.includes("{AMOUNT_FILTERS.map("));
  ok("금액 거르기 버튼", tabs.includes("AMOUNT_FILTERS.map"));
  ok("배지가 주문서 제목 옆에 있다",
    /주문서 — 제목 \+ 품절주문대기 배지 \+ 금액/.test(tabs));
  ok("메모 아이콘을 표시한다", tabs.includes("hasSellerMemo(o as any)"));
  ok("진행 상태 배지에서 품절주문대기를 빼냈다", !tabs.includes('return "대기";'));
  // ★ 금액 일괄 입력에서 품절주문대기를 빼는 것은 이제 명시적으로 해야 한다
  ok("금액 일괄 입력에서 품절주문대기 제외",
    /editable[\s\S]{0,400}!isWaitingOrder\(o as any\)/.test(tabs));
  ok("모아보기에 금액 건수 안내", tabs.includes("금액 입력됨 ${amountFilled}건"));
  ok("인쇄물 금액 미입력은 '미정'", tabs.includes('"미정"'));
  ok("인쇄물에 품절주문대기 표기", tabs.includes("(품절주문대기)"));

  // ★ 단계 판정을 바꾸면서 상세 화면 안내가 조용히 사라질 뻔했다
  const modal = read("src/components/shared/ShopOrderManageModal.tsx");
  ok("상세 화면이 단계가 아니라 성질을 본다", modal.includes("isWaitingOrder({"));
  ok("옛 판정(stage === WAITING)이 남아있지 않다",
    !modal.includes("stage === ORDER_STATUS_WAITING"));
  ok("상세 화면 문구도 품절주문대기", modal.includes("품절주문대기"));

  console.log("\n── 최고관리자 화면 ──────────────────────────");

  const adminApi = read("src/app/api/admin/social-orders/route.ts");
  ok("관리자 API 가 isWaiting 을 내려준다", adminApi.includes("isWaiting: r.isWaiting === true"));
  ok("접수 시각도 함께", adminApi.includes("waitingAt:"));
  const admin = read("src/app/(dashboard)/admin/social-orders/AdminSocialOrdersClient.tsx");
  ok("관리자 화면이 값을 받는다", admin.includes("isWaiting?: boolean | null"));
  ok("관리자 화면에 배지가 있다", admin.includes("품절주문대기"));
  ok("결제 상태 대기를 구분해 표기", admin.includes('isCard ? "결제 대기" : "입금 대기"'));
  ok("무슨 대기인지 모를 문구가 남아있지 않다", !/:\s*"대기"\}/.test(admin));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
