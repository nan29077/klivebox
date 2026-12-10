/**
 * 최고관리자 대시보드 주문 건수·매출 기준 검사
 *
 *   cd app && npx tsx ../scripts/tests/admin-dashboard-stats.test.ts
 *
 * 예전에는 매출에는 카드결제 주문서가 들어가는데 주문 건수에는 일반 상품주문만 세어
 * "오늘 매출 612만원 / 오늘 주문 0건" 처럼 앞뒤가 안 맞았다.
 * 이제 주문 건수 = 일반 상품주문(결제 완료) + 카드결제 주문서(결제 완료).
 * 계좌입금 주문서는 넣지 않는다.
 */

import * as fs from "fs";
import * as path from "path";
import { summarizeCardOrders, orderBreakdownText } from "../../app/src/lib/adminDashboardStats";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++; else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, a: unknown, b: unknown) { ok(label, JSON.stringify(a) === JSON.stringify(b), `받은 값 ${JSON.stringify(a)} / 기대 ${JSON.stringify(b)}`); }

function main() {
  const todayStart = new Date("2026-10-05T15:00:00Z"); // 10/6 00:00 KST
  const weekStart = new Date("2026-10-04T15:00:00Z");  // 10/5(월) 00:00 KST
  const r = (amount: number, paid: string | null, created: string, pc = 0) =>
    ({ amount, partialCancelledAmount: pc, paidAt: paid ? new Date(paid) : null, createdAt: new Date(created) });

  console.log("\n── 카드결제 주문서 집계 ───────────────────────");
  const rows = [
    r(100000, "2026-10-06T01:00:00Z", "2026-10-06T00:50:00Z"),         // 오늘 작성·오늘 결제
    r(50000, "2026-10-06T02:00:00Z", "2026-10-04T10:00:00Z"),          // 지난주 작성 → 오늘 결제: 오늘로 센다
    r(80000, "2026-10-05T03:00:00Z", "2026-10-05T03:00:00Z", 30000),   // 이번 주(어제) 결제, 부분취소 3만
    r(70000, "2026-10-02T03:00:00Z", "2026-10-02T03:00:00Z"),          // 지난주
    r(60000, "2026-10-06T03:00:00Z", "2026-10-06T03:00:00Z", 60000),   // 전액 부분취소 → 빠짐
    r(0, "2026-10-06T03:00:00Z", "2026-10-06T03:00:00Z"),              // 0원 → 빠짐
    r(40000, null, "2026-10-06T04:00:00Z"),                            // 결제시각 없으면 작성시각
  ];
  const s = summarizeCardOrders(rows, { todayStart, weekStart });
  eq("오늘: 결제 시각 기준 3건", s.today, { count: 3, amount: 190000 });
  eq("이번 주: 4건, 부분취소 차감", s.week, { count: 4, amount: 240000 });
  eq("전체: 0원 이하 2건 제외", s.total, { count: 5, amount: 310000 });
  eq("경계: 자정 정각은 오늘", summarizeCardOrders([r(1000, todayStart.toISOString(), todayStart.toISOString())], { todayStart, weekStart }).today.count, 1);
  eq("경계: 자정 1초 전은 어제", summarizeCardOrders([r(1000, new Date(todayStart.getTime() - 1000).toISOString(), "2026-10-05T00:00:00Z")], { todayStart, weekStart }).today.count, 0);
  eq("Decimal 같은 값도 숫자로", summarizeCardOrders([{ amount: { valueOf: () => 12345 }, partialCancelledAmount: 345, paidAt: new Date("2026-10-06T01:00:00Z"), createdAt: null }], { todayStart, weekStart }).today, { count: 1, amount: 12000 });
  eq("빈 목록", summarizeCardOrders([], { todayStart, weekStart }).total, { count: 0, amount: 0 });
  eq("내역 문구", orderBreakdownText(0, 39), "상품 0 · 카드 주문서 39");
  eq("내역 문구 천 단위", orderBreakdownText(1200, 3), "상품 1,200 · 카드 주문서 3");

  console.log("\n── 대시보드 화면 연결 ─────────────────────────");
  const page = read("src/app/(dashboard)/admin/page.tsx");
  ok("카드 주문서 집계 함수를 쓴다", page.includes("summarizeCardOrders(socialCardOrders"));
  ok("오늘 주문 = 상품(결제완료) + 카드 주문서", page.includes("const todayOrders = todayProductOrders + cardStats.today.count"));
  ok("이번 주 주문 = 상품(결제완료) + 카드 주문서", page.includes("const weekOrders = weekProductOrders + cardStats.week.count"));
  ok("전체 주문 = 상품(결제완료) + 카드 주문서", page.includes("const totalOrders = paidProductOrders + cardStats.total.count"));
  const cnt = page.match(/prisma\.order\.count\(\{[\s\S]*?\}\)/g) || [];
  ok("상품주문 오늘·이번주·전체 건수는 결제 완료만", cnt.filter((c) => c.includes("COMPLETED_STATUSES")).length >= 3, `${cnt.length}개 중 ${cnt.filter((c) => c.includes("COMPLETED_STATUSES")).length}`);
  const socialQ = page.slice(page.indexOf("prisma.socialOrder.findMany"), page.indexOf("prisma.socialOrder.findMany") + 500);
  ok("매출·건수용 주문서는 카드만 (계좌입금 제외)", socialQ.includes(`orderType: "CARD"`) && socialQ.includes(`paymentStatus: "PAID"`));
  ok("전체 취소 주문서 제외 (NULL 안전)", socialQ.includes(`{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }`));
  ok("계좌입금(ACCOUNT) 은 대시보드 집계에 없다", !page.includes(`"ACCOUNT"`));
  ok("결제 대기 칸: 카드·오늘 작성·대기 주문서 제외", page.includes("결제 대기 주문서") && /orderType: "CARD",\s*isWaiting: false,\s*createdAt: \{ gte: todayStartUTC \}/.test(page));
  ok("결제 대기 칸: NULL 결제상태도 센다", page.includes(`{ OR: [{ paymentStatus: null }, { paymentStatus: { notIn: ["PAID", "REFUNDED", "CANCELLED"] } }] }`));
  ok("'오늘 주문' 칸 중복 제거", (page.match(/>오늘 주문</g) || []).length === 1);
  ok("매출 계산식은 그대로", page.includes("const revenue = netOrderSum(totalRevenueAgg) + soTotalRevenue;"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}
main();
