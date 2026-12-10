// 기존 주문과 장바구니를 보존한다. 배포 잠금 안에서 호출하며 부분 적용 후 재실행할 수 있다.
const { PrismaClient } = require("../src/generated/prisma");
const db = new PrismaClient();

async function ensure() {
  const columns = await db.$queryRaw`SELECT COLUMN_NAME AS name FROM information_schema.columns
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items'`;
  const indices = await db.$queryRaw`SELECT DISTINCT TABLE_NAME AS tbl, INDEX_NAME AS name
    FROM information_schema.statistics WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('order_items','cart_items')`;
  const hasIndex = (table, name) => indices.some(row => row.tbl === table && row.name === name);
  const changes = [];
  for (const [name, type] of Object.entries({
    sourceCartItemId: "VARCHAR(191)", liveOriginId: "VARCHAR(191)", appearSellerId: "VARCHAR(191)",
    appearHostType: "VARCHAR(10)", appearHostId: "VARCHAR(191)", appearRate: "DECIMAL(5,2)",
  })) {
    if (!columns.some(row => row.name === name)) changes.push("ADD COLUMN " + name + " " + type + " NULL");
  }
  for (const [index, cols] of [["order_items_appearSellerId_idx", "appearSellerId"], ["order_items_appearHostType_appearHostId_idx", "appearHostType,appearHostId"]]) {
    if (!hasIndex("order_items", index)) changes.push("ADD INDEX " + index + " (" + cols + ")");
  }
  if (changes.length) await db.$executeRawUnsafe("ALTER TABLE order_items " + changes.join(", "));
  await db.$executeRaw`CREATE TABLE IF NOT EXISTS ivs_stream_bindings (
    sellerId VARCHAR(191) NOT NULL, streamId VARCHAR(191) NOT NULL, liveStreamId VARCHAR(191) NOT NULL,
    signalAt DATETIME(3) NOT NULL, PRIMARY KEY (sellerId,streamId)
  ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
  if (!hasIndex("cart_items", "cart_items_userId_productId_idx")) {
    await db.$executeRaw`ALTER TABLE cart_items ADD INDEX cart_items_userId_productId_idx (userId,productId)`;
  }
  // 방송별로 같은 SKU를 담을 수 있도록 예전 합산 인덱스만 제거한다. 새 코드에서는 회원 행 잠금으로 동시 담기를 직렬화한다.
  if (hasIndex("cart_items", "cart_items_userId_productId_variantId_sellerId_key")) {
    await db.$executeRaw`ALTER TABLE cart_items DROP INDEX cart_items_userId_productId_variantId_sellerId_key`;
  }
  console.log("라이브 주문·녹화 스키마 준비 완료");
}
ensure().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
