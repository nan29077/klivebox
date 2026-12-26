require("../klivebox-sim-guard.cjs");
// klivebox_sim 전용. 앱의 인증 세션·PG 통신·외부 알림만 대체한다.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
if (new URL(process.env.KLIVEBOX_DATABASE_URL).pathname !== "/klivebox_sim") throw Error("격리 DB 전용");
let userId, approvals = 0, mode = "ok", notices = 0;
const load = Module._load;
Module._load = function(name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/auth") return { auth: async () => ({ user: { id: userId, role: "BUYER" } }) };
  if (name === "@/lib/notifications") return { notifyOrderPaid: async () => { notices++; } };
  if (name === "@/lib/alimtalkTriggers") return { notifyOrderPlacedToSeller: async () => {} };
  if (name === "@/lib/seedpay") return {
    verifiedSeedpayResult: () => true, buildPayRequestHash: () => "", resolvePaymentMethod: () => "CARD",
    requestNetCancel: async () => ({ ok: false }),
    requestApproval: async (_, { tid }) => {
      approvals++;
      if (mode === "unknown") throw Error("통신 단절");
      return { tid, resultCd: mode === "ok" ? "0000" : "1234" };
    },
  };
  return load.call(this, name, ...args);
};
require("../mall-tests/react-cache-for-sim.cjs");
const { prisma: db } = require("@/lib/prisma");
const { inLiveWindow, orderShippingNotice } = require("@/lib/shippingBundle");
const { planBundleShipping, MIN_PAYABLE } = require("@/lib/quickProductShipping");
const orders = require("@/app/api/orders/route");
const abort = require("@/app/api/orders/[id]/abort/route");
const card = require("@/app/api/payments/seedpay/result/route");
const { expireUnstartedLiveOrder } = require("@/lib/orderCleanup");
const { keepRatio } = require("@/lib/partnerSplit");
const { mainOrderAgencyBase } = require("@/lib/partnerAgency");
const { voidPendingOrder } = require("@/lib/orderStock");
const tag = "lcb" + randomUUID().slice(0, 8);
const home = "서울 시험로 1 101동 101호", office = "서울 시험로 1 101동 102호";
const endpoint = "http://127.0.0.1:3099/api/orders";
const submit = async body => {
  const response = await orders.POST(new Request(endpoint, { method: "POST", body: JSON.stringify(body) }));
  return { status: response.status, ...await response.json() };
};
const quote = async body => {
  const data = await submit({ ...body, quoteOnly: true });
  assert.equal(data.status, 200, JSON.stringify(data));
  return data.quote;
};
const intent = async body => {
  const expectedQuote = await quote(body);
  return { ...body, expectedQuote, expectedTotal: expectedQuote.total, attempt: randomUUID() };
};
const create = async (body, total) => {
  const input = await intent(body);
  const response = await submit(input);
  assert.equal(response.status, 201, JSON.stringify(response));
  assert.equal(response.order.finalAmount, total);
  return { ...response.order, input };
};
const pay = order => card.POST(new Request(endpoint, { method: "POST", body: new URLSearchParams({
  mbsReserved: order.id, orderId: order.orderNumber, amount: String(order.finalAmount),
  resultCd: "0000", tid: "test-" + order.id, netCancelUrl: "local",
}) }));
const cancel = id => abort.POST(new Request(endpoint), { params: { id } });
const makeUser = async (role, key) => {
  const u = await db.user.create({data: { role, name: tag, email: tag + key + "@sim.test", isActive: true }});
  if (role === "BUYER") await db.buyerProfile.create({ data: { userId: u.id } });
  return u.id;
};
async function main() {
  const buyer = userId = await makeUser("BUYER", "a");
  const second = await makeUser("BUYER", "b");
  const catalog = async key => {
    const seller = await db.sellerProfile.create({ data: { userId: await makeUser("SELLER", key), slug: tag + key, shopName: tag, isApproved: true } });
    const sellerId = seller.id;
    const product = await db.product.create({ data: { sellerId, name: tag, slug: tag + key, basePrice: 10000, shippingFee: 3000,
      totalStock: 200, freeShipping: false, freeShippingThreshold: 50000, isActive: true, isApproved: true } });
    const stream = suffix => db.liveStream.create({ data: { sellerId, title: tag, status: "LIVE", startedAt: new Date(Date.now() - 36*3600000),
      shareCode: tag + key + suffix, products: { create: { productId: product.id } } } });
    const live = await stream("one");
    const body = (shippingAddress, quantity, liveStreamId = live.id) => ({
      sellerId, shippingAddress, shippingName: "시험", shippingPhone: "01000000000",
      items: [{ quantity, productId: product.id, liveStreamId }],
    });
    return { body, stream, live, product, sellerId };
  };
  const { body, stream, live, product, sellerId } = await catalog("s");
  const stock = async () => (await db.product.findUnique({where:{ id:product.id }})).totalStock;
  assert.equal((await submit({ ...body("", 1), quoteOnly: true })).status, 400);
  const a = await create(body(home, 3), 33000);
  await pay(a);
  assert.equal((await submit(a.input)).code, "REPLAY");
  const b = await create(body(office, 2), 23000);
  assert.equal(b.input.expectedQuote.otherAddress, true);
  await pay(b);
  const c = await create(body(" 서울  시험로1  101동101호 ", 1), 10000);
  assert.equal(c.input.expectedQuote.alreadyPaid, 3000);
  await pay(c);
  assert.match(await orderShippingNotice(c.id), /함께 발송/);
  const d = await create(body(home, 1), 7000);
  assert.equal(d.input.expectedQuote.previousAmount, 40000);
  await pay(d);
  const e = await create(body(office, 3), 27000);
  assert.equal((await quote(body(home, 1))).total, 10000);
  assert.equal((await submit({ ...body(office, 1), quoteOnly:true })).pending.id, e.id);
  await pay(e);
  assert.equal((await quote(body(office, 1))).shippingAdjust, 0);
  console.log("①~⑥ 33000 23000 10000 7000 27000 / 배송지별 차감·대기·공백·응답 유실 통과");

  const same = await intent(body("한곳", 1));
  const start = await stock();
  const race = await Promise.all([same, {...same,attempt:randomUUID()}, same].map(submit));
  assert.equal(race.filter(r=>r.status === 201).length, 1);
  assert.equal(await stock(), start - 1);
  const one = race.find(r=>r.order).order;
  userId = second;
  assert.equal((await cancel(one.id)).status, 403);
  await create(body("한곳", 1), 13000);
  userId = buyer;
  const other = await catalog("t");
  await create(other.body("한곳", 1), 13000);
  await Promise.all([cancel(one.id),cancel(one.id)]);
  await pay(one);
  assert.equal(await stock(), start - 1);
  const different = await Promise.all(["주소1","주소2"].map(addr=>create(body(addr,1),13000)));
  assert.notEqual(different[0].id, different[1].id);
  const before = [approvals, notices];
  await Promise.all([pay(different[0]), pay(different[0])]);
  assert.deepEqual([approvals, notices], before.map(n=>n+1));
  mode = "failed";
  await pay(different[1]);
  assert.equal((await quote(body("주소2", 1))).total,13000);
  mode = "unknown";
  const delayed = await create(body("주소2",1),13000);
  await pay(delayed);
  assert.equal((await cancel(delayed.id)).status,409);
  assert.equal((await submit({...body("주소2",1), quoteOnly:true})).pending.canAbort,false);
  await pay(delayed);
  assert.equal(approvals,before[0]+3);
  mode = "ok";
  console.log("⑦ 동일·다른 배송지 경합, 회원·셀러 분리, 소유권, 중복 통지, 실패·승인 미확정 통과");

  const expiredAt = new Date(Date.now()-31*60000);
  async function expire(id) {
    const pending = await db.order.update({where:{id},data:{createdAt:expiredAt}});
    return expireUnstartedLiveOrder(pending);
  }
  assert.equal(await expire(delayed.id),false);
  const staleOrder = await create(body("만료",1),13000);
  assert.equal(await expire(staleOrder.id),true);
  assert.equal((await submit(staleOrder.input)).code,"REPLAY");
  assert.equal((await quote(body("만료",1))).total,13000);
  const earlier = await create(body("차감",4),43000);
  await pay(earlier);
  const deduction = await intent(body("차감",1));
  const charges = await Promise.all([submit(deduction), submit({...deduction,attempt:randomUUID()})]);
  const charged = charges.filter(r=>r.order).map(r=>r.order);
  assert.deepEqual(charged.map(r=>r.finalAmount),[7000]);
  assert.equal(keepRatio({finalAmount:27000,shippingFee:-3000,partialCancelAmount:15000}),0.5);
  assert.equal(mainOrderAgencyBase({finalAmount:27000,shippingFee:-3000}),30000);
  await cancel(charged[0].id);
  assert.equal((await quote(body("차감",1))).total,7000);
  await db.order.update({where:{id:earlier.id},data:{paymentStatus:"REFUNDED",refundedAt:new Date()}});
  assert.equal((await quote(body("차감",1))).total,13000);
  console.log("승인 미확정 만료 차단, 미승인 만료·재시도, 동시 차감, 취소·전액환불, 정산 기준 통과");

  const next = await stream("next");
  assert.equal((await quote(body(home,1,next.id))).total,13000);
  const cart = await db.cartItem.create({ data: { userId, sellerId, productId:product.id, quantity:3, liveStreamId: next.id } });
  const basket = body(home,3);
  basket.items[0].cartItemId = cart.id;
  const mixed = { ...basket, items: [...basket.items, ...body(home,1).items] };
  assert.equal((await submit({...mixed, quoteOnly:true})).status,400);
  const cartOrder = await create(basket,33000);
  await pay(cartOrder);
  assert.equal(await db.cartItem.count({ where:{id:cart.id} }),0);
  const add = body(home,2,next.id);
  const stale = await intent(add);
  assert.equal(stale.expectedTotal,17000);
  await db.order.update({where:{id:cartOrder.id},data:{partialCancelAmount:1000}});
  assert.equal((await submit(stale)).code,"TOTAL_CHANGED");
  assert.equal((await quote(add)).total,20000);
  await db.order.update({where:{id:cartOrder.id},data:{shippedAt:new Date()}});
  assert.equal((await quote(add)).total,23000);
  const end = new Date(Date.now()-86400000);
  const ended = {status:"ENDED",endedAt:end,startedAt:live.startedAt};
  assert.equal(inLiveWindow(ended,new Date(+end+86399999)),true);
  assert.equal(inLiveWindow(ended,new Date(+end+86400000)),false);
  assert.equal(inLiveWindow(ended,new Date(+live.startedAt-1)),false);
  await db.liveStream.update({where:{id:live.id},data:ended});
  assert.equal((await quote(body(home,1))).total,13000);
  const item = {price:10000, quantity:1, shippingFee:3000,freeShippingThreshold:50000};
  const limited = planBundleShipping([item],[{items:[{...item,quantity:4}],shippingFee:3000}],{discount:9500});
  assert.equal(limited.total,MIN_PAYABLE);
  assert.equal(limited.leftover,2600);
  const coupon = await db.liveCoupon.create({data:{liveStreamId:next.id,code:tag.toUpperCase(),discountType:"AMOUNT",discountValue:500}});
  const withCoupon = {...body("쿠폰",1,next.id),couponCode:coupon.code};
  const reserved = await create(withCoupon,12500);
  await Promise.all([voidPendingOrder(reserved.id), voidPendingOrder(reserved.id)]);
  assert.equal((await quote(withCoupon)).total,12500);
  assert.equal(await db.userCoupon.count({where:{liveCouponId:coupon.id,usedAt:null}}),1);
  console.log("⑧ 장바구니, 방송 변경, 부분 환불, 금액 재확인, 발송, 24시간 경계, 최저 결제액, 쿠폰 복원 통과");
}
main().catch(e => { console.error(e); process.exitCode=1; }).finally(()=>db.$disconnect());
