/**
 * 2026-10-06 도입문의 상세내용 + 접수 위치 컬럼 반영
 *
 *   cd app && npx tsx ../scripts/sql/apply-inquiry-detail.ts
 *
 * 몇 번 돌려도 안전하다. 이미 있는 컬럼은 건너뛴다.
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

const COLUMNS: [string, string, string][] = [
  ["message", "TEXT NULL", "문의 내용(선택 입력)"],
  ["source", "VARCHAR(30) NULL", "도입문의 버튼 위치"],
  ["pagePath", "VARCHAR(255) NULL", "문의한 화면 경로"],
  ["shopSlug", "VARCHAR(191) NULL", "통해 들어온 셀러샵 주소"],
  ["shopName", "VARCHAR(191) NULL", "통해 들어온 셀러샵 이름"],
];

async function main() {
  console.log("\n── 도입문의 상세 컬럼 반영 ──────────────────────\n");
  const before: any[] = await prisma.$queryRawUnsafe("SELECT COUNT(*) AS n FROM `inquiries`");

  for (const [col, type, desc] of COLUMNS) {
    if (await hasColumn("inquiries", col)) {
      console.log(`  · inquiries.${col} — 이미 있음 (건너뜀)`);
    } else {
      await prisma.$executeRawUnsafe(`ALTER TABLE \`inquiries\` ADD COLUMN \`${col}\` ${type}`);
      console.log(`  + inquiries.${col} — 추가함 (${desc})`);
    }
  }

  let ok = true;
  for (const [col] of COLUMNS) ok = ok && (await hasColumn("inquiries", col));
  const after: any[] = await prisma.$queryRawUnsafe("SELECT COUNT(*) AS n FROM `inquiries`");
  const b = Number(before?.[0]?.n ?? 0), a = Number(after?.[0]?.n ?? 0);
  console.log(`\n  확인: 컬럼 ${ok ? "5개 모두 있음" : "누락 있음"} · 도입문의 ${b}건 → ${a}건\n`);
  if (!ok || b !== a) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
