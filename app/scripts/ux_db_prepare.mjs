// ux_db_prepare.mjs  (2026-10-08)  -- run from the app folder (where package.json is)
//   node scripts/ux_db_prepare.mjs check     : read-only report (changes nothing)
//   node scripts/ux_db_prepare.mjs prepare   : backup + add new columns + safety fixes (no DROP)
// Order: prepare -> deploy new code -> `npx prisma db push` (removes group-buy table/columns).
// Messages are English on purpose (Windows console encoding).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

// load DATABASE_URL from .env if not set
if (!process.env.DATABASE_URL) {
  try {
    const env = readFileSync(new URL("../.env", import.meta.url), "utf8");
    const m = env.match(/^\s*DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
    if (m) process.env.DATABASE_URL = m[1];
  } catch {}
}
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL not found (.env)"); process.exit(1); }

const { PrismaClient } = require("../src/generated/prisma");
const prisma = new PrismaClient();
const mode = process.argv[2] || "check";
const q = (sql, ...p) => prisma.$queryRawUnsafe(sql, ...p);
const x = (sql, ...p) => prisma.$executeRawUnsafe(sql, ...p);
const n = (v) => Number(v ?? 0);

async function tableExists(t) {
  const r = await q("SELECT COUNT(*) c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?", t);
  return n(r[0].c) > 0;
}
async function columnExists(t, c) {
  const r = await q("SELECT COUNT(*) c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?", t, c);
  return n(r[0].c) > 0;
}
async function userIdIndexes() {
  // indexes on cart_items whose FIRST column is userId
  const r = await q("SELECT DISTINCT index_name AS i FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'cart_items' AND column_name = 'userId' AND seq_in_index = 1");
  return r.map((row) => row.i);
}
async function dupGroups() {
  return q(`SELECT userId, productId, variantId, sellerId, MIN(id) keepId, SUM(quantity) qty, COUNT(*) c
            FROM cart_items GROUP BY userId, productId, variantId, sellerId HAVING COUNT(*) > 1`);
}

async function report() {
  console.log("=== DB:", (await q("SELECT DATABASE() d"))[0].d);
  const gb = await tableExists("group_buy_campaigns");
  console.log("group_buy_campaigns table:", gb ? "exists" : "already removed");
  if (gb) console.log("  campaign rows:", n((await q("SELECT COUNT(*) c FROM group_buy_campaigns"))[0].c));
  if (await columnExists("orders", "campaignId"))
    console.log("orders with campaignId:", n((await q("SELECT COUNT(*) c FROM orders WHERE campaignId IS NOT NULL"))[0].c));
  if (await columnExists("cart_items", "campaignId"))
    console.log("cart_items with campaignId:", n((await q("SELECT COUNT(*) c FROM cart_items WHERE campaignId IS NOT NULL"))[0].c));
  console.log("cart duplicate groups (same user/product/variant/seller):", (await dupGroups()).length);
  console.log("cart_items indexes starting with userId:", JSON.stringify(await userIdIndexes()));
  for (const [t, c] of [["social_orders", "deliveryCourier"], ["social_orders", "deliveryTracking"], ["social_orders", "shippedAt"], ["seller_profiles", "shippingAlimtalkEnabled"]])
    console.log(`new column ${t}.${c}:`, (await columnExists(t, c)) ? "exists" : "missing");
}

async function prepare() {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  // 1) backup (JSON file) of everything that will be dropped later.
  //    Not stored as DB tables: `prisma db push` would drop unknown tables.
  const backup = {};
  if (await tableExists("group_buy_campaigns")) backup.group_buy_campaigns = await q("SELECT * FROM group_buy_campaigns");
  for (const t of ["orders", "settlements", "cart_items"])
    if (await columnExists(t, "campaignId")) backup[`${t}_campaignId`] = await q(`SELECT id, campaignId FROM ${t} WHERE campaignId IS NOT NULL`);
  if (await columnExists("products", "allowGroupBuy")) backup.products_allowGroupBuy = await q("SELECT id, allowGroupBuy FROM products");
  if (await columnExists("seller_profiles", "featureGroupBuy")) backup.seller_profiles_featureGroupBuy = await q("SELECT id, featureGroupBuy FROM seller_profiles");
  backup.cart_items_all = await q("SELECT * FROM cart_items");
  const file = new URL(`../tmp/db_backup_groupbuy_${stamp}_${Date.now()}.json`, import.meta.url);
  mkdirSync(new URL("../tmp/", import.meta.url), { recursive: true });
  writeFileSync(file, JSON.stringify(backup, (k, v) => (typeof v === "bigint" ? v.toString() : v && v.constructor?.name === "Decimal" ? v.toString() : v), 2));
  console.log("backup written:", decodeURIComponent(file.pathname), "(" + Object.entries(backup).map(([k, v]) => `${k}=${v.length}`).join(", ") + ")");
  // 2) new columns (additive; old code keeps working)
  if (!(await columnExists("social_orders", "deliveryCourier"))) { await x("ALTER TABLE `social_orders` ADD COLUMN `deliveryCourier` VARCHAR(50) NULL"); console.log("added social_orders.deliveryCourier"); }
  if (!(await columnExists("social_orders", "deliveryTracking"))) { await x("ALTER TABLE `social_orders` ADD COLUMN `deliveryTracking` VARCHAR(50) NULL"); console.log("added social_orders.deliveryTracking"); }
  if (!(await columnExists("social_orders", "shippedAt"))) { await x("ALTER TABLE `social_orders` ADD COLUMN `shippedAt` DATETIME(3) NULL"); console.log("added social_orders.shippedAt"); }
  if (!(await columnExists("seller_profiles", "shippingAlimtalkEnabled"))) { await x("ALTER TABLE `seller_profiles` ADD COLUMN `shippingAlimtalkEnabled` BOOLEAN NOT NULL DEFAULT false"); console.log("added seller_profiles.shippingAlimtalkEnabled"); }
  // 3) the userId foreign key needs its own index once the old unique (with campaignId) is dropped (MySQL error 1553)
  const standalone = (await userIdIndexes()).filter((i) => !/campaignId/.test(i));
  if (standalone.length === 0) {
    await x("CREATE INDEX `cart_items_userId_fkey` ON `cart_items`(`userId`)");
    console.log("created index cart_items_userId_fkey");
  }
  // 4) merge duplicate cart rows that differ only by campaignId (sum quantities, keep one row)
  const groups = await dupGroups();
  for (const g of groups) {
    await prisma.$transaction([
      prisma.$executeRawUnsafe("UPDATE cart_items SET quantity = ? WHERE id = ?", n(g.qty), g.keepId),
      prisma.$executeRawUnsafe(
        "DELETE FROM cart_items WHERE userId = ? AND productId = ? AND sellerId = ? AND variantId <=> ? AND id <> ?",
        g.userId, g.productId, g.sellerId, g.variantId, g.keepId),
    ]);
  }
  if (groups.length) console.log("merged duplicate cart groups:", groups.length);
  console.log("prepare: done");
}

try {
  if (mode === "prepare") { await report(); await prepare(); console.log("--- after ---"); await report(); }
  else await report();
} catch (e) {
  console.error("ERROR:", e?.message || e);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
