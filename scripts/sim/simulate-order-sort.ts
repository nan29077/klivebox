/**
 * 셀러 주문서 정렬 — 운영 DB 시뮬레이션 (읽기 전용)
 *
 *   cd app && npx tsx ../scripts/sim/simulate-order-sort.ts
 *
 * 실제 주문서를 셀러 목록 API 와 같은 방식으로 읽어, 정렬 네 가지가
 * 목록을 잃어버리지 않고 뜻대로 줄 세우는지 확인한다.
 */

import { prisma } from "@/lib/prisma";
import {
  ORDER_SORT,
  ORDER_SORT_OPTIONS,
  sortShopOrders,
  isPaidForSort,
  orderSortLabel,
} from "@/lib/shopOrderSort";

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
const d = (x: any) => x ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(new Date(x)) : "결제 전";

async function main() {
  const seller = await prisma.sellerProfile.findFirst({
    where: { shopName: { contains: "테스트샵" } },
    select: { id: true, shopName: true },
  });
  if (!seller) { console.log("셀러 없음"); return; }

  // 셀러 목록 API 와 같은 방식으로 읽는다 (전체를 한 번에)
  const rows = await prisma.socialOrder.findMany({
    where: { sellerId: seller.id, orderType: "CARD" },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, createdAt: true, paidAt: true, paymentStatus: true, status: true },
  });
  const list = rows.map((r) => ({
    id: r.id,
    title: r.title ?? "",
    createdAt: r.createdAt ? r.createdAt.toISOString() : null,
    paidAt: r.paidAt ? r.paidAt.toISOString() : null,
    paymentStatus: r.paymentStatus,
    status: r.status,
  }));

  const paid = list.filter(isPaidForSort).length;
  console.log(`\n${seller.shopName} 카드 주문서 ${list.length}건 (결제완료 ${paid} / 결제 전 ${list.length - paid})\n`);
  ok("주문서를 읽었다", list.length > 0);

  for (const opt of ORDER_SORT_OPTIONS) {
    const out = sortShopOrders(list, opt.value);
    console.log(`── ${opt.label} ──`);
    for (const r of out.slice(0, 3)) {
      console.log(`   ${String(r.title).slice(0, 26).padEnd(28)} 접수 ${d(r.createdAt)} | 결제 ${d(r.paidAt)}`);
    }

    ok(`${opt.label} — 건수가 그대로`, out.length === list.length, `${out.length} / ${list.length}`);
    ok(`${opt.label} — 빠지거나 중복된 주문서가 없다`,
      new Set(out.map((x) => x.id)).size === list.length);

    const times = out.map((r) => ({ paid: isPaidForSort(r), c: new Date(r.createdAt ?? 0).getTime(), p: r.paidAt ? new Date(r.paidAt).getTime() : null }));

    if (opt.value === ORDER_SORT.CREATED_DESC) {
      ok(`${opt.label} — 접수일이 내림차순`, times.every((t, i) => i === 0 || times[i - 1].c >= t.c));
    }
    if (opt.value === ORDER_SORT.CREATED_ASC) {
      ok(`${opt.label} — 접수일이 오름차순`, times.every((t, i) => i === 0 || times[i - 1].c <= t.c));
    }
    if (opt.value === ORDER_SORT.PAID_DESC || opt.value === ORDER_SORT.PAID_ASC) {
      // 결제된 건이 앞에, 결제 전이 뒤에 몰려 있어야 한다
      const firstUnpaid = times.findIndex((t) => !t.paid);
      const lastPaid = times.map((t) => t.paid).lastIndexOf(true);
      ok(`${opt.label} — 결제 전 주문서가 전부 뒤에 있다`,
        firstUnpaid === -1 || lastPaid < firstUnpaid,
        `결제 전 첫 자리 ${firstUnpaid} / 결제완료 마지막 자리 ${lastPaid}`);

      const paidTimes = times.filter((t) => t.paid).map((t) => t.p ?? t.c);
      const asc = opt.value === ORDER_SORT.PAID_ASC;
      ok(`${opt.label} — 결제일 순서가 맞다`,
        paidTimes.every((v, i) => i === 0 || (asc ? paidTimes[i - 1] <= v : paidTimes[i - 1] >= v)));
    }
    console.log("");
  }

  console.log("── 기본 정렬이 예전 화면과 같은가 ──");
  const before = list.map((x) => x.id).join(",");          // API 가 준 순서(접수 최신순)
  const after = sortShopOrders(list, ORDER_SORT.CREATED_DESC).map((x) => x.id).join(",");
  ok("기본 정렬 결과가 예전 순서와 똑같다", before === after);

  console.log("\n── 계좌 입금 주문서에서도 되는가 ──");
  const acc = await prisma.socialOrder.findMany({
    where: { sellerId: seller.id, OR: [{ orderType: "ACCOUNT" }, { orderType: null }] },
    select: { id: true, createdAt: true, paidAt: true, paymentStatus: true, status: true },
    take: 300,
  });
  const accList = acc.map((r) => ({ ...r, createdAt: r.createdAt?.toISOString() ?? null, paidAt: r.paidAt?.toISOString() ?? null }));
  console.log(`  계좌 주문서 ${accList.length}건 (입금완료 ${accList.filter(isPaidForSort).length}건)`);
  for (const opt of ORDER_SORT_OPTIONS) {
    ok(`계좌 — ${opt.label} 건수 유지`, sortShopOrders(accList, opt.value).length === accList.length);
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
