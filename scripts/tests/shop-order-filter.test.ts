/**
 * 주문서 목록 검색·필터 테스트
 *
 *   cd app && npx tsx ../scripts/tests/shop-order-filter.test.ts
 *
 * 셀러가 특정 주문서를 찾는 유일한 수단이라, 조용히 어긋나면
 * "주문서가 사라졌다" 로 보인다. 필터가 건을 잘못 빼는 것을 막는 게 목적.
 */

import {
  ORDER_STATUS_FILTERS,
  canChooseDeliveryStage,
  filterShopOrders,
  hasActiveFilter,
  isCancelledOrder,
  isPaidOrder,
  matchesOrderStatusFilter,
  matchesShopOrderQuery,
  orderStatusFilterLabel,
  orderStatusOf,
} from "../../app/src/lib/shopOrderFilter";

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

const o = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  title: "08.27 슈니(김영희) 주문건",
  name: "김영희",
  depositorName: "김영희",
  phone: "010-1234-5678",
  address: "(06236) 서울 강남구 테헤란로 1길 2",
  snsPlatform: "YouTube",
  snsHandle: "@shuni",
  snsNickname: "슈니",
  snsAccounts: [{ platform: "YouTube", handle: "@shuni" }],
  amount: 187000,
  paymentStatus: "PENDING",
  shippingStatus: "AWAITING_PAYMENT",
  cancelStatus: null,
  status: null,
  ...over,
});

function main() {
  console.log("\n── 텍스트 검색 ──────────────────────────────");

  ok("빈 검색어는 전부 통과", matchesShopOrderQuery(o(), ""));
  ok("공백만 있어도 전부 통과", matchesShopOrderQuery(o(), "   "));
  ok("구매자 이름", matchesShopOrderQuery(o(), "김영희"));
  ok("이름 일부", matchesShopOrderQuery(o(), "영희"));
  ok("닉네임", matchesShopOrderQuery(o(), "슈니"));
  ok("주문서 제목(날짜)", matchesShopOrderQuery(o(), "08.27"));
  ok("주소", matchesShopOrderQuery(o(), "테헤란로"));
  ok("SNS 핸들", matchesShopOrderQuery(o(), "@shuni"));
  ok("영문 대소문자 무시", matchesShopOrderQuery(o(), "YOUTUBE"));
  ok("금액", matchesShopOrderQuery(o(), "187000"));
  ok("없는 말은 안 걸린다", !matchesShopOrderQuery(o(), "박철수"));

  console.log("\n── 전화번호 (하이픈 유무) ────────────────────");

  ok("하이픈 그대로", matchesShopOrderQuery(o(), "010-1234-5678"));
  ok("하이픈 없이 전체", matchesShopOrderQuery(o(), "01012345678"));
  ok("뒤 4자리", matchesShopOrderQuery(o(), "5678"));
  ok("중간 4자리", matchesShopOrderQuery(o(), "1234"));
  ok("다른 번호는 안 걸린다", !matchesShopOrderQuery(o(), "99999999"));
  ok(
    "저장이 하이픈 없이 돼 있어도 하이픈으로 찾힌다",
    matchesShopOrderQuery(o({ phone: "01012345678" }), "010-1234-5678"),
  );

  console.log("\n── 낱말 여러 개는 AND ────────────────────────");

  ok("두 낱말 모두 있으면 통과", matchesShopOrderQuery(o(), "김영희 유튜브".replace("유튜브", "youtube")));
  ok("하나라도 없으면 탈락", !matchesShopOrderQuery(o(), "김영희 박철수"));

  console.log("\n── 값이 비어 있어도 터지지 않는다 ────────────");

  const bare = { id: "x" };
  ok("빈 주문서 + 빈 검색어", matchesShopOrderQuery(bare, ""));
  ok("빈 주문서 + 검색어는 탈락", !matchesShopOrderQuery(bare, "김영희"));
  ok("snsAccounts 가 null 이어도 동작", matchesShopOrderQuery(o({ snsAccounts: null }), "김영희"));

  console.log("\n── 진행 상태는 정확히 한 칸 ──────────────────");

  const awaiting = o();
  const paid = o({ paymentStatus: "PAID", shippingStatus: "PAID" });
  const confirmed = o({ status: "CONFIRMED", shippingStatus: "PAID" });
  const shipping = o({ paymentStatus: "PAID", shippingStatus: "SHIPPING" });
  const delivered = o({ paymentStatus: "PAID", shippingStatus: "DELIVERED" });
  const cancelled = o({ paymentStatus: "PAID", shippingStatus: "SHIPPING", cancelStatus: "COMPLETED" });

  eq("작성 직후는 결제 대기", orderStatusOf(awaiting), "AWAITING_PAYMENT");
  eq("결제되면 결제 완료", orderStatusOf(paid), "PAID");
  eq("배송중", orderStatusOf(shipping), "SHIPPING");
  eq("배송 완료", orderStatusOf(delivered), "DELIVERED");
  eq("취소는 어느 단계였든 취소됨", orderStatusOf(cancelled), "CANCELLED");

  ok("PAID 는 결제완료로 본다", isPaidOrder(paid));
  ok("status=CONFIRMED 도 결제완료", isPaidOrder(confirmed));
  ok("취소된 건은 결제완료가 아니다", !isPaidOrder(cancelled));
  ok("취소 판정", isCancelledOrder(cancelled) && !isCancelledOrder(paid));
  ok("취소 요청중은 아직 취소가 아니다", !isCancelledOrder(o({ cancelStatus: "REQUESTED" })));
  eq("취소 요청중은 원래 단계에 남는다",
    orderStatusOf(o({ paymentStatus: "PAID", shippingStatus: "SHIPPING", cancelStatus: "REQUESTED" })),
    "SHIPPING");

  console.log("\n── ★ 결제 전에는 절대 배송 단계에 있을 수 없다 ─");

  // 실제로 있었던 사고: 배포 직전 접수분 13건이 '배송 대기' 로 저장됐다.
  // 저장값이 어긋나도 화면은 '결제 대기' 로 보여야 한다.
  eq("미결제 + 배송 대기로 저장됨 → 결제 대기",
    orderStatusOf(o({ shippingStatus: "PENDING" })), "AWAITING_PAYMENT");
  eq("미결제 + 배송중으로 저장됨 → 결제 대기",
    orderStatusOf(o({ shippingStatus: "SHIPPING" })), "AWAITING_PAYMENT");
  eq("미결제 + 배송 완료로 저장됨 → 결제 대기",
    orderStatusOf(o({ shippingStatus: "DELIVERED" })), "AWAITING_PAYMENT");
  eq("미결제 + 결제 완료로 저장됨 → 결제 대기(저장값 무시)",
    orderStatusOf(o({ shippingStatus: "PAID" })), "AWAITING_PAYMENT");
  eq("값 없음 + 미결제 → 결제 대기", orderStatusOf(o({ shippingStatus: null })), "AWAITING_PAYMENT");
  eq("모르는 값 + 미결제 → 결제 대기",
    orderStatusOf(o({ shippingStatus: "WHATEVER" })), "AWAITING_PAYMENT");

  console.log("\n── 결제 후에만 배송 단계를 인정한다 ──────────");

  eq("결제됨 + 값 없음 → 결제 완료",
    orderStatusOf(o({ shippingStatus: null, paymentStatus: "PAID" })), "PAID");
  eq("결제됨 + 배송 대기 → 배송 대기",
    orderStatusOf(o({ shippingStatus: "PENDING", paymentStatus: "PAID" })), "PENDING");
  eq("결제됨 + 배송중 → 배송중",
    orderStatusOf(o({ shippingStatus: "SHIPPING", paymentStatus: "PAID" })), "SHIPPING");
  eq("주문확정(CONFIRMED)만 있어도 결제로 본다",
    orderStatusOf(o({ shippingStatus: "SHIPPING", status: "CONFIRMED" })), "SHIPPING");
  eq("결제됨 + 모르는 값 → 결제 완료",
    orderStatusOf(o({ shippingStatus: "WHATEVER", paymentStatus: "PAID" })), "PAID");

  console.log("\n── 배송 단계를 고를 수 있는가 ────────────────");

  ok("미결제면 못 고른다", !canChooseDeliveryStage(o()));
  ok("결제되면 고를 수 있다", canChooseDeliveryStage(o({ paymentStatus: "PAID" })));
  ok("주문확정만 있어도 고를 수 있다", canChooseDeliveryStage(o({ status: "CONFIRMED" })));
  ok("취소된 건은 못 고른다",
    !canChooseDeliveryStage(o({ paymentStatus: "PAID", cancelStatus: "COMPLETED" })));
  ok("취소 요청중은 아직 고를 수 있다",
    canChooseDeliveryStage(o({ paymentStatus: "PAID", cancelStatus: "REQUESTED" })));

  console.log("\n── 필터 한 칸 판정 ───────────────────────────");

  ok("전체는 다 통과", matchesOrderStatusFilter(cancelled, "ALL"));
  ok("빈 값도 전체로 본다", matchesOrderStatusFilter(cancelled, ""));
  ok("결제 대기 칸", matchesOrderStatusFilter(awaiting, "AWAITING_PAYMENT"));
  ok("결제 대기 칸에 결제된 건은 안 잡힌다", !matchesOrderStatusFilter(paid, "AWAITING_PAYMENT"));
  ok("결제 완료 칸", matchesOrderStatusFilter(paid, "PAID"));
  ok("결제 완료 칸에 배송중 건은 안 잡힌다", !matchesOrderStatusFilter(shipping, "PAID"));
  ok("배송중 칸", matchesOrderStatusFilter(shipping, "SHIPPING"));
  ok("취소됨 칸", matchesOrderStatusFilter(cancelled, "CANCELLED"));
  ok("취소된 건은 배송중 칸에 안 잡힌다", !matchesOrderStatusFilter(cancelled, "SHIPPING"));
  ok("취소된 건은 결제 완료 칸에도 안 잡힌다", !matchesOrderStatusFilter(cancelled, "PAID"));

  console.log("\n── 필터 목록 구성 ────────────────────────────");

  // 품절주문대기는 '단계' 가 아니라 성질이라 진행 상태에서 빠졌다(빠른 거르기로 이동)
  eq("전체 + 6단계 + 취소 = 8칸", ORDER_STATUS_FILTERS.length, 8);
  eq("순서", ORDER_STATUS_FILTERS.map((f) => f.value),
    ["ALL", "AWAITING_PAYMENT", "PAID", "PENDING", "PREPARING", "SHIPPING", "DELIVERED", "CANCELLED"]);
  ok("진행 상태에 품절주문대기가 없다",
    !ORDER_STATUS_FILTERS.some((f) => f.value === "WAITING"));
  eq("카드 탭 라벨", orderStatusFilterLabel("결제 대기", true), "결제 대기");
  eq("계좌 탭은 '입금' 으로", orderStatusFilterLabel("결제 대기", false), "입금 대기");
  eq("계좌 탭 완료 라벨", orderStatusFilterLabel("결제 완료", false), "입금 완료");
  eq("배송 라벨은 그대로", orderStatusFilterLabel("배송중", false), "배송중");
  eq("취소 라벨은 그대로", orderStatusFilterLabel("취소됨", false), "취소됨");

  // ★ 한 주문서는 '전체' 를 빼면 정확히 한 칸에만 속해야 한다
  for (const [name, row] of [["결제대기", awaiting], ["결제완료", paid], ["배송중", shipping],
                             ["배송완료", delivered], ["취소", cancelled]] as const) {
    const hits = ORDER_STATUS_FILTERS.filter((f) => f.value !== "ALL")
      .filter((f) => matchesOrderStatusFilter(row, f.value));
    eq(`${name} 건은 딱 한 칸에만 속한다`, hits.length, 1);
  }

  console.log("\n── 합쳐서 걸기 ───────────────────────────────");

  const list = [
    o({ id: "1", title: "08.27 김영희 주문건", name: "김영희", depositorName: "김영희",
        snsNickname: "김영희", paymentStatus: "PAID", shippingStatus: "PAID" }),
    o({ id: "2", title: "08.27 박철수 주문건", name: "박철수", depositorName: "박철수",
        snsNickname: "박철수", paymentStatus: "PENDING", shippingStatus: "AWAITING_PAYMENT" }),
    o({ id: "3", title: "08.27 김영희 주문건", name: "김영희", depositorName: "김영희",
        snsNickname: "김영희", paymentStatus: "PAID", shippingStatus: "SHIPPING" }),
    o({ id: "4", title: "08.27 이민지 주문건", name: "이민지", depositorName: "이민지",
        snsNickname: "이민지", paymentStatus: "PAID", cancelStatus: "COMPLETED", shippingStatus: "SHIPPING" }),
  ];

  eq("조건 없으면 전부", filterShopOrders(list, {}).length, 4);
  eq("이름으로", filterShopOrders(list, { query: "김영희" }).map((x) => x.id), ["1", "3"]);
  eq("결제완료만", filterShopOrders(list, { status: "PAID" }).map((x) => x.id), ["1"]);
  eq("결제대기만", filterShopOrders(list, { status: "AWAITING_PAYMENT" }).map((x) => x.id), ["2"]);
  eq("취소만", filterShopOrders(list, { status: "CANCELLED" }).map((x) => x.id), ["4"]);
  eq("배송중만", filterShopOrders(list, { status: "SHIPPING" }).map((x) => x.id), ["3"]);
  eq(
    "이름 + 배송중",
    filterShopOrders(list, { query: "김영희", status: "SHIPPING" }).map((x) => x.id),
    ["3"],
  );
  eq(
    "맞는 게 없으면 빈 목록",
    filterShopOrders(list, { query: "김영희", status: "DELIVERED" }).length,
    0,
  );
  ok("원본 순서가 유지된다", filterShopOrders(list, { status: "ALL" })[0].id === "1");
  ok("원본 배열을 건드리지 않는다", list.length === 4);

  console.log("\n── 필터 활성 판정 ────────────────────────────");

  ok("아무것도 없으면 비활성", !hasActiveFilter({}));
  ok("전부 ALL 이면 비활성", !hasActiveFilter({ query: "", status: "ALL" }));
  ok("공백 검색어는 비활성", !hasActiveFilter({ query: "   " }));
  ok("검색어가 있으면 활성", hasActiveFilter({ query: "김" }));
  ok("상태 필터가 걸리면 활성", hasActiveFilter({ status: "PAID" }));
  ok("취소 필터도 활성", hasActiveFilter({ status: "CANCELLED" }));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
