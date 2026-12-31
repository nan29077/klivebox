// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-31 세 번째 전체 점검 수정분: 정산을 동시에 누를 때, 엑셀 대량 등록의 재고·가격, 저장 중 들어온 주문과 재고,
// 샵 링크 주소, 비밀번호 8자, 카테고리 삭제, 파트너 비활성화, 남의 계좌·송출 키가 새지 않는지, 방송실 첫 생성을 실제 Next 서버(HTTP)와 로컬 DB로 확인한다. 실행(app 폴더):
//   node --env-file=.env --require=./scripts/mall-tests/react-cache-for-sim.cjs --import tsx scripts/fix-tests/audit-1231c-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import * as XLSX from "xlsx";
import { PrismaClient } from "@/generated/prisma";
import { columnsForMode, DIRECT_COLUMNS } from "@/lib/bulkProductColumns";
import { webHref } from "@/lib/webLink";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "a31c" + randomUUID().slice(0, 8);
let pass = 0, fail = 0;
const eq = (actual: unknown, expected: unknown, label: string) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, "나온 값", JSON.stringify(actual)?.slice(0, 300), "기대", JSON.stringify(expected)); }
};
async function makeUser(role: string, key: string) {
  const user = await db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true } });
  return { id: user.id };
}
async function login(u, role, extra = {}) {
  const token = await encode({ token: { sub: u.id, role, name: TAG, email: `${u.id}@sim.test`, mfaVerified: true, ...extra }, secret: process.env.AUTH_SECRET || "", salt: "klivebox.session" });
  return { ...u, cookie: `klivebox.session=${token}` };
}
async function call(who, method: string, path: string, body?: unknown) {
  const form = body instanceof FormData;
  const r = await fetch(BASE + path, { method, redirect: "manual", headers: { cookie: who.cookie, ...(body && !form ? { "Content-Type": "application/json" } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
function excel(columns, rows, fields = {}) {
  const sheet = XLSX.utils.aoa_to_sheet([columns.map((c) => c.header), ...rows.map((r) => columns.map((c) => r[c.key] ?? ""))]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "s");
  const fd = new FormData();
  fd.set("file", new File([XLSX.write(book, { type: "buffer", bookType: "xlsx" })], "a.xlsx"));
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

async function main() {
  const [su, au, mu, b1u, b2u] = await Promise.all([makeUser("SELLER", "s"), makeUser("SUPER_ADMIN", "a"), makeUser("MIDDLE_ADMIN", "m"), makeUser("BRAND_ADMIN", "b1"), makeUser("BRAND_ADMIN", "b2")]);
  const seller = await db.sellerProfile.create({ data: { userId: su.id, shopName: TAG, slug: TAG, isApproved: true } });
  const mid = await db.middleAdminProfile.create({ data: { userId: mu.id, name: TAG, isApproved: true } });
  const brand1 = await db.brandProfile.create({ data: { userId: b1u.id, brandName: TAG + "1", isApproved: true, middleAdminId: mid.id } });
  const brand2 = await db.brandProfile.create({ data: { userId: b2u.id, brandName: TAG + "2", isApproved: true } });
  const [s, admin, middle, brandUser] = await Promise.all([login(su, "SELLER", { sellerSlug: TAG }), login(au, "SUPER_ADMIN"), login(mu, "MIDDLE_ADMIN", { middleAdminId: mid.id }), login(b1u, "BRAND_ADMIN")]);

  console.log("\n── 상품 등록 ──");
  const reg = await call(brandUser, "POST", "/api/products/register", { name: TAG + "b", basePrice: 1000, supplyPrice: 500, brandId: brand2.id });
  eq(reg.json?.product?.brandId, brand1.id, "브랜드 계정은 다른 브랜드 번호를 보내도 자기 브랜드로 등록된다");
  eq((await call(admin, "POST", "/api/products/register", { name: "x", basePrice: 1000, priceModel: "COMMISSION", sellerCommissionRate: 150 })).status, 400, "셀러 수수료 150%는 거절한다");
  eq((await call(admin, "POST", "/api/products/register", { name: "x", basePrice: 1000, priceModel: "COMMISSION" })).status, 400, "수수료 제공인데 수수료율이 비면 거절한다");

  const bulk = await call(s, "POST", "/api/products/bulk-register", excel(columnsForMode("seller"), [
    { name: TAG + "엑셀1", basePrice: "12,000", stock: "1,000" },
    { name: TAG + "엑셀2", basePrice: "5000", options: "빨강:5,500:2,000;파랑::30" },
    { name: TAG + "엑셀3", basePrice: "5000", comparePrice: "3000" },
    { name: TAG + "엑셀4", basePrice: "5000", options: "빨강::1;빨강::2" },
    { name: TAG + "엑셀5", basePrice: "5000", stock: "많음" },
    { name: TAG + "엑셀6", basePrice: "5000", thumbnail: "https://x.kr/" + "a".repeat(3000) },
  ]));
  eq(bulk.json?.results?.map((r) => r.ok), [true, true, false, false, false, false], "엑셀 상품 등록: 정상 줄만 저장된다");
  eq(/prisma|Invalid|column/i.test(bulk.text), false, "엑셀 실패 안내에 내부 오류 글자가 보이지 않는다");
  const [e1, e2] = await Promise.all(["엑셀1", "엑셀2"].map((n) => db.product.findFirst({ where: { name: TAG + n }, include: { variants: { orderBy: { sortOrder: "asc" } } } })));
  eq([Number(e1.basePrice), e1.totalStock], [12000, 1000], "'1,000'으로 적은 재고가 1,000개로 저장된다(전에는 1개)");
  eq([e2.variants.map((v) => [Number(v.price), v.stock]), e2.totalStock], [[[5500, 2000], [5000, 30]], 2030], "옵션의 가격·재고 쉼표도 그대로 읽는다");
  const direct = await call(s, "POST", "/api/seller/direct-products/bulk-register", excel(DIRECT_COLUMNS, [{ name: TAG + "일반", basePrice: "9,900", stock: "2,500" }, { name: "0원", basePrice: "0" }]));
  const dp = await db.directProduct.findFirst({ where: { name: TAG + "일반" } });
  eq([direct.json?.successCount, direct.json?.failedCount, dp.stock], [1, 1, 2500], "일반상품 엑셀도 같은 규칙으로 읽는다");
  eq([(await call(s, "PUT", `/api/seller/direct-products/${dp.id}`, { name: "가".repeat(300) })).status, (await call(s, "PUT", `/api/seller/direct-products/${dp.id}`, { price: 999999999 })).status], [400, 400], "너무 긴 이름·너무 큰 가격은 오류 대신 안내한다");
  eq([(await call(s, "PUT", `/api/seller/direct-products/${dp.id}`, { stock: 7 })).status, (await db.directProduct.findUnique({ where: { id: dp.id } })).stock], [200, 7], "일반상품 재고 수정은 그대로 된다");

  console.log("\n── 재고 수정과 주문이 겹칠 때 ──");
  for (const path of ["/api/seller/products/", "/api/products/"]) {
    await db.product.update({ where: { id: e1.id }, data: { totalStock: 1000 } });
    const body = path.includes("seller") ? { totalStock: 1100, totalStockBase: 1000 } : { name: e1.name, basePrice: 12000, stock: 1100, stockBase: 1000 };
    const orders = Array.from({ length: 12 }, () => db.$transaction((tx) => tx.product.updateMany({ where: { id: e1.id, totalStock: { gte: 1 } }, data: { totalStock: { decrement: 1 } } }), { isolationLevel: "ReadCommitted" }));
    const [edit] = await Promise.all([call(s, "PUT", path + e1.id, body), ...orders]);
    eq([edit.status, (await db.product.findUnique({ where: { id: e1.id } })).totalStock], [200, 1088], `저장하는 순간 팔린 12개가 재고에서 빠진다(${path})`);
  }

  console.log("\n── 정산을 동시에 누를 때 ──");
  const old = new Date(Date.now() - 60 * 864e5);
  const p = await db.product.findUnique({ where: { id: reg.json.product.id } });
  const mkOrder = (k, qty) => db.order.create({ data: { orderNumber: TAG + k, userId: su.id, sellerId: seller.id, status: "DELIVERED", paymentStatus: "COMPLETED", deliveryStatus: "DELIVERED", paidAt: old, createdAt: old, totalAmount: 1000 * qty, finalAmount: 1000 * qty, shippingName: "홍", shippingPhone: "010", shippingAddress: "서울", items: { create: { productId: p.id, productName: "x", quantity: qty, price: 1000, totalPrice: 1000 * qty, supplyPriceSnap: 500 } } } });
  const o1 = await mkOrder("o1", 10);
  for (let i = 0; i < 3; i++) await db.middleAdminCommission.create({ data: { middleAdminId: mid.id, orderId: o1.id, source: "BRAND", orderAmount: 1000, marginAmount: 100, createdAt: new Date(+old + i * 1000) } });
  const pays = await Promise.all([0, 1, 2, 3].map((i) => call(admin, "POST", "/api/admin/middle-settlements", { middleAdminId: mid.id, periodStart: new Date(+old - 864e5 - i * 1000).toISOString() })));
  eq([pays.filter((r) => r.status === 200).length, await db.middleAdminSettlement.count({ where: { middleAdminId: mid.id } })], [1, 1], "파트너 정산을 네 곳에서 동시에 눌러도 한 번만 지급된다");
  eq(pays.every((r) => r.status < 500), true, "나머지는 오류가 아니라 안내로 끝난다");

  await db.product.update({ where: { id: p.id }, data: { supplyPrice: 900 } });
  const page = (await call(middle, "GET", "/api/middle/brand-settlements")).json.brandPayouts.find((x) => x.id === brand1.id);
  eq([page.totalSupply, page.remainingAmount], [5000, 5000], "공급가를 나중에 바꿔도 지난 주문은 주문 때 공급가로 계산한다");
  const ms = (totalSupply) => call(middle, "POST", "/api/middle/brand-settlements", { brandId: brand1.id, periodLabel: "12월", totalSupply, totalSales: 0, orderCount: 1 });
  eq([(await ms(-100)).status, (await ms("abc")).status, (await ms(5001)).status], [400, 400, 400], "음수·글자·실제보다 큰 브랜드 정산은 만들 수 없다");
  const three = await Promise.all([ms(3000), ms(3000), ms(3000)]);
  eq([three.filter((r) => r.status === 200).length, await db.brandSettlement.count({ where: { brandId: brand1.id } })], [1, 1], "브랜드 정산을 동시에 만들어도 남은 금액을 넘지 않는다");
  const sid = three.find((r) => r.status === 200).json.id;
  eq([(await call(middle, "DELETE", "/api/middle/brand-settlements", { id: sid })).status, (await call(middle, "DELETE", "/api/middle/brand-settlements", { id: sid })).status], [200, 409], "지급 전 정산을 삭제할 수 있다(전에는 삭제 버튼이 항상 실패)");
  await db.orderItem.updateMany({ where: { orderId: o1.id }, data: { recipientRole: "BRAND", recipientId: brand1.id } });
  const bs = await Promise.all([0, 1, 2].map(() => call(admin, "POST", "/api/admin/brand-settlements", { brandId: brand1.id, periodLabel: "12월" })));
  eq([bs.filter((r) => r.status === 200).length, bs.every((r) => r.status < 500), await db.brandSettlement.count({ where: { brandId: brand1.id } })], [1, true, 1], "본사 브랜드 정산도 동시에 눌러서 한 번만 만들어진다");

  console.log("\n── 계정·링크·카테고리 ──");
  for (const [who, path, b] of [[admin, "/api/admin/middle-admins", { name: "a" }], [admin, "/api/admin/brands", { brandName: "a" }], [middle, "/api/middle/brands", { brandName: "a" }]])
    eq((await call(who, "POST", path, { ...b, email: `${randomUUID()}@sim.test`, password: "1234" })).status, 400, `4자리 비밀번호는 거절한다: ${path}`);
  eq([(await call(admin, "PUT", "/api/admin/middle-admins", { middleAdminId: mid.id, isActive: false })).status, (await db.user.findUnique({ where: { id: mu.id } })).isActive], [200, false], "파트너 비활성화");
  eq([webHref("instagram.com/abc"), webHref("javascript:alert(1)"), webHref("/shop/a", true), webHref("//evil.com", true)], ["https://instagram.com/abc", null, "/shop/a", "https://evil.com/"], "링크 주소 정리 규칙");
  const shop = (b) => call(s, "PUT", "/api/seller/shop", b);
  eq([(await shop({ instagramUrl: "javascript:alert(1)" })).status, (await shop({ shopName: " " })).status, (await shop({ instagramUrl: "instagram.com/abc", youtubeUrl: "" })).status], [400, 400, 200], "샵 링크에 이상한 주소·빈 샵 이름은 거절한다");
  const saved = await db.sellerProfile.findUnique({ where: { id: seller.id } });
  eq([saved.instagramUrl, saved.youtubeUrl, saved.shopName], ["https://instagram.com/abc", null, TAG], "https를 빼고 적어도 제대로 열리는 주소로 저장된다");
  eq([(await call(s, "PATCH", "/api/seller/shop", { liveLink: "javascript:1" })).status, (await call(s, "PATCH", "/api/seller/shop", { liveLink: "youtube.com/live/abc" })).status], [400, 200], "외부 라이브 링크도 같은 규칙");
  const cat = await db.category.create({ data: { name: TAG, slug: TAG } });
  await db.product.update({ where: { id: e1.id }, data: { categoryId: cat.id } });
  eq([(await call(admin, "DELETE", `/api/admin/categories?id=${cat.id}`)).status, (await db.product.findUnique({ where: { id: e1.id } })).categoryId], [409, cat.id], "상품이 연결된 카테고리는 지워지지 않는다");
  await db.product.update({ where: { id: e1.id }, data: { categoryId: null } });
  eq((await call(admin, "DELETE", `/api/admin/categories?id=${cat.id}`)).status, 200, "빈 카테고리는 지울 수 있다");

  console.log("\n── 남에게 보이면 안 되는 정보 ──");
  await db.sellerProfile.update({ where: { id: seller.id }, data: { youtubeRefreshToken: "SECRETyt", ivsStreamKey: "SECRETivs" } });
  await db.brandProfile.update({ where: { id: brand1.id }, data: { accountNumber: "SECRETacc" } });
  await db.product.update({ where: { id: p.id }, data: { hqCostPrice: 7171717, isApproved: true, isActive: true } });
  const other = await login(await makeUser("BUYER", "buyer"), "BUYER");
  await db.order.update({ where: { id: o1.id }, data: { userId: other.id } });
  await db.wishlist.create({ data: { userId: other.id, productId: p.id } });
  const mine = await call(other, "GET", "/api/my/overview");
  eq([mine.status, mine.json?.orders?.[0]?.seller?.shopName, mine.json?.wishlists?.[0]?.product?.id, /SECRET|7171717/.test(mine.text)], [200, TAG, p.id, false], "구매자의 내 정보에 셀러 송출 키·유튜브 연결 정보·브랜드 계좌가 실리지 않는다");
  const seen = await call(s, "GET", `/api/products/${p.id}`);
  eq([seen.status, seen.json?.product?.brand?.brandName, /SECRET|7171717/.test(seen.text)], [200, TAG + "1", false], "셀러가 보는 상품 정보에 브랜드 계좌·본사 원가가 실리지 않는다");
  eq(Number((await call(admin, "GET", `/api/products/${p.id}`)).json?.product?.hqCostPrice), 7171717, "본사 원가는 최고관리자에게만 보인다");

  console.log("\n── 채널 방송실을 처음 열 때 ──");
  const pu = await makeUser("MIDDLE_ADMIN", "p"), pm = await db.middleAdminProfile.create({ data: { userId: pu.id, name: TAG + "p", isApproved: true } });
  const partner = await login(pu, "MIDDLE_ADMIN", { middleAdminId: pm.id });
  const hosts = await Promise.all(Array.from({ length: 6 }, () => call(partner, "GET", "/api/live-channel/host")));
  eq([hosts.map((r) => r.status), await db.kliveboxLiveChannelSlot.count({ where: { hostId: pm.id } })], [Array(6).fill(200), hosts[0].json?.settings?.maxConcurrent], "요청이 겹쳐도 방송실이 오류 없이 한 벌만 만들어진다");

  console.log(`\n통과 ${pass} / 실패 ${fail}`);
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { await db.$disconnect(); process.exit(fail ? 1 : 0); });
