/**
 * 2026-09-07 평생번호 구매링크 컬럼 반영 + 기존 상품 번호 백필
 *
 *   cd app && npx tsx ../scripts/sql/apply-mo-purchase-link.ts
 *
 * 몇 번 돌려도 안전하다. 이미 있으면 건너뛰고, 번호가 없는 상품에만 번호를 붙인다.
 * 컬럼 추가만 하며 아무것도 지우지 않는다.
 */

import { prisma } from "@/lib/prisma";

async function hasColumn(table: string, column: string) {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    table,
    column,
  );
  return Number(rows?.[0]?.n ?? 0) > 0;
}

async function hasIndex(table: string, index: string) {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) AS n FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    table,
    index,
  );
  return Number(rows?.[0]?.n ?? 0) > 0;
}

async function addColumn(table: string, column: string, ddl: string, note: string) {
  if (await hasColumn(table, column)) {
    console.log(`  · ${table}.${column} — 이미 있음 (건너뜀)`);
    return;
  }
  await prisma.$executeRawUnsafe(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${ddl}`);
  console.log(`  + ${table}.${column} — 추가함`);
  console.log(`      ${note}`);
}

async function main() {
  console.log("\n── 평생번호 구매링크 컬럼 반영 ──────────────────\n");

  const productsBefore = await prisma.sellerQuickProduct.count();
  const messagesBefore = await prisma.moMessage.count();

  await addColumn(
    "seller_quick_products",
    "linkNo",
    "INT NULL",
    "셀러별 상품 번호 — 문자로 \"3번\" 하면 이 번호로 찾는다",
  );
  await addColumn(
    "seller_profiles",
    "moLinkTemplate",
    "TEXT NULL",
    "구매링크 회신 문구 (비면 코드 기본값)",
  );
  await addColumn(
    "mo_messages",
    "linkNos",
    "VARCHAR(100) NULL",
    "문자에서 읽어낸 상품 번호 — 있으면 구매링크가 나간 건",
  );

  // ── 기존 상품 번호 백필 ──────────────────────────────────────
  // 셀러별로 등록 순서(sortOrder, createdAt)대로 1부터. 이미 번호가 있는 상품은 건너뛰고
  // 그 다음 번호부터 이어 붙인다.
  const rows = await prisma.sellerQuickProduct.findMany({
    select: { id: true, sellerId: true, linkNo: true },
    orderBy: [{ sellerId: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const nextNo = new Map<string, number>();
  for (const r of rows) {
    if (r.linkNo != null) {
      nextNo.set(r.sellerId, Math.max(nextNo.get(r.sellerId) ?? 0, r.linkNo));
    }
  }
  let filled = 0;
  for (const r of rows) {
    if (r.linkNo != null) continue;
    const no = (nextNo.get(r.sellerId) ?? 0) + 1;
    nextNo.set(r.sellerId, no);
    await prisma.sellerQuickProduct.update({ where: { id: r.id }, data: { linkNo: no } });
    filled++;
  }
  console.log(`  · 번호 백필 — ${filled}개 상품에 번호를 붙임`);

  // 유니크 인덱스는 번호가 다 채워진 뒤에 건다 (중복이 있으면 여기서 실패한다)
  const idx = "seller_quick_products_sellerId_linkNo_key";
  if (await hasIndex("seller_quick_products", idx)) {
    console.log(`  · ${idx} — 이미 있음 (건너뜀)`);
  } else {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE \`seller_quick_products\` ADD UNIQUE INDEX \`${idx}\` (\`sellerId\`, \`linkNo\`)`,
    );
    console.log(`  + ${idx} — 추가함`);
  }

  const ok =
    (await hasColumn("seller_quick_products", "linkNo")) &&
    (await hasColumn("seller_profiles", "moLinkTemplate")) &&
    (await hasColumn("mo_messages", "linkNos"));
  const productsAfter = await prisma.sellerQuickProduct.count();
  const messagesAfter = await prisma.moMessage.count();
  const missing = await prisma.sellerQuickProduct.count({ where: { linkNo: null } });
  console.log(
    `\n  확인: 컬럼 ${ok ? "있음" : "없음"} · 상품 ${productsBefore}→${productsAfter}개(번호 없는 상품 ${missing}개) · 문자 ${messagesBefore}→${messagesAfter}건\n`,
  );
  if (!ok || productsBefore !== productsAfter || messagesBefore !== messagesAfter || missing > 0) {
    process.exitCode = 1;
  }
}

main().finally(() => prisma.$disconnect());
