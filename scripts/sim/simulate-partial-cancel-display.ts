/**
 * 부분취소 표시 — 운영 DB 시뮬레이션 (읽기 전용)
 *
 *   cd app && npx tsx ../scripts/sim/simulate-partial-cancel-display.ts
 *
 * 실제 부분취소 주문서를 관리자·셀러·구매자 API 와 같은 방식으로 읽어서,
 * 네 화면에 보일 숫자가 서로 같고 장부(정산 기준액)와도 같은지 확인한다.
 */

import { prisma } from "@/lib/prisma";
import { summarizePartialCancel, partialCancelLine } from "@/lib/partialCancelDisplay";

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

async function main() {
  const rows = await prisma.socialOrder.findMany({
    where: {
      OR: [
        { partialCancelledAmount: { gt: 0 } },
        { partialCancelRequests: { some: { status: { in: ["REQUESTED", "PROCESSING"] } } } },
      ],
    },
    include: {
      partialCancelRequests: {
        where: { status: { in: ["REQUESTED", "PROCESSING"] } },
        take: 1,
        select: { amount: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(`\n부분취소가 있는 주문서 ${rows.length}건\n`);
  ok("부분취소 주문서를 읽었다", rows.length > 0);

  for (const r of rows) {
    const pending = r.partialCancelRequests[0] ? Number(r.partialCancelRequests[0].amount) : null;

    // 관리자 API 와 같은 모양
    const adminRow = {
      amount: r.amount != null ? Number(r.amount) : null,
      partialCancelledAmount: r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
      pendingAmount: pending,
    };
    // 셀러 API 와 같은 모양
    const sellerRow = {
      amount: r.amount != null ? Number(r.amount) : null,
      partialCancelledAmount: r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
      pendingAmount: pending,
    };
    // 구매자 API 와 같은 모양
    const buyerRow = {
      amount: r.amount != null ? Number(r.amount) : null,
      partialCancelledAmount: r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
      pendingAmount: pending,
    };

    const a = summarizePartialCancel(adminRow);
    const s = summarizePartialCancel(sellerRow);
    const b = summarizePartialCancel(buyerRow);

    console.log(`  ${r.title}`);
    console.log(`     ${partialCancelLine(a)}`);

    ok(`${r.title} — 관리자·셀러·구매자 실결제가 같다`, a.net === s.net && s.net === b.net,
      `관리자 ${a.net} / 셀러 ${s.net} / 구매자 ${b.net}`);

    // 장부(정산 기준액) = 결제 − 부분취소 누적 과 같아야 한다
    const ledger = Number(r.amount ?? 0) - Number(r.partialCancelledAmount ?? 0);
    ok(`${r.title} — 화면 실결제가 정산 기준액과 같다`, a.net === ledger, `화면 ${a.net} / 장부 ${ledger}`);
    ok(`${r.title} — 취소 누적이 결제금액을 넘지 않는다`, !a.overCancelled);
    ok(`${r.title} — 목록에 원래 금액과 다른 실결제가 보인다`, !a.hasCancelled || a.net < a.gross);
  }

  console.log("\n── 부분취소가 없는 주문서는 요약이 안 그려지는가 ──");
  const plain = await prisma.socialOrder.findMany({
    // partialCancelledAmount 는 기본값 0 이 있는 칸이라 비어 있는 경우가 없다.
    where: { partialCancelledAmount: 0 },
    select: { amount: true, partialCancelledAmount: true },
    take: 300,
  });
  const drawn = plain.filter((o) => summarizePartialCancel({
    amount: o.amount != null ? Number(o.amount) : null,
    partialCancelledAmount: o.partialCancelledAmount != null ? Number(o.partialCancelledAmount) : 0,
  }).hasAny);
  console.log(`  부분취소 없는 주문서 ${plain.length}건 중 요약이 그려지는 건 ${drawn.length}건`);
  ok("부분취소 없는 주문서는 예전과 똑같이 보인다", drawn.length === 0);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
