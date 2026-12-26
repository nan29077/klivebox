// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 계좌 입금 주문서: 접수 → 취소 → 삭제 때 재고가 정확히 한 번만 돌아오는지,
// 정지·승인 전 셀러가 주문을 받지 않는지, 여러 명이 동시에 주문해도 재고만큼 모두 팔리는지 실제 Next 서버(HTTP)로 확인한다.
// 별도 로컬 DB에서만 실행한다. 실행:
//   KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1:43861/… SIM_BASE=http://127.0.0.1:3099 AUTH_SECRET=<서버와 같은 값> \
//   npx tsx --tsconfig tsconfig.json scripts/fix-tests/order-cancel-stock-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "ocs" + randomUUID().slice(0, 8);

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail === undefined ? "" : JSON.stringify(detail)?.slice(0, 300)); }
};

async function makeUser(role: string, key: string) {
  const user = await db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true } });
  const token = await encode({
    token: { sub: user.id, role, name: user.name, email: user.email, mfaVerified: true, sellerSlug: role === "SELLER" ? TAG : null },
    secret: process.env.AUTH_SECRET || "", salt: "klivebox.session",
  });
  return { user, cookie: `klivebox.session=${token}` };
}
async function call(cookie: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, {
    method, redirect: "manual",
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

async function main() {
  const { user: sellerUser, cookie: sellerCookie } = await makeUser("SELLER", "seller");
  const { cookie: buyerCookie } = await makeUser("BUYER", "buyer");
  const { cookie: adminCookie } = await makeUser("SUPER_ADMIN", "admin");
  const seller = await db.sellerProfile.create({
    data: { userId: sellerUser.id, shopName: TAG, slug: TAG, isApproved: true, productInputMode: "QUICK" },
  });
  const item = await db.sellerQuickProduct.create({
    data: { sellerId: sellerUser.id, name: `${TAG} 상품`, price: 10000, stock: 10, useStock: true, isActive: true, isAllFans: true, orderType: "ALL", linkNo: 1, maxQty: 5 },
  });
  const product = await db.product.create({
    data: { name: `${TAG} 진열 상품`, slug: TAG, basePrice: 10000, isActive: true, isApproved: true, totalStock: 5, freeShipping: true, shippingFee: 0, sellerId: seller.id },
  });
  const stock = async () => (await db.sellerQuickProduct.findUnique({ where: { id: item.id } })).stock;
  const placeForm = () => call(buyerCookie, "POST", "/api/social-orders", {
    sellerId: seller.id, name: "홍길동", address: "서울 시험로 1", phone: "01000000000", orderType: "ACCOUNT",
    quickProductItems: [{ id: item.id, name: item.name, price: 10000, quantity: 3 }],
  });
  const placeOrder = () => call(buyerCookie, "POST", "/api/orders", {
    sellerId: seller.id, items: [{ productId: product.id, quantity: 1 }],
    shippingName: "홍길동", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1",
  });
  const cancel = (id: string) => call(sellerCookie, "POST", `/api/social-orders/${id}/cancel`, { action: "cancel", reason: "시험" });
  const remove = (id: string) => call(sellerCookie, "DELETE", "/api/social-orders", { ids: [id] });

  try {
    console.log("\n── 취소 → 삭제 ──");
    const a = await placeForm();
    ok(a.status < 300 && (await stock()) === 7, "주문서 접수하면 재고 3개가 잡힌다", a.json);
    const c = await cancel(a.json.id);
    const row = await db.socialOrder.findUnique({ where: { id: a.json.id } });
    ok(c.status === 200 && row.cancelStatus === "COMPLETED" && row.status === "CANCELLED", "취소하면 실제로 취소 상태가 된다", c.json);
    ok((await stock()) === 10, "취소하면 재고가 돌아온다", await stock());
    ok((await cancel(a.json.id)).status === 400 && (await stock()) === 10, "다시 취소해도 재고가 늘지 않는다", await stock());
    ok((await call(sellerCookie, "POST", `/api/social-orders/${a.json.id}/confirm-payment`, { amount: 30000 })).status === 400, "취소한 주문서는 입금 확인을 할 수 없다");
    const d = await remove(a.json.id);
    ok(d.json?.count === 1 && (await stock()) === 10, "취소한 주문서를 지워도 재고가 또 늘지 않는다", { d: d.json, stock: await stock() });

    console.log("\n── 바로 삭제 · 동시 취소 ──");
    const b = await placeForm();
    await remove(b.json.id);
    ok((await stock()) === 10, "취소 없이 지우면 재고가 한 번 돌아온다", await stock());
    // 겹치는 순간이 매번 달라 여러 번 되풀이한다.
    for (let i = 0; i < 25; i++) {
      const e = await placeForm();
      await Promise.all([cancel(e.json.id), cancel(e.json.id), remove(e.json.id), cancel(e.json.id)]);
      if ((await stock()) !== 10) break;
    }
    ok((await stock()) === 10, "취소·삭제를 동시에 눌러도 재고는 한 번만 돌아온다", await stock());

    console.log("\n── 입금 확인 뒤 취소 ──");
    const p = await placeForm();
    const paid = await call(sellerCookie, "POST", `/api/social-orders/${p.json.id}/confirm-payment`, { amount: 30000 });
    ok(paid.status === 200, "입금 확인이 된다", paid.json);
    ok((await remove(p.json.id)).status === 409, "입금 확인한 주문서는 바로 지울 수 없다");
    ok((await cancel(p.json.id)).status === 200 && (await stock()) === 10, "입금 확인 뒤 취소해도 재고가 돌아온다", await stock());

    for (const [label, close, open] of [
      ["정지된", () => db.user.update({ where: { id: sellerUser.id }, data: { isActive: false } }), () => db.user.update({ where: { id: sellerUser.id }, data: { isActive: true } })],
      ["승인 전", () => db.sellerProfile.update({ where: { id: seller.id }, data: { isApproved: false } }), () => db.sellerProfile.update({ where: { id: seller.id }, data: { isApproved: true } })],
    ] as const) {
      console.log(`\n── ${label} 셀러 ──`);
      await close();
      const form = await placeForm(), order = await placeOrder();
      ok(form.status === 409 && form.json?.code === "SHOP_CLOSED", `${label} 셀러는 주문서를 받지 않는다`, form.json);
      ok(order.status === 409 && order.json?.code === "SHOP_CLOSED", `${label} 셀러는 상품 주문을 받지 않는다`, order.json);
      for (const path of [`/shop/${TAG}`, `/shop/${TAG}/order`]) {
        ok((await call(buyerCookie, "GET", path)).text.includes('data-testid="shop-not-ready"'), `${path.replace(TAG, "셀러")} 손님에게 안내 화면`);
        ok(!(await call(adminCookie, "GET", path)).text.includes('data-testid="shop-not-ready"'), `${path.replace(TAG, "셀러")} 최고관리자는 미리보기`);
      }
      await open();
    }
    console.log("\n── 24명이 동시에 주문(재고 20개, 담은 순서 제각각) ──");
    const items = [item], products = [product];
    for (const n of [2, 3]) {
      items.push(await db.sellerQuickProduct.create({ data: { sellerId: sellerUser.id, name: `${TAG} 상품${n}`, price: 10000, stock: 20, useStock: true, isActive: true, isAllFans: true, orderType: "ALL", linkNo: n, maxQty: 5 } }));
      products.push(await db.product.create({ data: { name: `${TAG} 진열 상품${n}`, slug: `${TAG}-${n}`, basePrice: 10000, isActive: true, isApproved: true, totalStock: 20, freeShipping: true, shippingFee: 0, sellerId: seller.id } }));
    }
    await db.sellerQuickProduct.update({ where: { id: item.id }, data: { stock: 20 } });
    await db.product.update({ where: { id: product.id }, data: { totalStock: 20 } });
    const pkg = await db.packageProduct.create({ data: { name: `${TAG} 패키지`, status: "APPROVED", packagePrice: 10000, stock: 20, creatorId: sellerUser.id, creatorRole: "SELLER" } });
    const mixed = <T,>(list: T[], i: number) => (i % 2 ? [...list] : [...list].reverse());
    const crowd = async (label: string, send: (i: number) => Promise<{ status: number }>, left: () => Promise<number[]>) => {
      const results = (await Promise.all(Array.from({ length: 24 }, (_, i) => send(i)))).map((r) => r.status);
      const sold = results.filter((s) => s === 201).length, refused = results.filter((s) => s === 400 || s === 409).length;
      ok(sold === 20 && refused === 4 && (await left()).every((n) => n === 0), `${label}: 20명 성공, 4명은 품절 안내`, { results, left: await left() });
    };
    await crowd("상품 주문", (i) => call(buyerCookie, "POST", "/api/orders", {
      sellerId: seller.id, items: mixed(products, i).map((p) => ({ productId: p.id, quantity: 1 })),
      shippingName: "홍길동", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1",
    }), async () => (await db.product.findMany({ where: { id: { in: products.map((p) => p.id) } } })).map((p) => p.totalStock));
    await crowd("주문서", (i) => call(buyerCookie, "POST", "/api/social-orders", {
      sellerId: seller.id, name: "홍길동", address: "서울 시험로 1", phone: "01000000000", orderType: "ACCOUNT",
      quickProductItems: mixed(items, i).map((q) => ({ id: q.id, name: q.name, price: 10000, quantity: 1 })),
    }), async () => (await db.sellerQuickProduct.findMany({ where: { id: { in: items.map((q) => q.id) } } })).map((q) => q.stock));
    await crowd("패키지", () => call(buyerCookie, "POST", "/api/package-orders", {
      packageId: pkg.id, quantity: 1, buyerName: "홍길동", buyerPhone: "01000000000", buyerAddress: "서울 시험로 1",
    }), async () => [(await db.packageProduct.findUnique({ where: { id: pkg.id } })).stock]);
    await db.product.update({ where: { id: product.id }, data: { totalStock: 5 } });

    const again = await placeOrder();
    ok(again.status < 300, "다시 열면 상품 주문이 된다", again.json);
    ok(!(await call(buyerCookie, "GET", `/shop/${TAG}`)).text.includes('data-testid="shop-not-ready"'), "다시 열면 샵이 보인다");
  } finally {
    await db.socialOrder.deleteMany({ where: { sellerId: seller.id } });
    await db.order.deleteMany({ where: { sellerId: seller.id } });
    await db.sellerQuickProduct.deleteMany({ where: { sellerId: sellerUser.id } });
    await db.product.deleteMany({ where: { slug: { startsWith: TAG } } });
    const packageItems = { packageOrderItem: { package: { name: `${TAG} 패키지` } } };
    await db.packagePurchaseOrder.deleteMany({ where: packageItems });
    await db.packageOrderItem.deleteMany({ where: packageItems.packageOrderItem });
    await db.packageProduct.deleteMany({ where: { name: `${TAG} 패키지` } });
    await db.sellerProfile.delete({ where: { id: seller.id } });
    await db.user.deleteMany({ where: { email: { startsWith: `${TAG}-` } } });
    await db.$disconnect();
  }
  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
