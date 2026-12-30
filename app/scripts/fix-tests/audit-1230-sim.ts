// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-30 전체 점검 수정분: 방송 판매 기간이 아닌 상품의 평소 가격 구매, 결제창만 연 주문 취소·만료,
// 결제 확인이 필요한 주문의 본사 처리, 주문서의 배송지별 배송비를 실제 Next 서버(HTTP)와 로컬 DB로 확인한다. 실행(app 폴더):
//   ARON_SECRET_KEY 를 서버와 같은 시험 값으로 두고
//   node --env-file=.env --require=./scripts/mall-tests/react-cache-for-sim.cjs --import tsx scripts/fix-tests/audit-1230-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";
import { addressKey } from "@/lib/shippingBundle";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "a30" + randomUUID().slice(0, 8);
const H = 3600_000;
let pass = 0, fail = 0;
const eq = (actual: unknown, expected: unknown, label: string) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, "나온 값", JSON.stringify(actual)?.slice(0, 300), "기대", JSON.stringify(expected)); }
};

async function makeUser(role: string, key: string) {
  const user = await db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true, phone: "010" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0") } });
  if (role === "BUYER") await db.buyerProfile.create({ data: { userId: user.id } });
  const token = await encode({
    token: { sub: user.id, role, name: user.name, email: user.email, mfaVerified: true, sellerSlug: role === "SELLER" ? TAG : null },
    secret: process.env.AUTH_SECRET || "", salt: "klivebox.session",
  });
  return { id: user.id, cookie: `klivebox.session=${token}` };
}
async function call(who, method: string, path: string, body?: unknown, headers = {}) {
  const r = await fetch(BASE + path, {
    method, redirect: "manual",
    headers: { ...(who ? { cookie: who.cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text: text.replace(/<script[\s\S]*?<\/script>/g, "") };
}

async function main() {
  const sellerUser = await makeUser("SELLER", "seller"), admin = await makeUser("SUPER_ADMIN", "admin");
  // 본사 주문 관리를 열면 미결제 주문 정리가 함께 돈다.
  const cleanup = () => call(admin, "GET", "/admin/orders");
  const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
  const [a, b, c, d, e, f, g, h, i, j, k, l] = await Promise.all(names.map((n) => makeUser("BUYER", n)));
  const seller = await db.sellerProfile.create({ data: { userId: sellerUser.id, shopName: TAG, slug: TAG, isApproved: true, productInputMode: "QUICK", freeShippingThreshold: 50000 } });
  const product = (name: string, extra = {}) => db.product.create({
    data: { name: `${TAG} ${name}`, slug: `${TAG}-${name}`, basePrice: 20000, isActive: true, isApproved: true, totalStock: 50, shippingFee: 3000, sellerId: seller.id, ...extra },
  });
  const normal = await product("일반"), only = await product("전용", { isLiveOnly: true }), hidden = await product("숨김");
  for (const p of [normal, only, hidden]) await db.sellerShopProduct.create({ data: { sellerId: seller.id, productId: p.id, isApproved: true, isActive: true } });
  const now = Date.now();
  const live = (key: string, data) => db.liveStream.create({
    data: { sellerId: seller.id, title: `${TAG} ${key}`, shareCode: `${TAG}${key}`, platform: "YOUTUBE", externalUrl: "https://www.youtube.com/watch?v=jfKfPfyJRdk", ...data,
      products: { create: [normal, only, hidden].map((p, n) => ({ productId: p.id, sortOrder: n, isActive: n === 0, isVisible: p !== hidden, livePrice: 15000 })) } },
  });
  const recent = await live("r", { status: "ENDED", startedAt: new Date(now - 5 * H), endedAt: new Date(now - 3 * H) });
  const old = await live("o", { status: "ENDED", startedAt: new Date(now - 74 * H), endedAt: new Date(now - 72 * H) });
  const soon = await live("s", { status: "SCHEDULED", scheduledAt: new Date(now + 24 * H) });
  const ship = { shippingName: "홍길동", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1" };
  const order = async (who, p, liveStreamId?: string, extra = {}) => {
    const body = { sellerId: seller.id, items: [{ productId: p.id, quantity: 1, ...(liveStreamId ? { liveStreamId } : {}) }], ...ship, ...extra };
    const q = await call(who, "POST", "/api/orders", { ...body, quoteOnly: true });
    return q.json?.quote ? call(who, "POST", "/api/orders", { ...body, expectedQuote: q.json.quote, attempt: randomUUID() }) : q;
  };
  const stock = async (p = normal) => (await db.product.findUnique({ where: { id: p.id } })).totalStock;
  const row = (id: string) => db.order.findUnique({ where: { id } });
  const page = (p, id) => call(a, "GET", `/products/${p.id}?${new URLSearchParams({ sellerId: seller.id, ref: TAG, live: id, from: "live" })}`);

  console.log("\n── 방송 판매 기간이 아닌 상품 ──");
  for (const [name, stream] of [["예정 방송", soon], ["사흘 전 방송", old]]) {
    const shown = await page(normal, stream.id);
    eq([shown.status, shown.text.includes("20,000"), shown.text.includes("15,000"), shown.text.includes("live-price-ended")], [200, true, false, stream === old], `${name}: 상품 화면이 평소 가격이고 특가 종료 안내는 지난 방송에만 보인다`);
    const buyer = stream === soon ? a : b;
    const cart = await call(buyer, "POST", "/api/cart", { productId: normal.id, sellerId: seller.id, quantity: 1, liveStreamId: stream.id });
    const line = await db.cartItem.findFirst({ where: { userId: buyer.id } });
    eq([cart.status < 300, line?.liveStreamId ?? null], [true, null], `${name}: 평소 상품으로 장바구니에 담긴다`);
    const done = await order(buyer, normal, stream.id);
    const saved = done.json?.order && await row(done.json.order.id);
    eq([done.status, Number(saved?.finalAmount), saved?.liveStreamId], [201, 23000, null], `${name}: 평소 가격으로 주문된다`);
    const checkout = await call(buyer, "GET", `/checkout?${new URLSearchParams({ sellerId: seller.id, productId: normal.id, quantity: "1", live: stream.id })}`);
    eq([checkout.status, checkout.text.includes("상품을 확인할 수")], [200, false], `${name}: 결제 화면이 열린다`);
    for (const p of [only, hidden]) {
      eq((await call(buyer, "POST", "/api/cart", { productId: p.id, sellerId: seller.id, quantity: 1, liveStreamId: stream.id })).status, 409, `${name}: ${p === only ? "방송 전용" : "셀러가 숨긴"} 상품은 담을 수 없다`);
      eq((await order(buyer, p, stream.id)).status >= 400, true, `${name}: ${p === only ? "방송 전용" : "셀러가 숨긴"} 상품은 주문할 수 없다`);
    }
  }
  const special = await order(c, normal, recent.id);
  eq([special.status, Number((await row(special.json?.order?.id))?.finalAmount), special.json?.order?.liveStreamId ?? (await row(special.json?.order?.id))?.liveStreamId], [201, 18000, recent.id], "3시간 전 끝난 방송은 방송 특가 그대로 주문된다");
  eq((await order(d, normal, old.id, { items: [{ productId: normal.id, quantity: 1, liveStreamId: old.id, livePrice: 15000 }] })).status, 409, "특가를 보던 화면이 만료되면 조용히 비싸게 받지 않고 다시 확인하게 한다");

  console.log("\n── 결제창만 열고 그만둔 주문 ──");
  const opened = async (who, provider: string, extra = {}) => {
    const r = await order(who, normal, recent.id);
    await db.order.update({ where: { id: r.json.order.id }, data: { pgProvider: provider, ...extra } });
    return r.json.order;
  };
  for (const [who, provider, label] of [[e, "ongi", "간편계좌"], [f, "aron", "해외결제"]]) {
    const before = await stock(), o = await opened(who, provider);
    eq((await order(who, normal, recent.id)).json?.code, "PENDING", `${label}: 진행 중인 결제가 있으면 겹쳐 주문되지 않는다`);
    eq((await call(a, "POST", `/api/orders/${o.id}/abort`)).status, 403, `${label}: 다른 구매자는 취소할 수 없다`);
    const twice = await Promise.all([1, 2, 3].map(() => call(who, "POST", `/api/orders/${o.id}/abort`)));
    eq([twice.map((r) => r.status), (await row(o.id)).status, await stock()], [[200, 200, 200], "CANCELLED", before], `${label}: 동시에 세 번 눌러도 한 번만 취소되고 재고가 정확히 돌아온다`);
    const again = await order(who, normal, recent.id);
    eq(again.status, 201, `${label}: 취소 뒤 같은 방송·배송지로 바로 다시 살 수 있다`);
    await call(who, "POST", `/api/orders/${again.json.order.id}/abort`);
  }
  const held = await opened(g, "ongi", { pgTid: `${TAG}-T0` });
  eq([(await call(g, "POST", `/api/orders/${held.id}/abort`)).status, (await row(held.id)).status], [409, "PENDING"], "결제사 거래번호가 있는 주문은 구매자가 취소할 수 없다");
  const age = (id: string, hours: number) => db.$executeRaw`UPDATE orders SET createdAt = DATE_SUB(createdAt, INTERVAL ${hours} HOUR) WHERE id = ${id}`;
  const o1 = await opened(h, "aron"), o2 = await opened(i, "ongi");
  await cleanup();
  eq([(await row(o1.id)).status, (await row(o2.id)).status], ["PENDING", "PENDING"], "방금 연 결제창은 자동으로 닫지 않는다");
  await age(o1.id, 2); await age(o2.id, 2);
  const beforeExpire = await stock();
  await cleanup();
  eq([(await row(o1.id)).status, (await row(o2.id)).status, await stock()], ["CANCELLED", "PENDING", beforeExpire + 1], "해외결제는 1시간 뒤 자동 취소, 간편계좌는 유지");
  await age(o2.id, 23); await cleanup();
  eq([(await row(o2.id)).status, await stock()], ["CANCELLED", beforeExpire + 2], "간편계좌는 24시간 뒤 자동 취소");

  console.log("\n── 늦은 결제 통지 ──");
  const aron = (orderNumber: string, orderAmount: string, transID: string) => {
    const raw = JSON.stringify({ respCode: "00", respMsg: "ok", sId: "S", orderNum: orderNumber, orderAmount, orderCurrency: "USD", transID, transTime: "1", paymentBrand: "ALIPAY" });
    const nonce = randomUUID();
    return call(null, "POST", "/api/payments/aron/callback", raw, { "x-nonce": nonce, "x-signature": createHash("sha256").update(raw + nonce + process.env.ARON_SECRET_KEY).digest("hex") });
  };
  const charge = JSON.stringify({ aron: { sid: "S", method: "ALIPAY", currency: "USD", amount: "13.00", krw: 18000 } });
  const alerts = (key: string) => db.notification.findMany({ where: { userId: admin.id, message: { contains: key } }, select: { title: true } });
  await db.order.update({ where: { id: o1.id }, data: { pgAuthData: charge } });
  const beforeLate = await stock();
  const late = [await aron(o1.orderNumber, "13.00", "L1"), await aron(o1.orderNumber, "13.00", "L1")];
  eq([late.map((r) => r.text), (await row(o1.id)).status, await stock(), (await alerts(o1.orderNumber)).map((x) => x.title)], [["OK", "OK"], "CANCELLED", beforeLate, ["취소된 주문 결제 환불 필요"]], "취소 뒤 온 결제는 주문을 되살리지 않고 본사에 환불 알림을 한 번 보낸다");
  const ok = await opened(j, "aron", { pgAuthData: charge });
  await aron(ok.orderNumber, "13.00", "K1");
  eq([(await row(ok.id)).status, (await row(ok.id)).paymentStatus], ["PAID", "COMPLETED"], "정상 해외결제는 그대로 완료된다");
  const wrong = await opened(k, "aron", { pgAuthData: charge });
  await aron(wrong.orderNumber, "1.00", "W1");
  eq([(await row(wrong.id)).status, (await row(wrong.id)).pgTid, (await alerts(wrong.orderNumber)).map((x) => x.title)], ["PENDING", "W1", ["결제 확인이 필요한 주문"]], "금액이 다르면 재고를 잡아 둔 채 본사에 알린다");

  console.log("\n── 본사의 결제 확인 ──");
  const settle = (who, id: string, action: string) => call(who, "POST", `/api/admin/payment-review/${id}`, { action });
  eq((await settle(admin, wrong.id, "cancel")).status, 409, "3분이 지나지 않은 결제는 처리 중으로 보고 막는다");
  for (const id of [wrong.id, held.id]) await db.$executeRaw`UPDATE orders SET updatedAt = DATE_SUB(NOW(3), INTERVAL 1 DAY), createdAt = DATE_SUB(createdAt, INTERVAL 3 DAY) WHERE id = ${id}`;
  await cleanup();
  eq([(await row(wrong.id)).status, (await row(held.id)).status], ["PENDING", "PENDING"], "결제가 불확실한 주문은 며칠이 지나도 자동으로 풀지 않는다");
  await cleanup();
  eq((await alerts(held.orderNumber)).length, 1, "정리가 여러 번 돌아도 본사 알림은 한 번");
  eq([(await settle(a, wrong.id, "paid")).status, (await settle(sellerUser, wrong.id, "paid")).status, (await settle(null, wrong.id, "paid")).status].every((s) => s === 403 || s === 401 || s === 307), true, "구매자·셀러·비로그인은 처리할 수 없다");
  eq((await settle(admin, wrong.id, "x")).status, 400, "처리 방법이 없으면 막는다");
  const list = await call(admin, "GET", "/admin/orders");
  eq([list.text.includes("payment-review"), list.text.includes(wrong.orderNumber), list.text.includes(held.orderNumber)], [true, true, true], "본사 주문 관리 맨 위에 보인다");
  const beforeSettle = await stock();
  const both = await Promise.all([settle(admin, wrong.id, "cancel"), settle(admin, wrong.id, "cancel")]);
  eq([both.map((r) => r.status).sort(), (await row(wrong.id)).status, await stock()], [[200, 409], "CANCELLED", beforeSettle + 1], "취소를 겹쳐 눌러도 재고는 한 번만 돌아온다");
  eq([(await settle(admin, held.id, "paid")).status, (await row(held.id)).status, (await row(held.id)).paymentStatus, await stock()], [200, "PAID", "COMPLETED", beforeSettle + 1], "결제됨으로 정리하면 정상 주문이 된다");
  eq([(await settle(admin, held.id, "cancel")).status, (await settle(admin, "none", "paid")).status], [409, 404], "이미 정리한 주문과 없는 주문은 바뀌지 않는다");

  console.log("\n── 주문서 배송비 ──");
  const quick = await db.sellerQuickProduct.create({ data: { sellerId: sellerUser.id, name: `${TAG} 간편`, price: 10000, stock: 100, useStock: true, isActive: true, isAllFans: true, orderType: "ALL", linkNo: 1, maxQty: 5, shippingFee: 3000 } });
  const form = async (who, address: string) => (await call(who, "POST", "/api/social-orders", { sellerId: seller.id, name: "홍길동", address, phone: "01000000000", orderType: "ACCOUNT", quickProductItems: [{ id: quick.id, name: quick.name, price: 10000, quantity: 1 }] })).json?.shippingFee;
  const seoul = "(06236) 서울 강남구 테헤란로 1 (101호)";
  eq([await form(l, seoul), await form(l, seoul), await form(l, "서울 강남구 테헤란로 1 101호")], [3000, 0, 0], "같은 배송지는 우편번호 표기가 달라도 한 번만 받는다");
  eq([await form(l, "부산 해운대구 우동 1 101호"), await form(l, "부산 해운대구 우동 1 101호")], [3000, 0], "배송지가 다르면 따로 받고 그 배송지에서도 한 번만 받는다");
  eq(addressKey("서울 테헤란로 1 101호") === addressKey("서울 테헤란로 1 102호"), false, "동·호수가 다르면 다른 배송지다");
  const info = async (address: string) => (await call(l, "POST", "/api/buyer/discount-info", { sellerId: seller.id, account: true, address })).json?.shippingBundle?.length;
  eq([await info(seoul), await info("대전 중구 1"), await info("")], [3, 0, 0], "주문서 화면이 배송지에 맞는 앞 주문만 불러온다");
}

main().catch((error) => { fail++; console.error(error); }).finally(async () => {
  const users = await db.user.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
  await db.user.updateMany({ where: { id: { in: users.map((u) => u.id) } }, data: { isActive: false } });
  console.log(`\n결과: 통과 ${pass}, 실패 ${fail}`);
  await db.$disconnect(); process.exit(fail ? 1 : 0);
});
