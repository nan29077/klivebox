require("../klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("../../src/generated/prisma");
const db = new PrismaClient();
const root = "http://127.0.0.1:3099";
const tag = "mb" + randomUUID().replaceAll("-", "").slice(0, 14);
const password = randomUUID();
const partner = tag + "p", agency = tag + "a", presenter = tag + "s", product = tag + "item";

async function api(access, body, query = "", expected = 200) {
  const result = await fetch(root + "/api/klive" + query, {
    headers: { "Content-Type": "application/json", ...(access ? { Authorization: "Bearer " + access } : {}) },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  const data = await result.json();
  const ok = Array.isArray(expected) ? expected.includes(result.status) : result.status === expected;
  assert.ok(ok, (body?.action || query || "조회") + " " + result.status + " " + (data.error || ""));
  return data;
}

async function fixtures() {
  const hash = await bcrypt.hash(password, 10);
  for (const [id, role] of [[partner, "MIDDLE_ADMIN"], [agency, "BUYER"], [presenter,"SELLER"]])
    await db.user.create({ data: { id, email: id + "@klivebox.test", name: tag, password: hash, role, isActive: true } });
  await db.middleAdminProfile.create({ data: { id: partner, userId: partner, name: tag, isActive: true, isApproved: true } });
  await db.mallAgency.create({ data: { id: agency, name: tag, code: tag.slice(-8), isActive: true } });
  await db.kliveboxAgencyAccount.create({ data: { agencyId: agency, userId: agency, status: "APPROVED" } });
  await db.sellerProfile.create({ data: { id: presenter, userId: presenter, slug: presenter, shopName: tag, isApproved: true, middleAdminId: partner } });
  await db.mallSellerTag.create({ data: { userId: presenter, agencyId: agency } });
  await db.product.create({ data: { id: product, name: tag, slug: product, sellerId: presenter, basePrice: 13000, supplyPrice: 7000, priceModel: "SUPPLY", saleChannel: "LIVE", isActive: true, isApproved: true } });
}

async function test(id) {
  const host = id !== presenter;
  const login = await api(null, { action: "login", email: id + "@klivebox.test", password, name: tag });
  let token = login.access;
  const first = await api(token);
  assert.equal(first.rehearsal, true, "개발 서버 전용 검사입니다.");
  if (host) {
    assert.equal(first.rooms.length, 5);
    const roomId = first.rooms[3].id;
    await api(token, { action: "switchRoom", roomId: presenter }, "", 403);
    const switched = await api(token, { action: "switchRoom", roomId });
    await api(token, null, "", 401);
    const renewed = await api(null, { action: "refresh", refresh: switched.refresh });
    token = renewed.access;
    assert.equal((await api(token)).roomId, roomId);
  } else {
    assert.equal(first.rooms, undefined);
    await api(token, { action: "switchRoom", roomId: first.roomId }, "", 403);
  }
  const roomId = (await api(token)).roomId;
  await db.sellerShopProduct.create({ data: { sellerId: roomId, productId: product, isApproved: true, isActive: true } });
  const prep = await api(token, null, "?setup");
  assert.ok(prep.products.some(p => p.id === product));
  if (host) assert.ok(prep.presenters.some(p => p.id === presenter));
  const create = { action: "createShow", roomId, title: tag + " 라이브", productIds: [product], ...(host ? { appearSellerId: presenter } : {}) };
  await api(token, { ...create, roomId: "wrong" }, "", 409);
  if (host) await api(token, { ...create, appearSellerId: "wrong" }, "", [400,403]);
  await api(token, { ...create, productIds: ["wrong"] }, "", 400);
  const made = await api(token, create);
  assert.ok(made.liveId && !made.streamKey);
  const liveId = made.liveId;
  const show = (await api(token)).shows.find(s => s.id === liveId);
  assert.equal(show.status, "SCHEDULED");
  if(host) assert.equal(show.presenter, tag);
  const initialProducts = (await api(token, null, "?setup&liveId=" + liveId)).selected;
  assert.equal(initialProducts[0].id, product);
  const edit = { action: "saveProducts", roomId, liveId, productIds: [], initialProducts };
  await api(token, edit);
  await api(token, edit, "", 409);
  await api(token, { ...edit, productIds: [product], initialProducts: [] });
  await api(token, { action: "take", liveId }, "", 503);
  assert.equal((await api(token)).shows.find(s => s.id === liveId).status, "SCHEDULED");
  assert.equal((await (await fetch(root + "/api/live-room/" + roomId)).json()).code, null);
  // 웹에서 먼저 시작한 외부 라이브도 앱에서 상품을 관리하되 송출 키와 주소는 반환하지 않는다.
  const external = await db.liveStream.create({ data: {
    sellerId: roomId, shareCode: randomUUID().slice(0, 10), title: tag, status: "LIVE", startedAt: new Date(),
    platform: "YOUTUBE", streamKey: "test-only", externalUrl: "https://example.invalid/qa",
  } });
  try {
    const mobile = await api(token, null, "?mobile=1");
    assert.equal(mobile.shows[0].id, external.id);
    assert.equal(mobile.shows[0].streamKey, undefined);
    assert.equal(mobile.shows[0].externalUrl, undefined);
    assert.equal(mobile.shows[0].canConnect, false);
    assert.equal((await api(token)).shows.some(s => s.id === external.id), false);
    const setup = () => api(token, null, "?setup&liveId=" + external.id);
    assert.equal((await setup()).isLive, true);
    const add = { action: "manageProduct", roomId, liveId: external.id, productId: product,
      number: 0, current: "", previousPrice: null, intent: "feature" };
    await api(token, { ...add, roomId: "wrong" }, "", 409);
    await api(token, { ...add, liveId }, "", 409);
    const added = await api(token, add);
    assert.equal(added.number, 1);
    assert.equal(added.current, product);
    await api(token, add, "", 409);
    const price = { ...add, number: 1, current: product, intent: "price", price: 11000 };
    await api(token, { ...price, price: 14000 }, "", 400);
    if (host) await api(token, { ...price, price: 5000 }, "", 400);
    assert.equal((await api(token, price)).price, 11000);
    await api(token, price, "", 409);
    const row = (await setup()).selected[0];
    assert.deepEqual([row.active, row.number, row.basePrice, row.price], [true, 1, 13000, 11000]);
    await api(token, { ...add, number: 1, current: product, previousPrice: 11000, intent: "stop" });
    assert.equal((await setup()).selected[0].pastRank, 0);
    await api(token, { ...price, intent: "priceAndFeature", current: "", previousPrice: 11000, price: null });
    assert.equal((await setup()).selected[0].price, null);
    await api(token, { action: "take", liveId: external.id }, "", 404);
    await api(token, { action: "connectDirect", liveId: external.id, roomId }, "", 409);
    if(host) {
      assert.equal(mobile.rooms.find(r => r.id === roomId).live, true);
      const again = await api(null, { action: "login", email: id + "@klivebox.test", password, name: tag });
      assert.equal((await api(again.access)).roomId, roomId);
      await api(again.access, { action: "logout" });
    }
  } finally {
    await db.setting.deleteMany({ where: { key: "live.productHistory." + external.id } });
    await db.liveStream.deleteMany({ where: { id: external.id, sellerId: roomId, title: tag } });
  }
  await api(token, { action: "logout" });
  await api(token, null, "", 401);
  console.log(id === partner ? "파트너" : host ? "에이전시" : "셀러", "앱 로그인·방송실 권한·방송 생성·상품 교체·공개 대기 확인");
}

async function cleanup() {
  const hosts = { in: [partner, agency] };
  const slots = await db.kliveboxLiveChannelSlot.findMany({ where: { hostId: hosts } });
  const sellerId = { in: [presenter, ...slots.map(s => s.sellerId)] };
  const people = await db.sellerProfile.findMany({ where: { id: sellerId }, select: { userId: true } });
  await db.$transaction([
    db.studioDevice.deleteMany({ where: { sellerId, name: tag } }),
    db.kliveboxLiveAppearance.deleteMany({ where: { hostId: hosts } }),
    db.liveStreamProduct.deleteMany({ where: { productId: product } }),
    db.liveStream.deleteMany({ where: { sellerId, status: "SCHEDULED" } }),
    db.sellerShopProduct.deleteMany({ where: { productId: product } }),
    db.product.deleteMany({ where: { id: product } }),
    db.kliveboxPartnerSellerSplit.deleteMany({ where: { sellerId } }),
    db.kliveboxLiveChannelSlot.deleteMany({ where: { hostId: hosts } }),
    db.mallSellerTag.deleteMany({ where: { userId: presenter } }),
    db.sellerProfile.deleteMany({ where: { id: sellerId } }),
    db.kliveboxAgencyAccount.deleteMany({ where: { agencyId: agency } }),
    db.mallAgency.deleteMany({ where: { id: agency } }),
    db.middleAdminProfile.deleteMany({ where: { id: partner } }),
    db.user.deleteMany({ where: { id: { in: [partner, agency, presenter, ...people.map(p => p.userId)] } } }),
  ]);
}
(async () => {
  try {
    await fixtures();
    for (const id of [partner, agency, presenter]) await test(id);
  } finally {
    await cleanup();
  }
})().catch(e => { console.error(e.message.slice(-650), e.stack.split("\n").slice(-2)); process.exitCode=1; }).finally(()=>db.$disconnect());
