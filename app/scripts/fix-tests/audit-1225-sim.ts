// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 12-25 점검 수정 확인: 장바구니 수량 줄이기, 장바구니 상품 링크, 동시 탈퇴, 카운트다운 멈추기를 실제 Next 서버(HTTP)로 확인한다.
//   KLIVEBOX_DATABASE_URL=…43861/… SIM_BASE=http://127.0.0.1:3099 AUTH_SECRET=<서버와 같은 값> npx tsx scripts/fix-tests/audit-1225-sim.ts
import "../klivebox-sim-guard.cjs";
import assert from "node:assert/strict";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "a25" + randomUUID().slice(0, 8);
const users: string[] = [];

async function makeUser(role: string, key: string) {
  const user = await db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true } });
  users.push(user.id);
  const token = await encode({
    token: { sub: user.id, role, name: user.name, email: user.email, mfaVerified: true, sellerSlug: role === "SELLER" ? TAG : null },
    secret: process.env.AUTH_SECRET || "", salt: "klivebox.session",
  });
  return { user, cookie: `klivebox.session=${token}` };
}
async function call(cookie: string, method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, { method, redirect: "manual", headers: { cookie, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

async function run() {
  const owner = await makeUser("SELLER", "seller");
  const buyer = await makeUser("BUYER", "buyer");
  const seller = await db.sellerProfile.create({ data: { userId: owner.user.id, slug: TAG, shopName: TAG, isApproved: true, shopDirectExpose: true } });
  await db.buyerProfile.create({ data: { userId: buyer.user.id, primarySellerId: seller.id } });
  const product = await db.product.create({ data: { slug: TAG, name: TAG, sellerId: seller.id, basePrice: 20000, isActive: true, isApproved: true, totalStock: 10 } });
  await db.sellerShopProduct.create({ data: { sellerId: seller.id, productId: product.id, isApproved: true, isActive: true } });
  const live = await db.liveStream.create({ data: {
    sellerId: seller.id, title: TAG, status: "LIVE", startedAt: new Date(), platform: "YOUTUBE", externalUrl: "https://www.youtube.com/watch?v=jfKfPfyJRdk",
    shareCode: TAG, products: { create: [{ productId: product.id, sortOrder: 0, isActive: true }] },
  } });

  // 같은 상품을 셀러샵과 방송에서 따로 담은 뒤 재고가 줄어든 경우
  const line = { productId: product.id, sellerId: seller.id, quantity: 5 };
  assert.equal((await call(buyer.cookie, "POST", "/api/cart", line)).status, 201);
  assert.equal((await call(buyer.cookie, "POST", "/api/cart", { ...line, liveStreamId: live.id })).status, 201);
  await db.product.update({ where: { id: product.id }, data: { totalStock: 3 } });
  const [a, b] = await db.cartItem.findMany({ where: { userId: buyer.user.id }, orderBy: { createdAt: "asc" } });
  const patch = async (id: string, quantity: number) => (await call(buyer.cookie, "PATCH", "/api/cart", { itemId: id, quantity })).status;
  assert.equal(await patch(a.id, 4), 200, "합계가 재고보다 많아도 줄이기 허용");
  assert.equal(await patch(a.id, 5), 409, "늘리기는 차단");
  assert.equal(await patch(a.id, 4), 409, "같은 수량은 재고 안내");
  assert.equal(await patch(a.id, 1), 200);
  assert.equal(await patch(b.id, 2), 200);
  assert.equal(await patch(b.id, 3), 409, "합계가 재고를 넘는 늘리기 차단");
  assert.equal(await patch(b.id, 0), 400);
  console.log("통과 장바구니 두 줄 수량 줄이기와 초과 차단");

  // 장바구니의 상품 링크는 셀러 구매 화면으로 간다
  const cart = await call(buyer.cookie, "GET", "/cart");
  const href = cart.text.match(new RegExp(`/products/${product.id}[^"\\\\]*`))?.[0].replace(/&amp;/g, "&");
  assert.ok(href?.includes("ref=" + TAG) && href.includes("sellerId=" + seller.id), String(href));
  const detail = await call(buyer.cookie, "GET", href);
  assert.equal(detail.status, 200);
  assert.ok(!detail.text.includes("셀러의 샵이나 라이브에서 구매할 수 있어요"));
  assert.ok(detail.text.includes("구매하기"));
  console.log("통과 장바구니에서 연 상품에 구매 버튼 표시");

  // 카운트다운 시작 → 멈추기 → 다시 멈추기
  const admin = (cookie: string, body: object) => call(cookie, "POST", "/api/live/chat-admin", { liveId: live.id, ...body });
  assert.equal((await admin(owner.cookie, { action: "effect", effect: "countdown", seconds: 30, text: "" })).status, 200);
  assert.ok((await call(owner.cookie, "GET", "/api/live/chat-admin?liveId=" + live.id)).json.countdownEnd > Date.now());
  assert.equal((await admin(buyer.cookie, { action: "effect-cancel" })).status, 403, "구매자는 멈출 수 없음");
  assert.equal((await admin(owner.cookie, { action: "effect-cancel" })).status, 200);
  assert.equal((await call(owner.cookie, "GET", "/api/live/chat-admin?liveId=" + live.id)).json.countdownEnd, 0);
  assert.equal((await admin(owner.cookie, { action: "effect-cancel" })).status, 409);
  console.log("통과 카운트다운 멈추기와 권한");

  // 같은 구매자가 탈퇴를 동시에 여러 번 눌러도 서버 오류가 나지 않는다
  for (let round = 0; round < 5; round++) {
    const leaver = await makeUser("BUYER", "leave" + round);
    await db.buyerProfile.create({ data: { userId: leaver.user.id } });
    const all = await Promise.all([1, 2, 3].map(() => call(leaver.cookie, "POST", "/api/my/withdraw", { confirm: "탈퇴합니다" })));
    const statuses = all.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 200).length, 1, String(statuses));
    assert.ok(statuses.every((s) => s < 500), String(statuses));
    assert.equal((await db.user.findUnique({ where: { id: leaver.user.id } }))?.isActive, false);
  }
  console.log("통과 동시 탈퇴 요청 5회 × 3건");
}

run()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    await db.liveStream.updateMany({ where: { shareCode: TAG }, data: { status: "ENDED", endedAt: new Date() } }).catch(() => {});
    await db.cartItem.deleteMany({ where: { userId: { in: users } } }).catch(() => {});
    await db.$disconnect();
    process.exit();
  });
