// 배포 잠금 안에서 실행한다. 장바구니에 '담은 방송' 칸만 추가한다(기존 장바구니 자료는 그대로).
const { PrismaClient } = require("../src/generated/prisma");
const db = new PrismaClient();
async function ensureColumn() {
  const rows = await db.$queryRaw`
    SELECT DATA_TYPE AS dataType FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'cart_items' AND column_name = 'liveStreamId'
  `;
  if (rows.length) return;
  await db.$executeRaw`ALTER TABLE cart_items ADD COLUMN liveStreamId VARCHAR(191) NULL`;
  console.log("장바구니 담은 방송 열 추가 완료");
}
ensureColumn().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
