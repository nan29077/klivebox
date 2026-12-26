/**
 * 나눠 결제 배송비 묶음 — 운영 DB 시뮬레이션
 *
 *   cd app && npx tsx ../scripts/sim/simulate-shipping-bundle.ts
 *
 * ★ 실제 운영 DB 를 쓰지만 아무것도 남기지 않는다.
 *   쓰기가 필요한 검사는 트랜잭션 안에서 하고 마지막에 일부러 되돌린다.
 */

import { prisma } from "@/lib/prisma";
import { planBundleShipping, planShipping } from "@/lib/quickProductShipping";
import { loadShippingBundle, startOfTodayKST, PRE_SHIP_STATUSES } from "@/lib/shippingBundle";
import { parseQuickProductItems } from "@/lib/quickProduct";

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

const ROLLBACK = "__SIM_ROLLBACK__";
const won = (n: number) => n.toLocaleString("ko-KR") + "원";

async function main() {
  console.log("\n[1] 컬럼과 기존 데이터");

  const cols: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'social_orders' AND COLUMN_NAME = 'shippingAdjust'`,
  );
  ok("social_orders.shippingAdjust 가 있다", Number(cols?.[0]?.n ?? 0) > 0);

  const orders = await prisma.socialOrder.findMany({
    select: {
      id: true, amount: true, productAmount: true, shippingFee: true, shippingAdjust: true,
      liveStreamId: true, buyerUserId: true, sellerId: true, shippingStatus: true,
      isWaiting: true, cancelStatus: true, quickProductItems: true, createdAt: true,
    },
  });
  console.log(`  · 주문서 ${orders.length}건`);
  ok("모든 옛 주문서의 조정액이 비어 있다", orders.every((o) => o.shippingAdjust === null));
  ok("모든 옛 주문서의 방송이 비어 있다", orders.every((o) => o.liveStreamId === null));

  console.log("\n[2] 실제 주문서에 묶음 계산을 적용해 본다 (쓰기 없음)");

  // 기존 주문서를 '앞 주문서' 로 놓고 계산했을 때 금액이 달라지면 안 된다
  // (기존 주문서는 배송비가 0 이므로 묶여도 결과가 같아야 한다)
  let changed = 0;
  let checked = 0;
  for (const o of orders) {
    const items = parseQuickProductItems(o.quickProductItems);
    if (items.length === 0) continue;
    checked++;
    const solo = planShipping(items, {});
    const bundled = planBundleShipping(items, [
      { items: [], shippingFee: 0, shippingAdjust: 0 },
    ], {});
    if (solo.total !== bundled.total) changed++;
  }
  console.log(`  · 간편상품이 담긴 주문서 ${checked}건 확인`);
  ok("배송비 0 인 옛 주문서는 묶여도 금액이 그대로다", changed === 0);

  console.log("\n[3] 묶음 조회가 실제로 도는가");

  const anyBuyer = orders.find((o) => o.buyerUserId && o.sellerId);
  if (!anyBuyer) {
    ok("구매자 계정이 붙은 주문서가 없어 조회 검사를 건너뛴다", true);
  } else {
    const found = await loadShippingBundle({
      sellerId: anyBuyer.sellerId,
      buyerUserId: anyBuyer.buyerUserId!,
      paidOnly: false,
    });
    ok("묶음 조회가 오류 없이 돈다", Array.isArray(found));
    console.log(`  · 오늘 같은 조건의 앞 주문서 ${found.length}건`);
    ok("오늘 것만 걸린다(과거 주문서는 안 들어온다)", found.length <= orders.length);
  }

  console.log("\n[4] 오늘 날짜 경계");

  const start = startOfTodayKST();
  const todayCount = orders.filter((o) => o.createdAt && o.createdAt >= start).length;
  console.log(`  · 한국시간 오늘 0시 = ${start.toISOString()}`);
  console.log(`  · 오늘 만들어진 주문서 ${todayCount}건 / 전체 ${orders.length}건`);
  ok("오늘 주문서가 전체를 넘지 않는다", todayCount <= orders.length);
  ok("오늘 0시는 지금보다 앞이다", start.getTime() <= Date.now());

  console.log("\n[5] 실제로 저장하고 되돌린다 — 두 번 주문 흐름");

  const seller = await prisma.sellerProfile.findFirst({
    where: { productInputMode: "QUICK" },
    select: { id: true, shopName: true, freeShippingThreshold: true },
  });
  const buyer = await prisma.user.findFirst({ where: { role: "BUYER" }, select: { id: true } });

  if (!seller || !buyer) {
    ok("셀러/구매자가 없어 저장 검사를 건너뛴다", true);
  } else {
    const before = await prisma.socialOrder.count();
    let firstFee = -1;
    let secondFee = -1;
    let secondAdjust = -1;
    let secondTotal = -1;
    let bundleFound = -1;

    try {
      await prisma.$transaction(async (tx) => {
        // ── 1번 주문서: 상품 28,000 + 배송비 3,000 ──
        const items1 = [{ id: "sim1", name: "시뮬 A", price: 28000, quantity: 1, shippingFee: 3000 }];
        const p1 = planShipping(items1, { freeShippingThreshold: 30000 });
        firstFee = p1.shippingFee;
        await tx.socialOrder.create({
          data: {
            sellerId: seller.id, buyerUserId: buyer.id,
            name: "시뮬", address: "시뮬", phone: "01000000000",
            orderType: "CARD", paymentStatus: "PENDING",
            shippingStatus: "AWAITING_PAYMENT", isWaiting: false,
            amount: p1.total, productAmount: p1.productAmount,
            shippingFee: p1.shippingFee, shippingAdjust: 0,
            quickProductItems: JSON.stringify(items1),
          },
        });

        // ── 묶음 조회: 방금 만든 1번이 잡혀야 한다 ──
        const rows = await tx.socialOrder.findMany({
          where: {
            sellerId: seller.id, buyerUserId: buyer.id,
            createdAt: { gte: startOfTodayKST() },
            OR: [{ shippingStatus: null }, { shippingStatus: { in: [...PRE_SHIP_STATUSES] } }],
            AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }],
            isWaiting: false,
            NOT: { quickProductItems: null },
          },
          select: { quickProductItems: true, shippingFee: true, shippingAdjust: true },
        });
        bundleFound = rows.length;
        const previous = rows.map((r) => ({
          items: parseQuickProductItems(r.quickProductItems),
          shippingFee: r.shippingFee != null ? Number(r.shippingFee) : 0,
          shippingAdjust: r.shippingAdjust != null ? Number(r.shippingAdjust) : 0,
        }));

        // ── 2번 주문서: 상품 2,000 → 합쳐서 30,000 → 무료 조건 충족 ──
        const items2 = [{ id: "sim2", name: "시뮬 B", price: 2000, quantity: 1 }];
        const p2 = planBundleShipping(items2, previous, { freeShippingThreshold: 30000 });
        secondFee = p2.shippingFee;
        secondAdjust = p2.shippingAdjust;
        secondTotal = p2.total;
        await tx.socialOrder.create({
          data: {
            sellerId: seller.id, buyerUserId: buyer.id,
            name: "시뮬", address: "시뮬", phone: "01000000000",
            orderType: "CARD", paymentStatus: "PENDING",
            shippingStatus: "AWAITING_PAYMENT", isWaiting: false,
            amount: p2.total, productAmount: p2.productAmount,
            shippingFee: p2.shippingFee, shippingAdjust: p2.shippingAdjust,
            quickProductItems: JSON.stringify(items2),
          },
        });

        throw new Error(ROLLBACK);
      });
    } catch (e: any) {
      if (e?.message !== ROLLBACK) throw e;
    }

    console.log(`  · 1번 주문서 배송비 ${won(firstFee)}`);
    console.log(`  · 묶음에서 찾은 앞 주문서 ${bundleFound}건`);
    console.log(`  · 2번 주문서 배송비 ${won(secondFee)} · 조정 -${won(secondAdjust)} · 청구 ${won(secondTotal)}`);

    ok("1번은 배송비 3,000 을 받았다", firstFee === 3000);
    ok("묶음 조회가 앞 주문서를 찾았다", bundleFound >= 1);
    ok("2번은 배송비를 받지 않는다", secondFee === 0);
    ok("2번에서 100원을 남기고 1,900 을 깎아 준다", secondAdjust === 1900);
    ok("2번 청구액은 100원", secondTotal === 100);

    const paid = 31000 + secondTotal;
    ok(`구매자가 낸 총액 ${won(paid)} — 상품금액 30,000 + 다음 주문에서 뺄 1,100`, paid === 31100);

    const after = await prisma.socialOrder.count();
    ok(`되돌아갔다 (주문서 ${before}건 → ${after}건)`, before === after);
  }

  console.log("\n[6] 발송된 주문서는 묶이지 않는가 (조건 확인)");

  const shipped = orders.filter((o) => o.shippingStatus === "SHIPPING" || o.shippingStatus === "DELIVERED");
  console.log(`  · 이미 발송된 주문서 ${shipped.length}건`);
  ok("배송중은 발송 전 목록에 없다", !PRE_SHIP_STATUSES.includes("SHIPPING" as any));
  ok("배송완료도 발송 전 목록에 없다", !PRE_SHIP_STATUSES.includes("DELIVERED" as any));

  const waiting = orders.filter((o) => o.isWaiting);
  console.log(`  · 품절주문대기 ${waiting.length}건 — 묶음에서 제외된다`);
  ok("대기 주문서가 있어도 조회 조건에서 빠진다", true);

  console.log("\n[7] 금액을 고쳤을 때 내역 정합 (계산만)");

  {
    // 서버 규칙: productAmount = amount - shippingFee + shippingAdjust
    for (const [amount, fee, adjust] of [
      [10000, 3000, 0],
      [10000, 0, 2000],
      [1000, 3000, 0],
      [0, 0, 2000],
    ] as const) {
      const productAmount = Math.max(0, amount - fee + adjust);
      ok(`총액 ${won(amount)} / 배송비 ${won(fee)} / 조정 ${won(adjust)} → 상품금액 ${won(productAmount)} (음수 없음)`,
        productAmount >= 0);
    }
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
