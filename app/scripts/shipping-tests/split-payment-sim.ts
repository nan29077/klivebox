// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 같은 셀러에게 나눠 결제해도 배송비는 처음 한 번만 받는지, 합쳐서 무료배송 기준을 넘으면 앞서 낸 배송비를 빼는지,
// 좋아요가 계정당 한 번인지, 방송 시작 알림톡 대상이 빠짐없는지 실제 Next 서버(HTTP)와 로컬 DB로 확인한다. 실행(app 폴더):
//   node --env-file=.env --require=./scripts/mall-tests/react-cache-for-sim.cjs --import tsx scripts/shipping-tests/split-payment-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";
import { planBundleShipping, BUNDLED_NOTICE } from "@/lib/quickProductShipping";
import { formShippingNotice, loadShippingBundle, orderShippingNotice, refreshFormShipping } from "@/lib/shippingBundle";
import { buildNoticeAudience } from "@/lib/live/noticeQueue";
import { keepRatio } from "@/lib/partnerSplit";
import { mainOrderAgencyBase } from "@/lib/partnerAgency";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "spl" + randomUUID().slice(0, 8);
let pass = 0, fail = 0;
const eq = (actual: unknown, expected: unknown, label: string) => {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (same) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, "나온 값", JSON.stringify(actual)?.slice(0, 300), "기대", JSON.stringify(expected)); }
};

async function makeUser(role: string, key: string) {
  const user = await db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true, phone: "010" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0") } });
  if (role === "BUYER") await db.buyerProfile.create({ data: { userId: user.id, liveAlimtalkOptIn: true } });
  const token = await encode({
    token: { sub: user.id, role, name: user.name, email: user.email, mfaVerified: true, sellerSlug: role === "SELLER" ? TAG : null },
    secret: process.env.AUTH_SECRET || "", salt: "klivebox.session",
  });
  return { id: user.id, cookie: `klivebox.session=${token}` };
}
async function call(who: { cookie: string } | null, method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, {
    method, redirect: "manual",
    headers: { ...(who ? { cookie: who.cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

function planChecks() {
  console.log("\n── 계산 ──");
  const it = (price: number, shippingFee: number, extra = {}) => ({ price, quantity: 1, shippingFee, freeShippingThreshold: 50000, ...extra });
  const brief = (p) => [p.shippingFee, p.shippingAdjust, p.total];
  const first = { items: [it(20000, 3000)], shippingFee: 3000 };
  eq(brief(planBundleShipping([it(20000, 3000)], [])), [3000, 0, 23000], "첫 결제는 배송비 3,000원");
  eq(brief(planBundleShipping([it(10000, 4000)], [first])), [0, 0, 10000], "3,000원을 낸 뒤 4,000원짜리 상품을 사도 배송비 0원");
  eq(brief(planBundleShipping([it(10000, 3000)], [{ items: [it(20000, 4000)], shippingFee: 4000 }])), [0, 0, 10000], "4,000원을 낸 뒤 3,000원짜리 상품도 0원");
  eq(brief(planBundleShipping([it(30000, 3000)], [first])), [0, 3000, 27000], "합계가 기준과 같으면 앞 배송비 3,000원을 뺀다");
  eq(brief(planBundleShipping([it(29999, 3000)], [first])), [0, 0, 29999], "1원 모자라면 빼지 않는다");
  const refunded = { items: [it(30000, 3000)], shippingFee: 0, shippingAdjust: 3000 };
  eq(brief(planBundleShipping([it(10000, 3000)], [first, refunded])), [0, 0, 10000], "세 번째 결제에서 또 빼지 않는다");
  eq(brief(planBundleShipping([it(10000, 2500, { shipSeparately: true })], [first])), [2500, 0, 12500], "따로 보내는 상품은 배송비를 따로 받는다");
  eq(brief(planBundleShipping([it(20000, 3000)], [{ items: [it(20000, 2500, { shipSeparately: true })], shippingFee: 2500 }])), [3000, 0, 23000], "앞에서 낸 게 '따로 보냄' 배송비뿐이면 이번 배송비를 받는다");
  eq(brief(planBundleShipping([it(1000, 0)], [{ items: [it(49000, 3000)], shippingFee: 3000 }])), [0, 900, 100], "뺄 금액이 결제액보다 크면 100원은 남긴다");
  eq(planBundleShipping([it(5000, 0)], [{ items: [it(49000, 3000)], shippingFee: 3000 }, { items: [it(1000, 0)], shippingFee: 0, shippingAdjust: 900 }]).shippingAdjust, 2100, "남은 2,100원은 다음 결제에서 뺀다");
  eq(brief(planBundleShipping([it(30000, 3000)], [{ ...first, cancelledAmount: 20000 }])), [0, 0, 30000], "앞 주문을 부분취소했으면 그만큼 빼고 기준을 센다");
  eq(brief(planBundleShipping([it(30000, 3000)], [first], { discount: 5000 })), [0, 3000, 22000], "할인과 함께 적용해도 금액이 맞다");
  eq(keepRatio({ finalAmount: 27000, shippingFee: -3000, partialCancelAmount: 15000 }), 0.5, "앞 배송비를 뺀 주문도 부분취소 비율은 상품금액 기준");
  eq(keepRatio({ finalAmount: 27000, shippingFee: -3000, partialCancelAmount: 27000 }), 0, "전액 돌려주면 남은 몫 0");
  eq(mainOrderAgencyBase({ finalAmount: 27000, shippingFee: -3000 }), 30000, "에이전시 기준 금액은 상품 결제액 그대로");
}

async function main() {
  planChecks();
  const sellerUser = await makeUser("SELLER", "seller");
  const [a, b, c, d, e, f, g, h] = await Promise.all(["a", "b", "c", "d", "e", "f", "g", "h"].map((k) => makeUser("BUYER", k)));
  const seller = await db.sellerProfile.create({ data: { userId: sellerUser.id, shopName: TAG, slug: TAG, isApproved: true, productInputMode: "QUICK", freeShippingThreshold: 50000 } });
  const product = (name: string, price: number, fee: number) => db.product.create({
    data: { name: `${TAG} ${name}`, slug: `${TAG}-${name}`, basePrice: price, isActive: true, isApproved: true, totalStock: 100, shippingFee: fee, freeShipping: false, freeShippingThreshold: 50000, sellerId: seller.id },
  });
  const cheap = await product("양말", 20000, 3000), other = await product("모자", 10000, 4000), big = await product("외투", 40000, 3000);
  const quick = await db.sellerQuickProduct.create({
    data: { sellerId: sellerUser.id, name: `${TAG} 간편`, price: 20000, stock: 100, useStock: true, isActive: true, isAllFans: true, orderType: "ALL", linkNo: 1, maxQty: 5, shippingFee: 3000 },
  });
  const order = (who, p, extra = {}) => call(who, "POST", "/api/orders", {
    sellerId: seller.id, items: [{ productId: p.id, quantity: 1 }], shippingName: "홍길동", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1", ...extra,
  });
  const pay = (id: string) => db.order.update({ where: { id }, data: { status: "PAID", paymentStatus: "COMPLETED", paidAt: new Date() } });
  const sums = (r) => [r.json?.order?.shippingFee, r.json?.order?.finalAmount];
  const buy = async (who, p) => { const r = await order(who, p); if (r.json?.order) await pay(r.json.order.id); return r; };
  const form = (who, orderType: string, quantity = 1) => call(who, "POST", "/api/social-orders", {
    sellerId: seller.id, name: "홍길동", address: "서울 시험로 1", phone: "01000000000", orderType, quickProductItems: [{ id: quick.id, name: quick.name, price: 20000, quantity }],
  });
  const formSums = (r) => [r.json?.shippingFee, r.json?.shippingAdjust, r.json?.amount];

  console.log("\n── 상품 주문을 나눠 결제 ──");
  const a1 = await buy(a, cheap);
  eq(sums(a1), [3000, 23000], "첫 주문 배송비 3,000원");
  eq(await orderShippingNotice(a1.json.order.id), null, "첫 주문에는 안내가 없다");
  const a2 = await buy(a, other);
  eq(sums(a2), [0, 10000], "두 번째 주문(배송비 4,000원 상품)은 배송비 0원");
  eq(await orderShippingNotice(a2.json.order.id), BUNDLED_NOTICE, "두 번째 주문 안내");
  const a3 = await buy(a, big);
  eq(sums(a3), [-3000, 37000], "합계 7만 원 — 앞서 낸 3,000원을 빼고 37,000원 결제");
  eq(await orderShippingNotice(a3.json.order.id), "앞 주문과 합쳐서 무료배송 기준을 넘어, 앞서 낸 배송비 3,000원을 빼고 37,000원만 결제됐어요.", "세 번째 주문 안내");
  eq(sums(await buy(a, other)), [0, 10000], "네 번째 주문에서 또 빼지 않는다");
  const b0 = await order(b, cheap);
  eq(sums(await order(b, other)), [4000, 14000], "결제를 끝내지 않은 앞 주문은 세지 않는다");
  await pay(b0.json.order.id);
  eq((await order(b, other, { expectedTotal: 14000 })).json?.code, "TOTAL_CHANGED", "화면 금액과 달라지면 알리고 멈춘다");
  const both = await Promise.all([order(b, big), order(b, big), order(b, big)]);
  eq(both.filter((r) => r.status === 201 && r.json.order.shippingFee === -3000).length, 1, "세 창에서 동시에 결제해도 앞 배송비는 한 번만 빠진다");
  await db.order.update({ where: { id: b0.json.order.id }, data: { status: "SHIPPING", deliveryStatus: "SHIPPED" } });
  await db.order.deleteMany({ where: { userId: b.id, id: { not: b0.json.order.id } } });
  eq(sums(await order(b, other)), [4000, 14000], "이미 발송한 주문과는 묶지 않는다");
  await db.order.update({ where: { id: b0.json.order.id }, data: { status: "PAID", deliveryStatus: null, createdAt: new Date(Date.now() - 36 * 3600_000) } });
  eq(sums(await order(b, other)), [4000, 14000], "어제 이전 주문과는 묶지 않는다");
  eq(sums(await order(null, cheap)), [3000, 23000], "비회원 주문은 예전처럼 계산한다");

  console.log("\n── 셀러샵 주문서 ──");
  const c1 = await form(c, "ACCOUNT");
  eq(formSums(c1), [3000, 0, 23000], "계좌 주문서 첫 장 배송비 3,000원");
  eq(formSums(await form(c, "ACCOUNT")), [0, 0, 20000], "두 번째 장 배송비 0원");
  const c3 = await form(c, "ACCOUNT");
  eq(formSums(c3), [0, 3000, 17000], "세 번째 장(합계 6만 원) 앞 배송비 3,000원 빼기");
  eq(c3.json?.shippingNotice, "앞 주문과 합쳐서 무료배송 기준을 넘어, 앞서 낸 배송비 3,000원을 빼고 17,000원만 결제돼요.", "주문서 완료 안내");
  eq(formSums(await form(c, "ACCOUNT")), [0, 0, 20000], "네 번째 장에서 또 빼지 않는다");
  const d1 = await form(d, "CARD"), d2 = await form(d, "CARD"), d3 = await form(d, "CARD");
  eq([d1, d2, d3].map((r) => r.json?.amount), [23000, 23000, 23000], "결제 전 카드 주문서는 각각 배송비 포함");
  const paidForm = async (r) => {
    const total = await refreshFormShipping(r.json.id, { launching: true });
    await db.socialOrder.update({ where: { id: r.json.id }, data: { paymentStatus: "PAID", paidAt: new Date() } });
    return total;
  };
  eq([await paidForm(d1), await paidForm(d2)], [23000, 20000], "차례로 결제하면 두 번째부터 배송비가 빠진다");
  eq(await formShippingNotice(d2.json.id), BUNDLED_NOTICE, "카드 주문서 결제 안내");
  const page = await call(d, "GET", `/pay/form/${d3.json.payToken}`);
  eq(page.text.includes("앞서 낸 배송비 3,000원을 빼고 17,000원만 결제"), true, "결제 화면에 뺀 금액 안내가 보인다");
  await refreshFormShipping(d3.json.id, { launching: true });
  eq(sums(await order(d, big)), [0, 40000], "결제창을 띄운 주문서가 이미 뺀 배송비를 상품 주문이 또 빼지 않는다");
  await db.socialOrder.update({ where: { id: d3.json.id }, data: { amount: 5000, productAmount: 8000 } });
  eq(await refreshFormShipping(d3.json.id), 5000, "셀러가 직접 고친 금액은 그대로 둔다");
  await buy(e, cheap);
  eq(formSums(await form(e, "CARD", 2)), [0, 3000, 37000], "상품 주문 뒤 쓴 주문서도 함께 묶는다");
  eq((await loadShippingBundle({ sellerId: seller.id, buyerUserId: f.id, paidOnly: true })).length, 0, "다른 구매자의 주문은 섞이지 않는다");

  console.log("\n── 자정을 넘긴 방송 ──");
  const live = await db.liveStream.create({ data: { sellerId: seller.id, title: TAG, shareCode: TAG, status: "LIVE", startedAt: new Date(Date.now() - 23 * 3600_000), productIds: "[]" } }).catch(() =>
    db.liveStream.create({ data: { sellerId: seller.id, title: TAG, shareCode: TAG, status: "LIVE", startedAt: new Date(Date.now() - 23 * 3600_000) } }));
  const f1 = await buy(f, cheap);
  await db.order.update({ where: { id: f1.json.order.id }, data: { createdAt: new Date(Date.now() - 22 * 3600_000) } });
  eq(sums(await order(f, other)), [0, 10000], "방송이 자정을 넘겨도 같은 방송 안이면 배송비 한 번");

  console.log("\n── 좋아요 ──");
  const like = (who) => call(who, "POST", `/api/live/${TAG}/like`);
  eq((await like(null)).status, 401, "로그인하지 않으면 누를 수 없다");
  const likes = await Promise.all([a, a, a, a, b, b].map(like));
  eq(likes.map((r) => r.status), [200, 200, 200, 200, 200, 200], "연속으로 눌러도 오류가 없다");
  eq((await db.liveStream.findUnique({ where: { id: live.id } })).likeCount, 2, "두 계정이 여섯 번 눌러도 2개");
  eq([(await call(a, "GET", `/api/live/${TAG}/like`)).json?.liked, (await call(c, "GET", `/api/live/${TAG}/like`)).json?.liked], [true, false], "새로고침해도 누른 상태를 안다");

  console.log("\n── 시작 알림톡 대상 ──");
  await call(g, "GET", `/api/live/${TAG}/channel`);
  await new Promise((r) => setTimeout(r, 500));
  const rows = async () => new Set((await buildNoticeAudience(live.id, seller.id)).rows.map((r) => r.userId));
  let to = await rows();
  eq([a, c, d, g, h].map((u) => to.has(u.id)), [true, false, true, true, false], "산 사람·대문 로그인은 받고, 입금 전·관계없는 사람은 받지 않는다");
  await db.buyerProfile.update({ where: { userId: a.id }, data: { liveAlimtalkOptIn: false } });
  await db.buyerProfile.update({ where: { userId: h.id }, data: { primarySellerId: seller.id } });
  to = await rows();
  eq([to.has(a.id), to.has(h.id)], [false, true], "수신을 끈 사람은 빼고, 팬으로 가입한 사람은 넣는다");

  await db.liveStream.update({ where: { id: live.id }, data: { status: "ENDED", endedAt: new Date() } });
  console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
  if (fail) process.exitCode = 1;
}
main().catch((err) => { console.error(err); process.exitCode = 1; }).finally(() => db.$disconnect());
