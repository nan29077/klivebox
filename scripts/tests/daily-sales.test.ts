/**
 * 대시보드 매출 캘린더 집계 · 최근 주문 이동 주소 검사
 *
 *   cd app && npx tsx ../scripts/tests/daily-sales.test.ts
 *
 * 기준 (2026-11-16 확정): K 라이브 박스 결제망 결제는 결제수단과 관계없이 모두 포함
 * (카드·간편계좌·기타), 계좌입금 주문서만 제외. 결제 시각 한국시간, 부분취소 차감, 전액취소 제외.
 */

import * as fs from "fs";
import * as path from "path";
import {
  aggregateMonth,
  isAccountShopOrder,
  kstMonthRange,
  kstYmd,
  productPayGroup,
  productSaleRecord,
  shopOrderPayGroup,
  shopOrderSaleRecord,
  shortWon,
  sumDays,
  daysInMonth,
  isValidMonth,
} from "../../app/src/lib/dailySales";
import { recentOrderHref, productToRecent, cardToRecent } from "../../app/src/lib/recentOrders";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++; else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, a: unknown, b: unknown) {
  ok(label, JSON.stringify(a) === JSON.stringify(b), `받은 값 ${JSON.stringify(a)} / 기대 ${JSON.stringify(b)}`);
}

function main() {
  console.log("── 한국시간 날짜 ──");
  eq("UTC 14:59 → 같은 날", kstYmd(new Date("2026-11-15T14:59:59Z")), "2026-11-15");
  eq("UTC 15:00 → 다음 날 0시", kstYmd(new Date("2026-11-15T15:00:00Z")), "2026-11-16");
  const r = kstMonthRange("2026-11");
  eq("11월 범위", [r.start.toISOString(), r.end.toISOString()], ["2026-10-31T15:00:00.000Z", "2026-11-30T15:00:00.000Z"]);
  eq("12월 → 다음 해 1월 경계", kstMonthRange("2026-12").end.toISOString(), "2026-12-31T15:00:00.000Z");
  eq("2월 일수(평년)", daysInMonth("2026-02"), 28);
  eq("월 형식 검사", [isValidMonth("2026-11"), isValidMonth("2026-13"), isValidMonth("26-11"), isValidMonth("x")], [true, false, false, false]);

  console.log("── 결제수단 묶음 ──");
  eq("상품 카드", productPayGroup("CARD", "seedpay"), "CARD");
  eq("상품 간편계좌(ONGI)", productPayGroup("BANK", "ongi"), "BANK");
  eq("상품 가상계좌", productPayGroup("VBANK", null), "BANK");
  eq("상품 결제수단 없음 + ONGI", productPayGroup(null, "ongi"), "BANK");
  eq("상품 네이버페이 → 카드·간편결제", productPayGroup("NAVER", "seedpay"), "CARD");
  eq("상품 알리페이 → 기타", productPayGroup("ALIPAY", "aron"), "OTHER");
  eq("주문서 PG 없음(옛 건) → 카드", shopOrderPayGroup(null), "CARD");
  eq("주문서 시드페이", shopOrderPayGroup("SEEDPAY"), "CARD");
  eq("주문서 내통장결제(HECTO) → 간편계좌", shopOrderPayGroup("HECTO"), "BANK");
  eq("주문서 ONGI → 간편계좌", shopOrderPayGroup("ongi"), "BANK");
  eq("주문서 간편결제(카드)", shopOrderPayGroup("COMPAY"), "CARD");

  console.log("── 포함·제외 ──");
  eq("계좌입금 주문서만 제외", [isAccountShopOrder("ACCOUNT"), isAccountShopOrder(null), isAccountShopOrder("CARD"), isAccountShopOrder("BANK")], [true, true, false, false]);
  eq("계좌입금 주문서 → 집계 안 함", shopOrderSaleRecord({ orderType: "ACCOUNT", amount: 50000, paymentStatus: "PAID", paidAt: "2026-11-10T03:00:00Z" }), null);
  const bankShop = shopOrderSaleRecord({ orderType: "CARD", amount: 70000, paymentStatus: "PAID", pgProvider: "HECTO", paidAt: "2026-11-10T03:00:00Z" });
  eq("간편계좌 주문서 → 포함(BANK)", [bankShop?.group, bankShop?.amount], ["BANK", 70000]);
  const newType = shopOrderSaleRecord({ orderType: "EASY_TRANSFER", amount: 10000, paymentStatus: "PAID", paidAt: "2026-11-10T03:00:00Z" });
  ok("새 주문서 유형도 자동 포함", newType !== null && newType.amount === 10000);
  eq("결제 전 주문서 제외", shopOrderSaleRecord({ orderType: "CARD", amount: 10000, paymentStatus: "PENDING", paidAt: null, createdAt: "2026-11-10T03:00:00Z" }), null);
  const partial = shopOrderSaleRecord({ orderType: "CARD", amount: 130000, partialCancelledAmount: 30000, paymentStatus: "PAID", paidAt: "2026-11-10T03:00:00Z" });
  eq("부분취소 차감", [partial?.amount, partial?.partialCancelled], [100000, 30000]);
  const cancelledShop = shopOrderSaleRecord({ orderType: "CARD", amount: 59000, paymentStatus: "REFUNDED", cancelStatus: "COMPLETED", paidAt: "2026-10-24T13:56:34Z" });
  eq("전액취소 주문서 → 매출 0, 취소 건", [cancelledShop?.amount, cancelledShop?.cancelled, cancelledShop?.cancelledAmount], [0, true, 59000]);

  eq("결제 실패 상품주문 제외", productSaleRecord({ status: "CANCELLED", paymentStatus: "FAILED", finalAmount: 98000, createdAt: "2026-11-01T00:00:00Z" }), null);
  const bankOrder = productSaleRecord({ status: "PAID", paymentStatus: "COMPLETED", finalAmount: 45000, paymentMethod: "BANK", pgProvider: "ongi", paidAt: "2026-11-02T00:00:00Z", createdAt: "2026-11-02T00:00:00Z" });
  eq("간편계좌 상품주문 → 포함(BANK)", [bankOrder?.group, bankOrder?.amount], ["BANK", 45000]);
  const refunded = productSaleRecord({ status: "CANCELLED", paymentStatus: "REFUNDED", finalAmount: 158000, pgTid: "T1", paidAt: "2026-11-03T00:00:00Z", createdAt: "2026-11-03T00:00:00Z" });
  eq("환불된 상품주문 → 취소 건", [refunded?.cancelled, refunded?.cancelledAmount], [true, 158000]);
  const pc = productSaleRecord({ status: "DELIVERED", paymentStatus: "COMPLETED", finalAmount: 100000, partialCancelAmount: 20000, paidAt: "2026-11-03T00:00:00Z", createdAt: "2026-11-03T00:00:00Z" });
  eq("상품주문 부분취소 차감", pc?.amount, 80000);

  console.log("── 월 집계 ──");
  const month = aggregateMonth(
    [
      bankShop, partial, bankOrder, pc, refunded,
      shopOrderSaleRecord({ orderType: "CARD", amount: 20000, paymentStatus: "PAID", paidAt: "2026-11-09T15:30:00Z" }), // KST 11/10 00:30
      shopOrderSaleRecord({ orderType: "CARD", amount: 99999, paymentStatus: "PAID", paidAt: "2026-10-31T14:59:00Z" }), // KST 10/31 → 다른 달
      shopOrderSaleRecord({ orderType: "ACCOUNT", amount: 777777, paymentStatus: "PAID", paidAt: "2026-11-10T03:00:00Z" }),
      null,
    ],
    "2026-11",
  );
  eq("11월 일수", month.days.length, 30);
  const d10 = month.days[9];
  eq("11/10 매출 = 70,000 + 100,000 + 20,000 (KST 자정 직후 포함)", [d10.amount, d10.count], [190000, 3]);
  eq("11/10 결제수단별", [d10.byGroup.CARD.amount, d10.byGroup.BANK.amount, d10.byGroup.OTHER.amount], [120000, 70000, 0]);
  eq("11/10 부분취소", d10.partialCancelled, 30000);
  const d3 = month.days[2];
  eq("11/3 매출 80,000 + 전액취소 1건", [d3.amount, d3.count, d3.cancelledCount, d3.cancelledAmount], [80000, 1, 1, 158000]);
  eq("월 합계 (다른 달·계좌입금 제외)", [month.total.amount, month.total.count], [190000 + 45000 + 80000, 5]);
  eq("월 합계 상품/주문서 건수", [month.total.byKind.PRODUCT.count, month.total.byKind.SHOP_ORDER.count], [2, 3]);
  const range = sumDays(month.days.slice(1, 10), "11.2 ~ 11.10");
  eq("기간 합계 11/2~11/10", [range.amount, range.count, range.cancelledCount], [315000, 5, 1]);

  console.log("── 짧은 금액 ──");
  eq("0 → 빈칸", shortWon(0), "");
  eq("9,800", shortWon(9800), "9,800");
  eq("123,000 → 12.3만", shortWon(123000), "12.3만");
  eq("15,400,000 → 1,540만", shortWon(15_400_000), "1,540만");

  console.log("── 최근 주문 이동 주소 ──");
  const card = cardToRecent({ id: "so1", title: "11.14 고잉투유(김미경) 주문건", amount: 78000, paymentStatus: "PAID", orderType: "CARD", paidAt: new Date(), createdAt: new Date() });
  const prod = productToRecent({ id: "o1", orderNumber: "KB20261102-ABC", status: "PAID", finalAmount: 1000, createdAt: new Date(), paidAt: new Date() });
  ok("카드 주문서 id 보존", card?.id === "so1");
  eq("관리자: 카드 주문서 → 그 1건", recentOrderHref(card!, "admin"), "/admin/social-orders?id=so1");
  eq("관리자: 상품주문 → 주문번호 검색", recentOrderHref(prod!, "admin"), "/admin/orders?q=KB20261102-ABC");
  eq("셀러: 카드 주문서 → 카드 탭 + 이름 검색", recentOrderHref(card!, "seller"), `/seller/orders?tab=card&q=${encodeURIComponent("11.14 고잉투유(김미경) 주문건")}`);
  eq("셀러: 상품주문 → 주문번호 검색", recentOrderHref(prod!, "seller"), "/seller/orders?q=KB20261102-ABC");

  console.log("── 화면 연결 ──");
  const admin = read("src/app/(dashboard)/admin/page.tsx");
  ok("관리자 대시보드 캘린더", admin.includes(`<SalesCalendar endpoint="/api/admin/sales/daily"`));
  ok("관리자 최근 주문 전체보기 분리", admin.includes(`href="/admin/social-orders"`) && admin.includes("카드 주문서 →") && admin.includes("상품주문 →"));
  ok("관리자 최근 주문 줄 → 해당 주문", admin.includes(`recentOrderHref(item, "admin")`));
  ok("관리자 오늘·이번주 상품주문 = 결제 시각 기준", (admin.match(/AND: \[paidSince\(/g) || []).length === 4);
  const seller = read("src/app/(dashboard)/seller/page.tsx");
  ok("셀러 대시보드 캘린더", seller.includes(`<SalesCalendar endpoint="/api/seller/sales/daily"`));
  ok("셀러 최근 주문 줄 → 해당 주문", seller.includes(`recentOrderHref(item, "seller")`));
  ok("셀러 전체보기 카드 탭 링크", seller.includes(`href="/seller/orders?tab=card"`));
  ok("주문서 관리 id 필터 API", read("src/app/api/admin/social-orders/route.ts").includes("...(idFilter ? [{ id: idFilter }] : [])"));
  ok("주문서 관리 id 초기값", read("src/app/(dashboard)/admin/social-orders/page.tsx").includes("initialId="));
  ok("주문관리 검색어 초기값", read("src/app/(dashboard)/admin/orders/page.tsx").includes("listInfo={info}"));
  const soc = read("src/app/(dashboard)/admin/social-orders/AdminSocialOrdersClient.tsx");
  ok("모바일 검색칸 줄어듦(min-w-0)", soc.includes("flex-1 min-w-0 w-full bg-transparent"));
  ok("모바일 검색 버튼 작게", soc.includes("shrink-0 h-10 sm:h-11 px-3.5 sm:px-5"));
  ok("캘린더 API 계좌입금 제외는 순수 함수에 위임", read("src/lib/dailySalesServer.ts").includes("shopOrderSaleRecord(o)"));

  console.log("──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}`);
  if (fail > 0) process.exit(1);
}

main();
