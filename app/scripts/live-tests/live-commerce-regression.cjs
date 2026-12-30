const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// node --env-file=.env --import tsx scripts/live-tests/live-commerce-regression.cjs
require("../klivebox-local-network.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
assert.equal(databaseUrl.pathname, "/klivebox_dev");
const tag = "liveqa" + randomUUID().slice(0, 10);
const owner = { user: { id: tag, role: "SELLER" } };
const buyers = [1, 2, 3].map(n => ({ user: { id: tag + n, role: "BUYER" } }));
let session = owner;
const load = Module._load;
const sent = [];
// 인증과 외부 발송만 대체한다. DB, 인앱 알림 생성, 가격 계산과 상태 전환은 실제 코드를 사용한다.
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/live/hostRoom") return { roomAuth: async () => session, studioAuth: async () => session };
  if (name === "@/lib/auth") return { auth: async () => session };
  if (name === "@/lib/alimtalkEngine") return { sendTemplatedAlimtalk: async ({ recipients }) => {
    sent.push(...recipients.map(r => r.name));
    return { notified: true, successCount: recipients.length };
  } };
  if (name === "@/lib/aron") return { getAronUsableRates: async () => ({}) };
  if (name === "./CheckoutClient") return { default: () => null, __esModule: true };
  return load.call(this, name, ...args);
};
const React = global.React = require("react");
React.cache ??= fn => fn;
const { prisma: db } = require("@/lib/prisma");
const api = require("@/app/api/live/route");
const reg = require("@/app/api/products/register/route");
const reminder = require("@/app/api/live/reminder/route");
const cart = require("@/app/api/cart/route");
const checkout = require("@/app/(public)/checkout/page").default;
const url = "http://127.0.0.1:3099/api/live";
async function call(route, body, method = "POST") {
  const res = await route[method](new Request(url, { method, body: JSON.stringify(body) }));
  return { status: res.status, data: await res.json() };
}
const act = (action, liveId, extra = {}) => call(api, { action, liveId, ...extra });
const register = (name, liveTarget, quickRequestId) => call(reg, {
  name: tag + name, basePrice: 12000, stock: 2, freeShipping: true, liveTarget, quickRequestId,
});
const userIds = [tag, ...buyers.map(b => b.user.id)];
async function run() {
  try {
    await db.user.create({ data: {
      id: tag, email: tag + "@klivebox.test", role: "SELLER", name: tag,
      sellerProfile: { create: { id: tag, slug: tag, shopName: tag, isApproved: true } },
    } });
    for (const [i, { user: { id } }] of buyers.entries()) {
      await db.user.create({ data: {
        id, email: id + "@klivebox.test", role: "BUYER", name: id, phone: "0100000000" + i,
        buyerProfile: { create: { id, liveAlimtalkOptIn: i !== 2 } },
      } });
    }
    // A6: 알림톡은 셀러 잔액만큼만 보내므로 시험용 잔액을 넣어 둔다
    await db.alimtalkAccount.create({ data: { sellerId: tag, balance: 50 } });
    const first = (await register("첫상품")).data.product.id;
    const { id, shareCode } = (await act("create", null, {
      title: tag, productIds: [first], livePrices: { [first]: 9000 },
    })).data.live;
    const next = (await act("create", null, { title: tag + "B" })).data.live.id;
    const get = async query => (await api.GET(new Request(url + "?" + query))).json();
    const info = () => get("mode=detail&code=" + shareCode);
    await db.sellerFollower.create({ data: { sellerId: tag, buyerId: buyers[1].user.id } });
    session = null;
    const alarm = enabled => call(reminder, { liveId: id, enabled }, "PUT");
    assert.equal((await alarm(true)).status, 401);
    for (const [i, buyer] of buyers.entries()) {
      session = buyer;
      assert.equal((await alarm(i !== 1)).status, 200);
      assert.equal((await alarm(i !== 1)).status, 200);
    }
    session = owner;
    assert.equal((await act("end", next)).status, 409);
    assert.equal((await act("start", id)).status, 200);
    assert.equal((await act("start", id)).status, 409);
    assert.equal((await act("start", next)).status, 409);
    const notifications = await db.notification.findMany({ where: { userId: { in: userIds }, type: "live_start" } });
    assert.deepEqual(notifications.map(n => n.userId).sort(), [tag + 1, tag + 3]);
    assert.deepEqual(sent, [tag + 1]);
    session = buyers[0];
    assert.equal((await alarm(false)).status, 409);
    session = owner;
    console.log("통과 · 예약 신청, 팔로워 해제, 전체 알림톡 동의, 중복·시작 이후 신청 차단");

    const like = require("@/app/api/live/[code]/like/route");
    const sendHeart = () => like.POST(new Request(url, { method: "POST" }), { params: { code: shareCode } });
    session = null;
    assert.equal((await sendHeart()).status, 401);
    for (const buyer of buyers) {
      session = buyer;
      const replies = await Promise.all(Array.from({ length: 5 }, async (_, i) => {
        const [res] = await Promise.all([sendHeart(), db.liveStream.updateMany({ where: { id }, data: { viewerCount: i } })]);
        return res.json();
      }));
      assert.equal(replies.filter(r => r.added).length, 1);
      assert(replies.every(r => r.liked));
    }
    assert.equal((await db.liveStream.findUnique({ where: { id } })).likeCount, 3);
    session = owner;
    console.log("통과 · 좋아요는 로그인한 계정마다 한 번, 연속으로 눌러도 한 번만 집계");
    const key = randomUUID();
    const target = { liveId: id, feature: true };
    const retries = await Promise.all([register("정상가", target, key), register("정상가", target, key)]);
    const normal = retries[0].data.product.id;
    assert.equal(retries[1].data.product.id, normal);
    assert.equal((await register("수정", target, key)).status, 409);
    const more = await Promise.all([1, 2, 3].map(i => register("추가" + i, { ...target, livePrice: 7300 }, randomUUID())));
    assert(more.every(r => r.status === 200));
    assert.equal((await register("정상가", target, key)).data.replayed, true);
    const products = () => db.liveStreamProduct.findMany({ where: { liveStreamId: id }, orderBy: { sortOrder: "asc" } });
    const rows = await products();
    assert.deepEqual(rows.map(p => p.sortOrder), [0, 1, 2, 3, 4]);
    assert.deepEqual(rows.filter(p => p.isActive).map(p => p.productId), [rows[4].productId]);
    const feed = await (await require("@/app/api/live/now/route").GET()).json();
    assert.equal(feed.lives.find(l => l.code === shareCode).productCount, 5);
    const productIds = rows.map(p => p.productId);
    const initialProducts = rows.map(p => ({ id: p.productId, visible: p.isVisible, active: p.isActive, price: Number(p.livePrice) || null }));
    const draft = { productIds, initialProducts };
    const save = patch => act("update_products", id, { ...draft, ...patch });
    assert.equal((await save({ livePrices: { [first]: 7100 }, visible: { [first]: false } })).status, 200);
    assert.equal((await save({ productIds: [...productIds].reverse() })).status, 409);
    assert.equal((await save({ livePrices: { [normal]: 8000 } })).status, 409);
    const updated = (await products())[0];
    assert.equal(updated.isVisible, false);
    assert.equal(Number(updated.livePrice), 7100);
    assert.equal((await info()).live.products.length, 4);
    console.log("통과 · 동시 등록, 재시도, 소개 1개, 5개 집계, 순서·가격·노출 충돌 차단");

    await db.chatBotConfig.create({ data: {
      sellerId: tag, activeLiveId: id, enabled: true, productInfoEnabled: true,
      greetingEnabled: false, lastProcessedAt: new Date(Date.now() - 15000),
    } });
    await db.liveChatMessage.create({ data: { liveStreamId: id, nickname: "점검", message: "2번 가격 얼마예요?" } });
    const answer = await call(require("@/app/api/live/chatbot/route"), { liveId: id });
    assert(answer.data.messages.some(m => m.includes(tag + "정상가") && m.includes("12,000")));
    assert.equal((await act("toggle_visible", id, { productId: first, visible: true })).status, 200);
    const site = require("@/app/api/seller/live-site-settings/route");
    assert.equal((await call(site, { themeColor: "잘못된색" })).status, 400);
    assert.equal((await call(site, { themeColor: "#123456", siteTitle: tag + "제목" })).status, 200);
    assert.equal((await info()).live.siteTitle, tag + "제목");
    await db.product.update({ where: { id: normal }, data: { isActive: false } });
    const catalog = await (await require("@/app/api/live/products/route").GET(new Request(url))).json();
    assert(!catalog.products.some(p => p.id === normal));
    await db.product.update({ where: { id: normal }, data: { isActive: true } });
    console.log("통과 · 숨긴 번호 다음 상품과 가격, 테마 검증, 제목 저장, 판매중지 제외");

    session = buyers[0];
    for (const [productId, price] of [[first, 7100], [normal, 12000]]) {
      const el = await checkout({ searchParams: { productId, sellerId: tag, live: id, quantity: "1" } });
      const item = el.props.item ?? el.props.items[0];
      assert.equal(item.price, price);
      assert.equal(item.liveStreamId, id);
    }
    const invalid = await checkout({ searchParams: { productId: normal, sellerId: tag, live: next } });
    assert.equal(invalid.props.role, "alert");
    const basket = { productId: normal, sellerId: tag, quantity: 1, liveStreamId: id };
    const itemId = (await call(cart, basket)).data.item.id;
    assert.equal((await call(cart, { ...basket, quantity: 2 })).status, 409);
    assert.equal((await call(cart, { ...basket, quantity: 4, liveStreamId: null })).status, 409);
    assert.equal((await call(cart, { itemId, quantity: 3 }, "PATCH")).status, 409);
    assert.equal((await call(cart, { itemId, quantity: 2 }, "PATCH")).status, 200);
    const variant = await db.productVariant.create({ data: { productId: productIds[2], price: 12000, stock: 1, name: "한정" } });
    const sku = { ...basket, productId: variant.productId, variantId: variant.id };
    const attempts = await Promise.all([call(cart, sku), call(cart, sku)]);
    assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
    const tooMany = await checkout({ searchParams: { cart: Array(51).fill(itemId).join(",") } });
    assert.equal(tooMany.props.role, "alert");
    assert.equal((await checkout({ searchParams: { cart: itemId + "," + itemId } })).props.role, "alert");
    const orders = require("@/app/api/orders/route");
    const order = async item => { const b = { sellerId: tag, shippingName: "검사용", shippingPhone: "01000000000", shippingAddress: "검사용", items: [{ itemType: "PRODUCT", quantity: 1, liveStreamId: id, ...item }] }; await db.order.updateMany({ where: { sellerId: tag, status: "PENDING" }, data: { status: "PAID", paymentStatus: "COMPLETED" } }); const q = await call(orders, { ...b, quoteOnly: true }); return call(orders, { ...b, expectedQuote: q.data.quote, attempt: crypto.randomUUID() }); };
    const order0 = item => call(orders, {
      sellerId: tag, shippingName: "검사용", shippingPhone: "01000000000", shippingAddress: "검사용",
      items: [{ itemType: "PRODUCT", quantity: 1, liveStreamId: id, ...item }],
    });
    assert.equal((await order({ productId: first, livePrice: 9000 })).data.code, "LIVE_PRICE_CHANGED");
    assert.equal((await order({ productId: normal, quantity: 3 })).status, 400);
    for (const [productId, price] of [[first, 7100], [normal, 12000]]) {
      const created = await order({ productId, livePrice: productId === first ? price : null });
      assert.equal(created.status, 201, created.data.error);
      assert.equal(created.data.order.items[0].price, price);
      const persisted = await db.order.findUniqueOrThrow({ where: { id: created.data.order.id } });
      assert.equal(persisted.liveStreamId, id);
    }
    console.log("통과 · 정상가·특가 주문 출처, 가격 변경·수량 초과, 누적·동시 옵션 재고, 51줄·중복 차단");

    session = owner;
    await db.liveStream.update({ where: { id: next }, data: { platform: "IVS" } });
    assert([402, 409].includes((await act("start", next, { replaceLiveId: id })).status));
    assert.equal((await db.liveStream.findUnique({ where: { id } })).status, "LIVE");
    await db.liveStream.update({ where: { id: next }, data: { platform: null } });
    assert.equal((await act("start", next, { replaceLiveId: "다른방송" })).status, 409);
    assert.equal((await act("start", next, { replaceLiveId: id })).status, 200);
    assert.equal((await act("toggle_visible", id, { productId: first, visible: false })).status, 409);
    assert.equal((await register("종료", target)).status, 409);
    assert.equal((await act("end", id)).status, 409);
    assert.equal((await act("end", next)).status, 200);
    assert.equal((await (await sendHeart()).json()).skipped, "not_live");
    assert.equal(await require("@/lib/cartLive").cartLineLivePrice({ liveStreamId: id, productId: first, sellerId: tag, unitPrice: 12000 }), 7100);
    await db.liveStream.update({ where: { id }, data: {
      platform: "IVS", streamKey: "test-only", vodUrl: "https://example.invalid/test-only",
      ivsRecordPrefix: "test-only", rtmpUrl: "test-only", ytNextPageToken: "test-only",
    } });
    session = null;
    const list = await get("mode=search&q=" + tag);
    assert(list.lives.some(l => l.id === id));
    const detail = (await info()).live;
    for (const row of [...list.lives, detail]) {
      for (const field of ["streamKey", "rtmpUrl", "vodUrl", "ivsRecordPrefix", "ytNextPageToken"]) assert(!(field in row));
    }
    assert.equal(detail.playbackUrl, null);
    session = owner;
    assert.equal((await info()).live.playbackUrl, "https://example.invalid/test-only");
    console.log("통과 · 교체 실패 시 기존 방송 유지, 정상 교체, 종료 후 특가 유예, 공개 응답과 소유자 분리");
  } finally {
    await db.livePriceOrder.deleteMany({ where: { sellerId: tag } });
    await db.order.deleteMany({ where: { sellerId: tag, userId: { in: userIds } } });
    await db.cartItem.deleteMany({ where: { userId: { in: userIds } } });
    await db.liveNoticeTarget.deleteMany({ where: { liveStream: { sellerId: tag } } });
    await db.alimtalkLog.deleteMany({ where: { account: { sellerId: tag } } });
    await db.alimtalkAccount.deleteMany({ where: { sellerId: tag } });
    await db.liveStream.deleteMany({ where: { sellerId: tag } });
    await db.product.deleteMany({ where: { sellerId: tag } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    assert.equal(await db.user.count({ where: { id: { in: userIds } } }), 0);
    await db.$disconnect();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
