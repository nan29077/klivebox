/**
 * 2026-08-30_alimtalk_sent.sql 적용 — 주문서 알림톡 발송 이력 컬럼.
 *
 *   미리보기:  cd app && npx tsx ../scripts/sql/apply-alimtalk-sent.ts
 *   실행:      cd app && npx tsx ../scripts/sql/apply-alimtalk-sent.ts --apply
 *
 * 값을 추가만 하는 ALTER 다. 기존 데이터는 건드리지 않는다.
 * 이미 적용돼 있으면 아무것도 하지 않는다(멱등).
 */

const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

async function hasColumn(col: string): Promise<boolean> {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) c FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'social_orders' AND COLUMN_NAME = ?`,
    col,
  );
  return Number(rows[0]?.c ?? 0) > 0;
}

async function main() {
  console.log(APPLY ? "\n※ 실제로 적용합니다 (--apply)" : "\n※ 미리보기만 합니다 (적용하려면 --apply)");

  const before = await prisma.socialOrder.count();
  console.log(`\n주문서 ${before}건`);

  const hasAt = await hasColumn("alimtalkSentAt");
  const hasCount = await hasColumn("alimtalkSentCount");
  console.log(`  alimtalkSentAt    : ${hasAt ? "이미 있음" : "없음 → 추가 필요"}`);
  console.log(`  alimtalkSentCount : ${hasCount ? "이미 있음" : "없음 → 추가 필요"}`);

  if (hasAt && hasCount) {
    console.log("\n이미 적용돼 있습니다. 할 일이 없습니다.\n");
    return;
  }
  if (!APPLY) {
    console.log("\n적용하지 않았습니다.\n");
    return;
  }

  if (!hasAt) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `social_orders` ADD COLUMN `alimtalkSentAt` DATETIME(3) NULL AFTER `paidAt`",
    );
    console.log("  + alimtalkSentAt 추가됨");
  }
  if (!hasCount) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `social_orders` ADD COLUMN `alimtalkSentCount` INT NOT NULL DEFAULT 0 AFTER `alimtalkSentAt`",
    );
    console.log("  + alimtalkSentCount 추가됨");
  }

  const after = await prisma.socialOrder.count();
  console.log(`\n주문서 건수 ${before} → ${after} ${before === after ? "(변동 없음 ✓)" : "★ 변동 발생!"}`);

  const okAt = await hasColumn("alimtalkSentAt");
  const okCount = await hasColumn("alimtalkSentCount");
  console.log(`컬럼 확인: alimtalkSentAt=${okAt} alimtalkSentCount=${okCount}`);

  // 기존 데이터가 그대로인지 표본 확인
  const sample = await prisma.$queryRawUnsafe(
    "SELECT COUNT(*) c FROM social_orders WHERE alimtalkSentCount <> 0 OR alimtalkSentAt IS NOT NULL",
  );
  console.log(`발송 이력이 붙은 건: ${(sample as any[])[0]?.c} (0이어야 정상)`);

  if (before !== after || !okAt || !okCount) process.exitCode = 1;
}

main()
  .catch((e: any) => {
    console.error("적용 실패:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
