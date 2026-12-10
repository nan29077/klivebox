/**
 * 2026-09-05 배송비 조정 컬럼 반영
 *
 *   cd app && npx tsx ../scripts/sql/apply-shipping-adjust.ts
 *
 * 몇 번 돌려도 안전하다. 이미 있으면 건너뛴다.
 */

import { prisma } from "@/lib/prisma";

async function hasColumn(table: string, column: string) {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    table, column,
  );
  return Number(rows?.[0]?.n ?? 0) > 0;
}

async function main() {
  console.log("\n── 배송비 조정 컬럼 반영 ──────────────────────\n");

  const before = await prisma.socialOrder.count();

  if (await hasColumn("social_orders", "shippingAdjust")) {
    console.log("  · social_orders.shippingAdjust — 이미 있음 (건너뜀)");
  } else {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `social_orders` ADD COLUMN `shippingAdjust` DECIMAL(12,2) NULL",
    );
    console.log("  + social_orders.shippingAdjust — 추가함");
    console.log("      앞 주문서에서 받은 배송비를 이번 주문서에서 빼 준 금액");
  }

  const ok = await hasColumn("social_orders", "shippingAdjust");
  const after = await prisma.socialOrder.count();
  console.log(`\n  확인: 컬럼 ${ok ? "있음" : "없음"} · 주문서 ${before}건 → ${after}건\n`);
  if (!ok || before !== after) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
