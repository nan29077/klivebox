/**
 * 대시보드 "최근 주문" 합치기 검사 (최고관리자·셀러)
 *
 *   cd app && npx tsx ../scripts/tests/recent-orders.test.ts
 *
 * 상품주문 + 카드결제 주문서를 한 목록으로. 결제된 주문만, 셀러샵 이름 표시,
 * 계좌입금 주문서는 넣지 않는다. 셀러 대시보드 주문 수에도 카드 주문서를 넣는다.
 */

import * as fs from "fs";
import * as path from "path";
import { productToRecent, cardToRecent, mergeRecentOrders, isPaidProductOrder, RECENT_STATE_BADGE } from "../../app/src/lib/recentOrders";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");
let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) { if (cond) pass++; else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); } }
function eq(label: string, a: unknown, b: unknown) { ok(label, JSON.stringify(a) === JSON.stringify(b), `받은 값 ${JSON.stringify(a)} / 기대 ${JSON.stringify(b)}`); }
const D = (s: string) => new Date(s);

function main() {
  console.log("\n── 상품주문 ──────────────────────────────────");
  const base = { id: "1", orderNumber: "SB1", finalAmount: 29000, partialCancelAmount: 0, createdAt: D("2026-10-06T01:00:00Z"), buyerName: "김혜선", shopName: "천송이쇼핑" };
  eq("결제 실패(취소·결제기록 없음)는 뺀다", productToRecent({ ...base, status: "CANCELLED", pgTid: null, paidAt: null }), null);
  eq("미결제 PENDING 은 뺀다", productToRecent({ ...base, status: "PENDING" }), null);
  eq("결제 후 취소는 '취소'로 보인다", productToRecent({ ...base, status: "CANCELLED", pgTid: "T1" })?.state, "CANCELLED");
  eq("결제완료", productToRecent({ ...base, status: "PAID", pgTid: "T1" })?.state, "PAID");
  eq("부분취소 차감 금액", productToRecent({ ...base, status: "PAID", pgTid: "T1", partialCancelAmount: 9000 }), { key: "o:1", kind: "PRODUCT", id: "1", title: "SB1", buyer: "김혜선", shopName: "천송이쇼핑", amount: 20000, state: "PARTIAL", at: base.createdAt });
  eq("배송중", productToRecent({ ...base, status: "SHIPPING" })?.state, "SHIPPING");
  eq("비회원 이름", productToRecent({ ...base, status: "PAID", buyerName: null })?.buyer, "비회원");
  ok("isPaidProductOrder: 환불요청+결제기록 = 결제됨", isPaidProductOrder({ status: "REFUND_REQUESTED", paidAt: D("2026-10-01") }));

  console.log("\n── 카드결제 주문서 ────────────────────────────");
  const c = { id: "c1", title: "10.06 쪄니(김지현) 주문건", name: "김지현", snsNickname: "쪄니", amount: 180000, partialCancelledAmount: 0, paymentStatus: "PAID", cancelStatus: null, orderType: "CARD", paidAt: D("2026-10-06T05:00:00Z"), createdAt: D("2026-10-06T04:00:00Z"), shopName: "천송이쇼핑" };
  eq("결제완료 주문서", cardToRecent(c), { key: "s:c1", kind: "CARD", id: "c1", title: "10.06 쪄니(김지현) 주문건", buyer: "쪄니(김지현)", shopName: "천송이쇼핑", amount: 180000, state: "PAID", at: c.paidAt });
  eq("결제 전 주문서는 뺀다", cardToRecent({ ...c, paymentStatus: "PENDING", paidAt: null }), null);
  eq("결제시각 없는 PAID 도 뺀다(이상값)", cardToRecent({ ...c, paidAt: null }), null);
  eq("계좌입금 주문서는 뺀다", cardToRecent({ ...c, orderType: "ACCOUNT" }), null);
  eq("결제 후 전체 취소 → 취소", cardToRecent({ ...c, paymentStatus: "REFUNDED", cancelStatus: "COMPLETED" })?.state, "CANCELLED");
  eq("부분취소 → 차감 금액", [cardToRecent({ ...c, partialCancelledAmount: 75000 })?.state, cardToRecent({ ...c, partialCancelledAmount: 75000 })?.amount], ["PARTIAL", 105000]);
  eq("금액이 paymentAmount 에만 있어도", cardToRecent({ ...c, amount: null, paymentAmount: 50000 })?.amount, 50000);
  eq("닉네임만", cardToRecent({ ...c, name: "" })?.buyer, "쪄니");
  eq("이름=닉네임이면 한 번만", cardToRecent({ ...c, snsNickname: "김지현" })?.buyer, "김지현");

  console.log("\n── 합치기 ────────────────────────────────────");
  const p1 = productToRecent({ ...base, id: "a", status: "PAID", createdAt: D("2026-10-05T00:00:00Z") });
  const p2 = productToRecent({ ...base, id: "b", status: "CANCELLED", pgTid: null }); // 빠짐
  const c1 = cardToRecent({ ...c, id: "x", paidAt: D("2026-10-06T00:00:00Z") });
  const c2 = cardToRecent({ ...c, id: "y", paidAt: D("2026-10-04T00:00:00Z") });
  const merged = mergeRecentOrders([[p1, p2], [c1, c2]], 5);
  eq("최신순·미결제 제외", merged.map((m) => m.key), ["s:x", "o:a", "s:y"]);
  eq("개수 제한", mergeRecentOrders([[p1], [c1, c2]], 2).length, 2);
  eq("빈 목록", mergeRecentOrders([[], []], 5), []);
  ok("모든 상태에 배지 문구", Object.values(RECENT_STATE_BADGE).every((b) => b.label && b.color));

  console.log("\n── 화면 연결 ─────────────────────────────────");
  const admin = read("src/app/(dashboard)/admin/page.tsx");
  ok("관리자: 최근 상품주문은 결제된 것만", admin.includes(`{ status: { in: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] }, pgTid: { not: null } }`));
  ok("관리자: 최근 카드 주문서 (결제된 것, 카드만)", /recentCardRows = await prisma\.socialOrder\.findMany\(\{\s*where: \{ orderType: "CARD", paidAt: \{ not: null \}, paymentStatus: \{ in: \["PAID", "REFUNDED"\] \} \}/.test(admin));
  ok("관리자: 셀러샵 이름을 붙인다", admin.includes("shopName: recentShopNames.get(r.sellerId)") && admin.includes("item.shopName &&"));
  ok("관리자: 합친 목록을 그린다", admin.includes("recentList.map((item)") && admin.includes("카드 주문서"));
  const seller = read("src/app/(dashboard)/seller/page.tsx");
  ok("셀러: 카드 주문서를 주문 수에 넣는다", seller.includes("{ todaySales += amt; todayOrders++; }") && seller.includes("{ weekSales += amt; weekOrders++; }") && seller.includes("{ monthSales += amt; monthOrders++; }"));
  ok("셀러: 총 주문 = 상품 + 카드 주문서", seller.includes("const totalOrderCount = allOrders.length + cardPaidCount") && seller.includes("value: totalOrderCount"));
  ok("셀러: 최근 주문에 카드 주문서 (본인 샵만)", /where: \{ sellerId: seller\.id, orderType: "CARD", paidAt: \{ not: null \}/.test(seller) && seller.includes("recentList.map((item)"));
  ok("셀러: 한국 시간 기준 오늘", seller.includes("const todayStart = new Date(Date.UTC(y, m, d) - KST)") && !seller.includes("todayStart.setHours(0, 0, 0, 0)"));
  ok("셀러: 계좌입금 주문서는 집계에 없다", !seller.includes(`"ACCOUNT"`));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}
main();
