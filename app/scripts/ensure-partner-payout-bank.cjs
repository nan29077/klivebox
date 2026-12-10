// 배포 잠금 안에서 실행한다. 기존 정산 자료는 그대로 두고 신규 신청의 계좌 보관 칸만 추가한다.
const { PrismaClient } = require("../src/generated/prisma");
const db = new PrismaClient();
async function ensureColumn() {
  const rows = await db.$queryRaw`
    SELECT DATA_TYPE AS dataType FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'middle_manager_settlements' AND column_name = 'payoutBank'
  `;
  if (rows.length) {
    // MariaDB(운영 DB)는 JSON 열을 longtext 로 저장해 information_schema 에 longtext 로 보인다(2026-12-09)
    if (!["json", "longtext"].includes(String(rows[0].dataType).toLowerCase())) throw Error("정산 계좌 보관 열의 자료형을 확인해 주세요.");
    return;
  }
  await db.$executeRaw`ALTER TABLE middle_manager_settlements ADD COLUMN payoutBank JSON NULL`;
  console.log("파트너 출금 계좌 보관 열 추가 완료");
}
ensureColumn().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
