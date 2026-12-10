/**
 * 2026-08-31_game_overlay_token.sql 적용 — 게임 오버레이 토큰 컬럼.
 *
 *   미리보기:  cd app && npx tsx ../scripts/sql/apply-game-overlay-token.ts
 *   실행:      cd app && npx tsx ../scripts/sql/apply-game-overlay-token.ts --apply
 *
 * 컬럼을 추가하고, 기존 게임에 토큰을 채운다(백필).
 * 기존 행의 다른 값은 하나도 건드리지 않는다. 이미 적용돼 있으면 아무것도 하지 않는다(멱등).
 */

const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");
const { newOverlayToken } = require("../../app/src/lib/gameSecrets");

const prisma: any = new PrismaClient();
const APPLY = process.argv.includes("--apply");

async function hasColumn(col: string): Promise<boolean> {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) c FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'games' AND COLUMN_NAME = ?`,
    col,
  );
  return Number(rows[0]?.c ?? 0) > 0;
}

async function hasIndex(name: string): Promise<boolean> {
  const rows: any[] = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*) c FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'games' AND INDEX_NAME = ?`,
    name,
  );
  return Number(rows[0]?.c ?? 0) > 0;
}

async function main() {
  console.log(APPLY ? "\n※ 실제로 적용합니다 (--apply)" : "\n※ 미리보기만 합니다 (적용하려면 --apply)");

  const total = Number((await prisma.$queryRawUnsafe(`SELECT COUNT(*) c FROM games`))[0].c);
  console.log(`\n게임 ${total}건`);

  const colExists = await hasColumn("overlayToken");
  const idxExists = await hasIndex("games_overlayToken_key");
  console.log(`  overlayToken 컬럼 : ${colExists ? "이미 있음" : "없음 → 추가 필요"}`);
  console.log(`  고유 인덱스        : ${idxExists ? "이미 있음" : "없음 → 추가 필요"}`);

  if (!colExists) {
    if (!APPLY) {
      console.log("\n적용하면 실행될 문장:");
      console.log("  ALTER TABLE `games` ADD COLUMN `overlayToken` VARCHAR(64) NULL;");
    } else {
      await prisma.$executeRawUnsafe("ALTER TABLE `games` ADD COLUMN `overlayToken` VARCHAR(64) NULL");
      console.log("  → 컬럼 추가 완료");
    }
  }
  if (!idxExists) {
    if (!APPLY) {
      console.log("  CREATE UNIQUE INDEX `games_overlayToken_key` ON `games`(`overlayToken`);");
    } else if (colExists || APPLY) {
      await prisma.$executeRawUnsafe("CREATE UNIQUE INDEX `games_overlayToken_key` ON `games`(`overlayToken`)");
      console.log("  → 고유 인덱스 추가 완료");
    }
  }

  // ── 백필: 토큰이 비어 있는 게임에 토큰을 채운다 ──
  if (!APPLY && !colExists) {
    console.log(`\n백필 대상: 컬럼 추가 후 ${total}건 전부`);
    console.log("\n미리보기 끝. 적용하려면 --apply 를 붙이세요.\n");
    return;
  }

  const targets: any[] = await prisma.$queryRawUnsafe(
    "SELECT id, title FROM games WHERE overlayToken IS NULL OR overlayToken = ''",
  );
  console.log(`\n토큰 없는 게임: ${targets.length}건`);
  if (!APPLY) {
    for (const t of targets) console.log(`  · ${t.title}`);
    console.log("\n미리보기 끝. 적용하려면 --apply 를 붙이세요.\n");
    return;
  }

  let done = 0;
  for (const t of targets) {
    // 만에 하나 충돌하면 다시 뽑는다
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await prisma.$executeRawUnsafe("UPDATE games SET overlayToken = ? WHERE id = ?", newOverlayToken(), t.id);
        done++;
        break;
      } catch (e: any) {
        if (attempt === 4) throw e;
      }
    }
  }
  console.log(`  → ${done}건 토큰 발급 완료`);

  const left = Number(
    (await prisma.$queryRawUnsafe(
      "SELECT COUNT(*) c FROM games WHERE overlayToken IS NULL OR overlayToken = ''",
    ))[0].c,
  );
  const after = Number((await prisma.$queryRawUnsafe(`SELECT COUNT(*) c FROM games`))[0].c);
  console.log(`\n확인: 게임 ${after}건(변동 ${after - total}) · 토큰 없는 게임 ${left}건`);
  console.log(left === 0 && after === total ? "정상 완료\n" : "※ 확인 필요\n");
}

main().finally(() => prisma.$disconnect());
