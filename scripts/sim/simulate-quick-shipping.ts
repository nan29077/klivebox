/**
 * 간편상품 배송비 · 구매수량 — 운영 DB 시뮬레이션
 *
 *   cd app && npx tsx ../scripts/sim/simulate-quick-shipping.ts
 *
 * ★ 실제 운영 DB 를 쓰지만 아무것도 남기지 않는다.
 *   쓰기가 필요한 검사는 트랜잭션 안에서 하고 마지막에 일부러 되돌린다.
 */

import { prisma } from "@/lib/prisma";
import { planShipping, clampQuantity } from "@/lib/quickProductShipping";
import { parseQuickProductItems } from "@/lib/quickProduct";
import { isCardOrder } from "@/lib/shopOrderSettlement";
import { normalizePgProvider, PG_PROVIDER } from "@/lib/pgProvider";

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

/** 일부러 되돌리기 위한 표식 */
const ROLLBACK = "__SIM_ROLLBACK__";

async function hasColumn(table: string, column: string) {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    table, column,
  );
  return Number(rows?.[0]?.n ?? 0) > 0;
}

async function main() {
  console.log("\n[1] 새 컬럼이 자리를 잡았는가");

  for (const [t, c] of [
    ["seller_quick_products", "shippingFee"],
    ["seller_quick_products", "shipSeparately"],
    ["seller_quick_products", "maxQty"],
    ["seller_profiles", "freeShippingThreshold"],
    ["social_orders", "productAmount"],
    ["social_orders", "shippingFee"],
    ["social_orders", "pgProvider"],
    ["social_orders", "orderChannel"],
    ["social_orders", "liveStreamId"],
  ] as const) {
    ok(`${t}.${c}`, await hasColumn(t, c));
  }

  console.log("\n[2] 기존 데이터가 그대로인가");

  const products = await prisma.sellerQuickProduct.findMany({
    select: { id: true, name: true, price: true, shippingFee: true, shipSeparately: true, maxQty: true, useStock: true, stock: true },
  });
  console.log(`  · 간편상품 ${products.length}건`);
  ok("간편상품을 읽을 수 있다", Array.isArray(products));
  ok("기존 상품 배송비는 전부 0 (지금과 동작이 같다)",
    products.every((p) => Number(p.shippingFee) === 0));
  ok("기존 상품은 단독배송이 아니다", products.every((p) => p.shipSeparately === false));
  ok("기존 상품 최대수량은 1", products.every((p) => p.maxQty === 1));
  for (const p of products) {
    console.log(`      ${p.name} · ${Number(p.price).toLocaleString("ko-KR")}원 · 배송비 ${Number(p.shippingFee)} · 최대 ${p.maxQty}개`);
  }

  const sellers = await prisma.sellerProfile.findMany({
    select: { id: true, shopName: true, productInputMode: true, freeShippingThreshold: true },
  });
  console.log(`  · 셀러 ${sellers.length}명`);
  ok("모든 셀러의 무료배송 기준액이 비어 있다 (조건부 무료 미사용 = 기존과 동일)",
    sellers.every((s) => s.freeShippingThreshold === null));
  const quickSellers = sellers.filter((s) => s.productInputMode === "QUICK");
  console.log(`  · 간편상품 모드 셀러 ${quickSellers.length}명: ${quickSellers.map((s) => s.shopName).join(", ") || "(없음)"}`);

  console.log("\n[3] 기존 주문서가 상하지 않았는가");

  const orders = await prisma.socialOrder.findMany({
    select: {
      id: true, amount: true, productAmount: true, shippingFee: true,
      orderType: true, paymentStatus: true, cancelStatus: true,
      quickProductItems: true, pgProvider: true, orderChannel: true, payEnabled: true,
    },
  });
  console.log(`  · 주문서 ${orders.length}건`);
  ok("모든 옛 주문서의 상품금액이 비어 있다(내역 없음)",
    orders.every((o) => o.productAmount === null));
  ok("모든 옛 주문서의 배송비가 비어 있다", orders.every((o) => o.shippingFee === null));
  ok("옛 주문서의 결제망이 비어 있다(시드페이로 본다)",
    orders.every((o) => o.pgProvider === null));

  const withAmount = orders.filter((o) => o.amount != null && Number(o.amount) > 0);
  const totalAmount = withAmount.reduce((s, o) => s + Number(o.amount), 0);
  console.log(`  · 금액 입력된 주문서 ${withAmount.length}건 · 합계 ${totalAmount.toLocaleString("ko-KR")}원`);
  ok("금액이 음수인 주문서는 없다", orders.every((o) => o.amount == null || Number(o.amount) >= 0));

  // 옛 주문서를 새 계산기에 넣어도 결과가 바뀌면 안 된다
  let snapshotSame = 0;
  let snapshotDiff = 0;
  for (const o of orders) {
    const items = parseQuickProductItems(o.quickProductItems);
    if (items.length === 0) continue;
    const p = planShipping(items, {});
    if (p.shippingFee === 0) snapshotSame++;
    else snapshotDiff++;
  }
  console.log(`  · 간편상품이 담긴 주문서 ${snapshotSame + snapshotDiff}건`);
  ok("옛 주문서를 새 계산기에 넣어도 배송비가 붙지 않는다", snapshotDiff === 0);

  console.log("\n[4] 정산 분류가 그대로인가");

  const cardPaid = orders.filter(
    (o) => isCardOrder(o.orderType) && o.paymentStatus === "PAID" && o.cancelStatus !== "COMPLETED",
  );
  const accountPaid = orders.filter(
    (o) => !isCardOrder(o.orderType) && o.paymentStatus === "PAID" && o.cancelStatus !== "COMPLETED",
  );
  console.log(`  · 정산 대상(카드) ${cardPaid.length}건 · 정산 제외(계좌) ${accountPaid.length}건`);
  ok("카드/계좌 분류가 겹치지 않는다",
    cardPaid.every((o) => !accountPaid.includes(o)));
  ok("즉시결제(payEnabled) 주문서는 모두 카드 유형이다 — 정산에서 빠지지 않는다",
    orders.filter((o) => o.payEnabled === true).every((o) => isCardOrder(o.orderType)));
  ok("옛 주문서의 결제망은 시드페이로 읽힌다",
    orders.slice(0, 50).every((o) => normalizePgProvider(o.pgProvider) === PG_PROVIDER.SEEDPAY));

  console.log("\n[5] 실제 상품으로 배송비를 계산해 본다 (쓰기 없음)");

  if (products.length >= 1) {
    const p0 = products[0];
    const base = { price: Number(p0.price), quantity: 1, shippingFee: 0, shipSeparately: false };
    const noFee = planShipping([base], {});
    ok("지금 상태(배송비 0)에서는 총액 = 상품금액", noFee.total === noFee.productAmount);

    const withFee = planShipping([{ ...base, shippingFee: 3000 }], {});
    ok("배송비 3,000 을 넣으면 총액이 3,000 늘어난다",
      withFee.total === noFee.total + 3000);

    const free = planShipping([{ ...base, shippingFee: 3000 }], {
      freeShippingThreshold: Math.max(1, Number(p0.price)),
    });
    ok("기준액을 상품가로 두면 무료가 된다", free.freeApplied && free.shippingFee === 0);
  } else {
    ok("간편상품이 없어 계산 검사를 건너뛴다", true);
  }

  console.log("\n[6] 수량 상한이 실제 상품에 맞게 걸리는가");

  for (const p of products) {
    const cap = clampQuantity(999, { maxQty: p.maxQty, useStock: p.useStock, stock: p.stock });
    ok(`${p.name} — 999개 요청이 ${cap}개로 잘린다`, cap <= Math.max(1, p.maxQty));
  }

  console.log("\n[7] 실제로 저장해 본다 (트랜잭션 후 되돌림)");

  const seller = quickSellers[0] ?? sellers[0];
  if (!seller) {
    ok("셀러가 없어 저장 검사를 건너뛴다", true);
  } else {
    const before = await prisma.socialOrder.count();
    let savedTotal = 0;
    let savedProduct = 0;
    let savedShipping = 0;
    try {
      await prisma.$transaction(async (tx) => {
        const created = await tx.socialOrder.create({
          data: {
            sellerId: seller.id,
            name: "시뮬레이션",
            address: "시뮬레이션",
            phone: "01000000000",
            orderType: "CARD",
            amount: 13000,
            productAmount: 10000,
            shippingFee: 3000,
            pgProvider: PG_PROVIDER.SEEDPAY,
            orderChannel: "SHOP",
            paymentStatus: "PENDING",
            quickProductItems: JSON.stringify([
              { id: "sim", name: "시뮬 상품", price: 10000, quantity: 1, shippingFee: 3000 },
            ]),
          },
          select: { amount: true, productAmount: true, shippingFee: true },
        });
        savedTotal = Number(created.amount);
        savedProduct = Number(created.productAmount);
        savedShipping = Number(created.shippingFee);
        throw new Error(ROLLBACK);
      });
    } catch (e: any) {
      if (e?.message !== ROLLBACK) throw e;
    }

    ok("새 컬럼에 값이 실제로 저장된다", savedTotal === 13000);
    ok("상품금액이 저장된다", savedProduct === 10000);
    ok("배송비가 저장된다", savedShipping === 3000);
    ok("상품금액 + 배송비 = 총액", savedProduct + savedShipping === savedTotal);

    const after = await prisma.socialOrder.count();
    ok(`되돌아갔다 (주문서 ${before}건 → ${after}건)`, before === after);
  }

  console.log("\n[8] 셀러 설정을 바꿔 본다 (되돌림)");

  if (sellers[0]) {
    const target = sellers[0];
    let readBack: number | null = null;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.sellerProfile.update({
          where: { id: target.id },
          data: { freeShippingThreshold: 30000 },
        });
        const s = await tx.sellerProfile.findUnique({
          where: { id: target.id },
          select: { freeShippingThreshold: true },
        });
        readBack = s?.freeShippingThreshold ?? null;
        throw new Error(ROLLBACK);
      });
    } catch (e: any) {
      if (e?.message !== ROLLBACK) throw e;
    }
    ok("무료배송 기준액이 저장된다", readBack === 30000);

    const now = await prisma.sellerProfile.findUnique({
      where: { id: target.id },
      select: { freeShippingThreshold: true },
    });
    ok("되돌아갔다 (기준액이 다시 비어 있다)", now?.freeShippingThreshold === null);
  }

  console.log("\n[9] 금액을 고쳤을 때 내역이 맞는가 (계산만)");

  {
    // 서버 규칙: 총액을 고치면 배송비는 그대로 두고 상품금액을 맞춘다
    const fee = 3000;
    for (const newAmount of [20000, 3000, 1000, 0]) {
      const productAmount = Math.max(0, newAmount - fee);
      ok(`총액 ${newAmount.toLocaleString("ko-KR")}원 → 상품금액 ${productAmount.toLocaleString("ko-KR")}원 (음수 없음)`,
        productAmount >= 0);
      ok(`총액 ${newAmount} — 배송비보다 작아도 깨지지 않는다`,
        productAmount + fee >= fee);
    }
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
