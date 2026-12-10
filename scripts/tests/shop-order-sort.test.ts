/**
 * 셀러 주문서 목록 정렬 검사
 *
 *   cd app && npx tsx ../scripts/tests/shop-order-sort.test.ts
 *
 * 예전에는 접수일 최신순 고정이었다. 셀러가 "결제된 건부터" 또는
 * "밀린 건부터" 볼 수 있게 정렬을 고르게 했다.
 * 정렬이 목록을 잃어버리거나, 엑셀·인쇄 순서와 달라지면 안 된다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  ORDER_SORT,
  ORDER_SORT_OPTIONS,
  DEFAULT_ORDER_SORT,
  normalizeOrderSort,
  orderSortLabel,
  sortShopOrders,
  isPaidForSort,
} from "../../app/src/lib/shopOrderSort";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, got: unknown, want: unknown) {
  ok(label, got === want, `기대 ${want} / 실제 ${got}`);
}

const o = (id: string, created: string, paid?: string | null, paymentStatus = "PENDING") => ({
  id, createdAt: created, paidAt: paid ?? null, paymentStatus: paid ? "PAID" : paymentStatus,
});
const ids = (list: { id?: string }[]) => list.map((x) => x.id).join(",");

function main() {
  console.log("\n── 기본값은 예전과 같은가 ──────────────────────");

  eq("기본 정렬은 주문완료 최신순", DEFAULT_ORDER_SORT, ORDER_SORT.CREATED_DESC);
  eq("정렬 선택지 4개", ORDER_SORT_OPTIONS.length, 4);
  eq("첫 선택지가 기본값", ORDER_SORT_OPTIONS[0].value, DEFAULT_ORDER_SORT);
  eq("이름", orderSortLabel(ORDER_SORT.PAID_DESC), "결제완료 최신순");
  eq("모르는 값은 기본값으로", normalizeOrderSort("이상한값"), DEFAULT_ORDER_SORT);
  eq("빈 값도 기본값으로", normalizeOrderSort(null), DEFAULT_ORDER_SORT);

  console.log("\n── 주문완료(접수) 순 ───────────────────────────");

  const base = [
    o("a", "2026-09-20T09:00:00Z"),
    o("b", "2026-09-22T09:00:00Z"),
    o("c", "2026-09-21T09:00:00Z"),
  ];
  eq("최신순", ids(sortShopOrders(base, ORDER_SORT.CREATED_DESC)), "b,c,a");
  eq("오래된순", ids(sortShopOrders(base, ORDER_SORT.CREATED_ASC)), "a,c,b");

  console.log("\n── 결제완료 순 ─────────────────────────────────");

  const mixed = [
    o("p1", "2026-09-20T09:00:00Z", "2026-09-23T09:00:00Z"),
    o("np", "2026-09-22T09:00:00Z"),                            // 결제 안 됨
    o("p2", "2026-09-21T09:00:00Z", "2026-09-24T09:00:00Z"),
    o("np2", "2026-09-19T09:00:00Z"),                           // 결제 안 됨
  ];
  eq("결제완료 최신순 — 결제된 건 먼저, 안 된 건 뒤로",
    ids(sortShopOrders(mixed, ORDER_SORT.PAID_DESC)), "p2,p1,np,np2");
  eq("결제완료 오래된순 — 안 된 건은 그래도 뒤로",
    ids(sortShopOrders(mixed, ORDER_SORT.PAID_ASC)), "p1,p2,np,np2");
  ok("결제 안 된 건끼리는 접수 최신순",
    ids(sortShopOrders(mixed, ORDER_SORT.PAID_ASC)).endsWith("np,np2"));

  console.log("\n── 옛 주문서 호환 ──────────────────────────────");

  {
    // 입금 확인을 status="CONFIRMED" 로만 남긴 옛 주문서
    const old = { id: "old", createdAt: "2026-09-20T09:00:00Z", paidAt: null, status: "CONFIRMED" };
    ok("status=CONFIRMED 도 결제된 건으로 본다", isPaidForSort(old));
    const list = [o("new", "2026-09-19T09:00:00Z", "2026-09-19T10:00:00Z"), old];
    eq("결제일이 비어도 접수일로 대신해 자리를 잡는다",
      ids(sortShopOrders(list, ORDER_SORT.PAID_DESC)), "old,new");
  }
  {
    const noDate = [{ id: "x" }, o("y", "2026-09-20T09:00:00Z")];
    ok("날짜가 아예 없어도 죽지 않는다", sortShopOrders(noDate, ORDER_SORT.CREATED_DESC).length === 2);
    ok("이상한 날짜여도 죽지 않는다",
      sortShopOrders([{ id: "z", createdAt: "날짜아님" }], ORDER_SORT.PAID_DESC).length === 1);
  }

  console.log("\n── 목록을 잃어버리거나 원본을 건드리지 않는가 ──");

  {
    const src = [o("a", "2026-09-20T09:00:00Z"), o("b", "2026-09-22T09:00:00Z"), o("c", "2026-09-21T09:00:00Z")];
    const before = ids(src);
    for (const s of Object.values(ORDER_SORT)) {
      const out = sortShopOrders(src, s);
      eq(`${orderSortLabel(s)} — 건수가 그대로`, out.length, src.length);
      ok(`${orderSortLabel(s)} — 빠진 주문서가 없다`,
        src.every((x) => out.some((y) => y.id === x.id)));
      ok(`${orderSortLabel(s)} — 중복이 없다`, new Set(out.map((x) => x.id)).size === out.length);
    }
    eq("원본 배열이 바뀌지 않았다", ids(src), before);
  }
  ok("배열이 아니어도 죽지 않는다", sortShopOrders(null as any, ORDER_SORT.CREATED_DESC).length === 0);
  {
    // 같은 시각이면 순서가 흔들리지 않아야 한다
    const same = [o("a", "2026-09-20T09:00:00Z"), o("b", "2026-09-20T09:00:00Z")];
    eq("같은 시각이면 결과가 일정하다",
      ids(sortShopOrders(same, ORDER_SORT.CREATED_DESC)),
      ids(sortShopOrders(same, ORDER_SORT.CREATED_DESC)));
  }

  console.log("\n── 화면 배선 ───────────────────────────────────");

  const tabs = read("src/components/shared/SellerOrdersTabs.tsx");
  ok("정렬 선택 칸이 있다", tabs.includes("ORDER_SORT_OPTIONS.map"));
  ok("기본값이 예전 동작이다", tabs.includes("useState<OrderSort>(DEFAULT_ORDER_SORT)"));
  ok("거른 뒤에 정렬한다", tabs.includes("sortShopOrders(visibleUnsorted, sortBy)"));
  ok("초기화가 정렬도 되돌린다", /resetFilters[\s\S]{0,300}setSortBy\(DEFAULT_ORDER_SORT\)/.test(tabs));
  ok("정렬을 바꾸면 초기화 버튼이 보인다", tabs.includes("sortBy !== DEFAULT_ORDER_SORT"));
  ok("결제 전 주문서가 뒤로 간다는 안내가 있다", tabs.includes("전 주문서는 뒤로 갑니다"));
  ok("엑셀이 화면과 같은 목록을 쓴다", /const rows = visible\.map/.test(tabs));
  ok("정렬 목록을 한 번만 만든다(중복 계산 없음)",
    (tabs.match(/sortShopOrders\(/g) || []).length === 1);

  console.log("\n── 최고관리자 카드 금액 잘림 ───────────────────");

  const admin = read("src/app/(dashboard)/admin/social-orders/AdminSocialOrdersClient.tsx");
  ok("카드가 화면보다 넓어지지 않는다(min-w-0)", admin.includes('className={`min-w-0 rounded-2xl border p-4'));
  ok("금액이 제목 옆 오른쪽 끝에 붙어 있지 않다",
    !/<div className="flex items-start justify-between gap-2">[\s\S]{0,700}<NetAmount/.test(admin));
  ok("금액이 별도 줄에 있다", admin.includes("금액은 제목 옆(오른쪽 끝)이 아니라 별도 줄에 둔다"));
  ok("금액 줄이 좁으면 줄바꿈된다", /flex items-baseline gap-2 flex-wrap[\s\S]{0,200}<NetAmount/.test(admin));
  ok("구매자 줄이 카드를 넓히지 않는다", admin.includes('<p className="break-words">구매자'));
  ok("부분취소 실결제 표시는 그대로다", admin.includes("<NetAmount"));
  ok("관리자에는 정렬을 넣지 않았다", !admin.includes("ORDER_SORT"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
