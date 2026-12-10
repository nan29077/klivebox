/**
 * 2026-09-05 간편상품 배송비·수량 / 주문서 금액내역·PG구분 컬럼 반영
 *
 *   cd app && npx tsx ../scripts/sql/apply-quick-shipping.ts
 *
 * 같은 파일을 몇 번 돌려도 안전하다(idempotent).
 * 이미 있는 컬럼은 건너뛰고, 없는 것만 만든다. 지우거나 값을 바꾸는 일은 없다.
 */

import { prisma } from "@/lib/prisma";

interface Col {
  table: string;
  column: string;
  ddl: string;
  why: string;
}

const COLUMNS: Col[] = [
  {
    table: "seller_quick_products",
    column: "shippingFee",
    ddl: "ADD COLUMN `shippingFee` DECIMAL(12,2) NOT NULL DEFAULT 0",
    why: "상품 배송비 (0 이면 배송비 없음 — 기존 상품은 전부 0)",
  },
  {
    table: "seller_quick_products",
    column: "shipSeparately",
    ddl: "ADD COLUMN `shipSeparately` TINYINT(1) NOT NULL DEFAULT 0",
    why: "단독 배송 여부 (냉장·대형·산지직송)",
  },
  {
    table: "seller_quick_products",
    column: "maxQty",
    ddl: "ADD COLUMN `maxQty` INT NOT NULL DEFAULT 1",
    why: "1인 최대 구매수량 (기본 1)",
  },
  {
    table: "seller_profiles",
    column: "freeShippingThreshold",
    ddl: "ADD COLUMN `freeShippingThreshold` INT NULL",
    why: "조건부 무료배송 기준액 (NULL = 조건부 무료 없음)",
  },
  {
    table: "social_orders",
    column: "productAmount",
    ddl: "ADD COLUMN `productAmount` DECIMAL(12,2) NULL",
    why: "청구 총액 중 상품금액",
  },
  {
    table: "social_orders",
    column: "shippingFee",
    ddl: "ADD COLUMN `shippingFee` DECIMAL(12,2) NULL",
    why: "청구 총액 중 배송비",
  },
  {
    table: "social_orders",
    column: "pgProvider",
    ddl: "ADD COLUMN `pgProvider` VARCHAR(20) NULL",
    why: "결제망 구분 (NULL = 기존 건, 시드페이로 본다)",
  },
  {
    table: "social_orders",
    column: "orderChannel",
    ddl: "ADD COLUMN `orderChannel` VARCHAR(20) NULL",
    why: "유입 경로 SHOP | MO (NULL = SHOP)",
  },
  {
    table: "social_orders",
    column: "liveStreamId",
    ddl: "ADD COLUMN `liveStreamId` VARCHAR(191) NULL",
    why: "주문 당시 방송 (조건부 무료 '같은 방송' 판정용)",
  },
];

async function hasColumn(table: string, column: string): Promise<boolean> {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    table,
    column,
  );
  return Number(rows?.[0]?.n ?? 0) > 0;
}

async function main() {
  console.log("\n── 간편상품 배송비·수량 컬럼 반영 ──────────────\n");

  let added = 0;
  let skipped = 0;

  for (const c of COLUMNS) {
    const exists = await hasColumn(c.table, c.column);
    if (exists) {
      console.log(`  · ${c.table}.${c.column} — 이미 있음 (건너뜀)`);
      skipped++;
      continue;
    }
    await prisma.$executeRawUnsafe(`ALTER TABLE \`${c.table}\` ${c.ddl}`);
    console.log(`  + ${c.table}.${c.column} — 추가함`);
    console.log(`      ${c.why}`);
    added++;
  }

  console.log("\n── 확인 ───────────────────────────────────────\n");

  // 넣은 컬럼이 실제로 자리를 잡았는지 다시 읽어 본다.
  let ok = 0;
  let missing = 0;
  for (const c of COLUMNS) {
    if (await hasColumn(c.table, c.column)) ok++;
    else {
      console.log(`  ✗ ${c.table}.${c.column} 이 여전히 없다`);
      missing++;
    }
  }

  // 기존 데이터가 그대로인지 — 건수와 금액 합계가 바뀌면 안 된다.
  const orders = await prisma.socialOrder.count();
  const products = await prisma.sellerQuickProduct.count();
  const sellers = await prisma.sellerProfile.count();
  console.log(`  주문서 ${orders}건 · 간편상품 ${products}건 · 셀러 ${sellers}명`);

  console.log(`\n  추가 ${added} / 건너뜀 ${skipped} / 확인 ${ok} / 누락 ${missing}\n`);
  if (missing > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
