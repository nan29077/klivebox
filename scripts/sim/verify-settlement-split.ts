/**
 * 정산 분리 검수 — 실제 DB 를 '읽기만' 한다 (쓰기·삭제 없음).
 *
 *   cd app && npx tsx ../scripts/sim/verify-settlement-split.ts
 *
 * 확인하는 것:
 *  1) 계좌이체 주문서 금액이 정산액(출금 가능/예정)에 절대 섞이지 않았다
 *  2) 카드 주문서는 셀러별 수수료를 떼고 정산 목록에 들어왔다
 *  3) 주문서가 하나도 없는 셀러의 정산 숫자는 예전과 완전히 동일하다
 *     (= 주문서에서 온 항목이 0건, 계좌입금 0원)
 */

// settlement.ts → settings.ts 가 React 의 cache() 를 쓴다. tsx(CJS) 환경에는 없으므로
// 먼저 그대로 통과시키는 함수로 채워 둔다. 캐시가 없을 뿐 계산 결과는 동일하다.
/* eslint-disable @typescript-eslint/no-var-requires */
require("../../app/scripts/klivebox-sim-guard.cjs");
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;

const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("../../app/src/generated/prisma");
const { getSellerSettlementSummary, getPlatformFees } = require("../../app/src/lib/settlement");
const {
  buildCardOrderLines,
  summarizeAccountDeposits,
} = require("../../app/src/lib/shopOrderSettlement");
type ShopOrderForSettlement =
  import("../../app/src/lib/shopOrderSettlement").ShopOrderForSettlement;

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.log(`  ✗ ${label}${detail ? `  → ${detail}` : ""}`);
  }
}
const won = (n: number) => (Number(n) || 0).toLocaleString("ko-KR") + "원";

async function main() {
  const fees = await getPlatformFees();
  console.log(`플랫폼 기본 수수료율 ${fees.sellerFeeRate}%`);

  const sellers = await prisma.sellerProfile.findMany({
    select: { id: true, userId: true, shopName: true, commissionRate: true },
  });
  console.log(`\n셀러 ${sellers.length}명 검수\n`);

  // 검수 도구가 주문서에서 읽어 오는 칸. 아래 6) 에서 실제 정산과 대조한다.
  const MY_SELECT_FIELDS = [
    "id", "sellerId", "orderType", "amount",
    "paymentStatus", "cancelStatus", "paidAt", "createdAt", "title",
    "partialCancelledAmount", "settlementRateSnapshot",
  ];

  // ★ 실제 정산(settlement.ts)이 읽는 칸과 똑같이 맞춰야 한다.
  //   예전에는 partialCancelledAmount / settlementRateSnapshot 를 빼먹어서,
  //   부분취소가 있는 주문서를 '환불 전 금액' 으로 계산해 놓고
  //   제대로 계산한 실제 정산을 틀렸다고 잡아냈다(정답지가 낡은 상태).
  //   여기 select 는 settlement.ts 의 socialOrder 조회와 항상 같아야 한다.
  const allShop = (await prisma.socialOrder.findMany({
    select: Object.fromEntries(MY_SELECT_FIELDS.map((f) => [f, true])) as any,
  })).map((r: any) => ({
    ...r,
    amount: r.amount != null ? Number(r.amount) : null,
    partialCancelledAmount:
      r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
    settlementRateSnapshot:
      r.settlementRateSnapshot != null ? Number(r.settlementRateSnapshot) : null,
  }));
  console.log(`주문서 전체 ${allShop.length}건 ` +
    `(카드 ${allShop.filter((o) => String(o.orderType).toUpperCase() === "CARD").length}건 / ` +
    `계좌 ${allShop.filter((o) => String(o.orderType).toUpperCase() !== "CARD").length}건)\n`);

  let checkedWithOrders = 0;
  let checkedWithout = 0;

  for (const s of sellers) {
    const mine = allShop.filter((o: any) => o.sellerId === s.id) as ShopOrderForSettlement[];
    let sum;
    try {
      sum = await getSellerSettlementSummary(s.id, fees);
    } catch (e: any) {
      ok(`[${s.shopName}] 정산 조회`, false, e?.message ?? String(e));
      continue;
    }
    if (!sum) {
      ok(`[${s.shopName}] 정산 요약이 나온다`, false);
      continue;
    }

    const rate = Number(s.commissionRate ?? sum.commissionRate ?? 5);
    const dep = summarizeAccountDeposits(mine);
    const cardLines = buildCardOrderLines(mine, rate);
    const cardIds = new Set(cardLines.map((l) => l.id));
    const accountIds = new Set(
      mine.filter((o) => String(o.orderType ?? "").toUpperCase() !== "CARD").map((o) => o.id),
    );

    const tag = `[${s.shopName}]`;

    // 1) 계좌이체 집계가 그대로 노출된다 (모니터링)
    ok(`${tag} 계좌입금 합계가 일치`, sum.accountDepositTotal === dep.total,
       `요약 ${won(sum.accountDepositTotal)} vs 계산 ${won(dep.total)}`);
    ok(`${tag} 계좌입금 건수가 일치`, sum.accountDepositCount === dep.count);

    // 2) ★ 계좌이체 주문서가 정산 목록에 절대 안 들어갔다
    const leaked = sum.orders.filter((o) => accountIds.has(o.orderId));
    ok(`${tag} 계좌이체 주문서가 정산 목록에 없다`, leaked.length === 0,
       leaked.length ? `${leaked.length}건 유입` : undefined);

    // 3) 카드 주문서가 정확히 그만큼 들어갔다
    const inList = sum.orders.filter((o) => cardIds.has(o.orderId));
    ok(`${tag} 카드 주문서 ${cardLines.length}건이 정산 목록에 있다`,
       inList.length === cardLines.length, `목록 ${inList.length}건`);

    for (const line of cardLines) {
      const row = sum.orders.find((o) => o.orderId === line.id);
      if (!row) continue;
      ok(`${tag} 카드 주문서 정산액(수수료 ${rate}%)`,
         row.settlementAmount === line.settlementAmount,
         `${won(row.settlementAmount)} vs ${won(line.settlementAmount)}`);
      ok(`${tag} 카드 주문서 공급가는 0`, row.supplyAmount === 0);
      ok(`${tag} 카드 주문서 정산액 ≤ 결제금액`, row.settlementAmount <= row.grossAmount);
    }

    // 4) 주문서가 없는 셀러 — 예전과 완전히 동일해야 한다
    if (mine.length === 0) {
      checkedWithout++;
      ok(`${tag} 주문서 없음 → 계좌입금 0원`, sum.accountDepositTotal === 0);
      ok(`${tag} 주문서 없음 → 계좌입금 0건`, sum.accountDepositCount === 0);
      const fromShop = sum.orders.filter((o) => o.supplyAmount === 0 && o.productNames?.[0] === "카드결제 주문서");
      ok(`${tag} 주문서 없음 → 정산 목록에 주문서 항목 0건`, fromShop.length === 0);
    } else {
      checkedWithOrders++;
    }

    // 5) 출금 가능 금액에 계좌입금이 섞였는지 마지막으로 한 번 더
    if (dep.total > 0) {
      const cardAvail = sum.orders
        .filter((o) => cardIds.has(o.orderId))
        .reduce((a, o) => a + o.settlementAmount, 0);
      ok(`${tag} 정산 합계가 계좌입금(${won(dep.total)})과 무관`,
         sum.availableTotal + sum.scheduledTotal !== dep.total || dep.total === cardAvail,
         `가용+예정 ${won(sum.availableTotal + sum.scheduledTotal)}`);
      console.log(`  · ${s.shopName}: 계좌입금 ${won(dep.total)}(${dep.count}건, 정산 대상 아님) / ` +
        `카드 주문서 정산 ${won(cardAvail)}(${cardLines.length}건)`);
    }
  }

  // ── 6) 정답지가 낡지 않았는지 스스로 확인한다 ────────────────────
  // 이 검수 도구가 읽는 칸이 실제 정산(settlement.ts)이 읽는 칸보다 적으면,
  // 제대로 계산한 정산을 틀렸다고 잡아내는 '오작동 경보' 가 된다.
  // 실제로 부분취소 차감이 들어왔을 때 그 일이 벌어졌다. 같은 일이 또 생기면 여기서 잡는다.
  {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../app/src/lib/settlement.ts"),
      "utf-8",
    );
    const block = src.slice(src.indexOf("prisma.socialOrder"), src.indexOf("prisma.socialOrder") + 900);
    const needed = [...block.matchAll(/^\s*([a-zA-Z]+): true,?$/gm)].map((m) => m[1]);
    const mySelect = MY_SELECT_FIELDS;
    const missing = needed.filter((f) => !mySelect.includes(f));
    ok(
      `검수 도구가 정산과 같은 칸을 읽는다 (빠진 칸 ${missing.length}개)`,
      missing.length === 0,
      missing.length
        ? `settlement.ts 는 읽는데 여기서 빠진 칸: ${missing.join(", ")}\n      → 이 파일의 select 에 추가해야 계산이 맞는다`
        : undefined,
    );
    console.log(`  · 정산이 읽는 칸 ${needed.length}개 / 검수 도구가 읽는 칸 ${mySelect.length}개`);
  }

  console.log(`\n주문서 있는 셀러 ${checkedWithOrders}명 / 주문서 없는 셀러 ${checkedWithout}명`);
  console.log("──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("검수 실패:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
