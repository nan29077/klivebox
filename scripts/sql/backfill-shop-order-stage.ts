/**
 * 주문서 진행 상태 백필 — '결제 대기' 단계 도입에 따른 1회성 정리.
 *
 *   미리보기:  cd app && npx tsx ../scripts/sql/backfill-shop-order-stage.ts
 *   실행:      cd app && npx tsx ../scripts/sql/backfill-shop-order-stage.ts --apply
 *
 * 왜 필요한가
 *   '결제 대기' 가 없던 시절에는 주문서가 모두 PENDING(배송 대기) 으로 만들어졌다.
 *   그대로 두면 결제도 안 된 주문서가 '배송 대기' 로 보인다.
 *
 * 규칙 (셀러가 이미 손댄 건은 절대 건드리지 않는다)
 *   · 미결제(입금/결제 전) 인데 배송 단계로 저장돼 있으면 → AWAITING_PAYMENT(결제 대기)
 *     결제 전에는 배송 단계에 있을 수 없다는 것이 유일한 규칙이라 안전하게 되돌릴 수 있다.
 *   · 결제 완료인데 값이 비어 있으면            → PAID(결제 완료)
 *   · 결제 완료 + 배송 준비중/배송중/배송 완료   → 그대로 둔다
 *   · 결제 완료 + 배송 대기(PENDING)            → 그대로 둔다 (셀러가 정한 값일 수 있다)
 *
 * 여러 번 돌려도 결과가 같다(멱등).
 */

const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

const AWAITING = "AWAITING_PAYMENT";
const PAID = "PAID";
/** 취소 완료가 아닌 건. cancelStatus 가 NULL 인 행이 빠지지 않도록 OR 로 쓴다
 *  (SQL 에서 NULL <> 'COMPLETED' 는 참이 아니라 NULL 이라 그냥 NOT 을 쓰면 누락된다) */
const NOT_CANCELLED = { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] };
/** 돈이 들어온 건 */
const MONEY_IN = { OR: [{ paymentStatus: "PAID" }, { status: "CONFIRMED" }] };
/** 아직 돈이 안 들어온 건.
 *  NOT(A OR B) 로 쓰면 값이 NULL 인 행이 통째로 빠진다(SQL 3값 논리).
 *  그래서 "값이 없거나 그 값이 아니다" 를 항목마다 풀어 쓴다. */
const MONEY_OUT = {
  AND: [
    { OR: [{ paymentStatus: null }, { NOT: { paymentStatus: "PAID" } }] },
    { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
  ],
};

/**
 * ① 미결제인데 '결제 대기' 가 아닌 건 → 결제 대기로 되돌린다.
 *    취소된 건도 포함한다(취소는 화면에서 '취소됨' 으로만 보이므로 무해).
 */
const TO_AWAITING = {
  AND: [MONEY_OUT, { NOT: { shippingStatus: AWAITING } }],
};

/** ② 결제는 끝났는데 값이 비어 있는 건 → 결제 완료 */
const TO_PAID = {
  AND: [NOT_CANCELLED, MONEY_IN, { shippingStatus: null }],
};

async function snapshot(label: string) {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COALESCE(shippingStatus, '(null)') s, COUNT(*) c FROM social_orders GROUP BY s ORDER BY c DESC`,
  );
  const total = await prisma.socialOrder.count();
  console.log(`\n[${label}] 주문서 총 ${total}건`);
  for (const r of rows) console.log(`   ${String(r.s).padEnd(18)} ${String(r.c)}건`);
  return total;
}

async function main() {
  console.log(APPLY ? "\n※ 실제로 적용합니다 (--apply)" : "\n※ 미리보기만 합니다 (적용하려면 --apply)");

  const before = await snapshot("실행 전");

  const toAwaiting = await prisma.socialOrder.count({ where: TO_AWAITING });
  const toPaid = await prisma.socialOrder.count({ where: TO_PAID });
  const keepShipping = await prisma.socialOrder.count({
    where: { AND: [MONEY_IN, { shippingStatus: { in: ["PENDING", "PREPARING", "SHIPPING", "DELIVERED"] } }] },
  });

  console.log(`\n바꿀 대상`);
  console.log(`   → 결제 대기(AWAITING)   ${toAwaiting}건   (미결제인데 배송 단계로 저장된 건)`);
  console.log(`   → 결제 완료(PAID)       ${toPaid}건   (결제됐는데 값이 비어 있는 건)`);
  console.log(`   손대지 않음             ${keepShipping}건   (결제 후 셀러가 정한 배송 단계)`);

  if (toAwaiting > 0) {
    const rows = await prisma.socialOrder.findMany({
      where: TO_AWAITING,
      select: { title: true, orderType: true, shippingStatus: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 20,
    });
    console.log(`\n되돌릴 주문서`);
    for (const r of rows) {
      console.log(`   ${r.createdAt.toISOString().slice(0, 16)}  ${String(r.orderType).padEnd(8)} ` +
        `${String(r.shippingStatus).padEnd(10)} ${r.title}`);
    }
  }

  if (!APPLY) {
    console.log("\n적용하지 않았습니다.\n");
    return;
  }

  const r1 = await prisma.socialOrder.updateMany({ where: TO_AWAITING, data: { shippingStatus: AWAITING } });
  console.log(`\n결제 대기로 변경: ${r1.count}건`);
  const r2 = await prisma.socialOrder.updateMany({ where: TO_PAID, data: { shippingStatus: PAID } });
  console.log(`결제 완료로 변경: ${r2.count}건`);

  const after = await snapshot("실행 후");

  console.log(`\n주문서 총 건수 ${before} → ${after} ${before === after ? "(변동 없음 ✓)" : "★ 변동 발생!"}`);
  const leftover = await prisma.socialOrder.count({ where: TO_AWAITING });
  const leftover2 = await prisma.socialOrder.count({ where: TO_PAID });
  console.log(`백필 남은 건: ${leftover + leftover2}건 ${leftover + leftover2 === 0 ? "✓" : "★"}`);
  if (before !== after || leftover + leftover2 !== 0) process.exitCode = 1;
}

main()
  .catch((e: any) => {
    console.error("백필 실패:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
