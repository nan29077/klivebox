// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-31 두 번째 전체 점검 수정분: 여러 명이 같은 순간에 누를 때(팔로우·알림·프로필), 패키지 주문의 입금 확인·취소와 재고,
// 상품 채팅 최신 100개, 리뷰 중복, 주소 값 중복, 이미 지운 항목 다시 지우기를 실제 Next 서버(HTTP)와 로컬 DB로 확인한다. 실행(app 폴더):
//   node --env-file=.env --require=./scripts/mall-tests/react-cache-for-sim.cjs --import tsx scripts/fix-tests/audit-1231b-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "a31b" + randomUUID().slice(0, 8);
let pass = 0, fail = 0;
const eq = (actual: unknown, expected: unknown, label: string) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, "나온 값", JSON.stringify(actual)?.slice(0, 300), "기대", JSON.stringify(expected)); }
};
async function makeUser(role: string, key: string, extra = {}) {
  const user = await db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true, phone: "010" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0"), ...extra } });
  if (role === "BUYER") await db.buyerProfile.create({ data: { userId: user.id } });
  const token = await encode({ token: { sub: user.id, role, name: user.name, email: user.email, mfaVerified: true, sellerSlug: role === "SELLER" ? TAG + key : null }, secret: process.env.AUTH_SECRET || "", salt: "klivebox.session" });
  return { id: user.id, email: user.email, cookie: `klivebox.session=${token}` };
}
async function call(who, method: string, path: string, body?: unknown, headers = {}) {
  const r = await fetch(BASE + path, { method, redirect: "manual", headers: { ...(who ? { cookie: who.cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

async function main() {
  const [sellerUser, brandUser, admin, buyer] = await Promise.all([makeUser("SELLER", "s"), makeUser("BRAND_ADMIN", "br"), makeUser("SUPER_ADMIN", "adm"), makeUser("BUYER", "b")]);
  const seller = await db.sellerProfile.create({ data: { userId: sellerUser.id, shopName: TAG, slug: TAG, isApproved: true } });
  const brand = await db.brandProfile.create({ data: { userId: brandUser.id, brandName: TAG, isApproved: true } });
  const category = await db.category.create({ data: { name: TAG, slug: TAG } });
  const product = (k) => db.product.create({ data: { name: TAG + k, slug: TAG + k, description: "", basePrice: 10000, totalStock: 10, brandId: brand.id, categoryId: category.id, isActive: true, isApproved: true } });
  const [p1, p2] = await Promise.all([product("p1"), product("p2")]);

  console.log("\n── 여러 명이 같은 순간에 ──");
  const crowd = await Promise.all(Array.from({ length: 30 }, (_, i) => makeUser("BUYER", "c" + i)));
  const statuses = (rs) => [...new Set(rs.map((r) => r.status))];
  eq(statuses(await Promise.all(crowd.map((u) => call(u, "POST", "/api/sellers/pick", { sellerId: seller.id })))), [200], "30명이 동시에 알림 받기를 눌러도 모두 저장된다");
  const live = await db.liveStream.create({ data: { sellerId: seller.id, title: TAG, status: "LIVE", startedAt: new Date(), shareCode: TAG.toUpperCase() } });
  const follow = () => Promise.all(crowd.map((u) => call(u, "POST", `/api/live/${live.shareCode}/follow`)));
  eq(statuses(await follow()), [200], "동시에 팔로우(또는 해제)해도 실패가 없다");
  eq(statuses(await follow()), [200], "다시 동시에 눌러도 실패가 없다");
  eq(statuses(await Promise.all(Array.from({ length: 8 }, (_, i) => call(buyer, "PATCH", "/api/user/profile", { name: "이름" + i })))), [200], "내 정보를 연달아 저장해도 실패가 없다");

  console.log("\n── 패키지 상품·주문 ──");
  const items = [{ productId: p1.id, unitPrice: 3000, quantity: 2 }, { productId: p2.id, unitPrice: 4000, quantity: 1 }];
  const make = (extra = {}) => call(admin, "POST", "/api/package-products", { name: TAG + " 묶음", packagePrice: 9000, stock: 5, items, ...extra });
  const pkg = (await make()).json;
  eq(!!pkg?.id, true, "패키지 등록");
  eq([(await make({ stock: -1 })).status, (await make({ packagePrice: "abc" })).status, (await make({ items: [items[0]] })).status], [400, 400, 400], "음수 재고·잘못된 가격·구성품 1개는 거절한다");
  eq((await call(admin, "PATCH", `/api/package-products/${pkg.id}`, { items: [items[0], { productId: "없는상품", unitPrice: 1 }] })).status, 400, "없는 상품으로 구성을 바꾸면 거절한다");
  eq(await db.packageItem.count({ where: { packageId: pkg.id } }), 2, "거절된 뒤에도 기존 구성품이 남아 있다");
  eq((await call(admin, "PATCH", `/api/package-products/${pkg.id}`, { items, stock: 6 })).status, 200, "구성품·재고 수정은 그대로 된다");
  eq([await db.packageItem.count({ where: { packageId: pkg.id } }), (await db.packageProduct.findUnique({ where: { id: pkg.id } })).stock], [2, 6], "수정한 값이 저장된다");
  const to = { buyerName: "홍길동", buyerPhone: "010-1234-5678", buyerAddress: "서울 시험로 1", buyerMemo: "" };
  const order = async (quantity) => (await call(buyer, "POST", "/api/package-orders", { packageId: pkg.id, quantity, ...to })).json;
  const stock = async () => (await db.packageProduct.findUnique({ where: { id: pkg.id } })).stock;
  const o1 = await order(2);
  const pos = await db.packagePurchaseOrder.findMany({ where: { packageOrderItemId: o1.orderItemId }, orderBy: { amount: "asc" } });
  eq(pos.map((p) => Number(p.amount)), [8000, 12000, 18000], "브랜드 발주 금액에 구성품 개수가 반영된다");
  eq((await call(buyer, "PATCH", `/api/package-orders/${o1.orderItemId}`, { action: "paid" })).status, 403, "구매자는 입금 확인을 할 수 없다");
  eq((await call(admin, "PATCH", `/api/package-orders/${o1.orderItemId}`, { action: "paid" })).status, 200, "최고관리자 입금 확인");
  const o2 = await order(3);
  eq(await stock(), 1, "주문한 만큼 재고가 줄어든다");
  const cancels = await Promise.all(Array.from({ length: 4 }, () => call(admin, "PATCH", `/api/package-orders/${o2.orderItemId}`, { action: "cancel" })));
  eq([cancels.filter((r) => r.status === 200).length, await stock()], [1, 4], "취소를 연달아 눌러도 재고는 한 번만 돌아온다");
  const cancelledPo = await db.packagePurchaseOrder.findFirst({ where: { packageOrderItemId: o2.orderItemId } });
  eq((await call(admin, "PATCH", `/api/package-purchase-orders/${cancelledPo.id}`, { status: "SHIPPED" })).status, 409, "취소된 주문은 배송을 시작할 수 없다");
  eq((await call(admin, "PATCH", `/api/package-purchase-orders/${pos[0].id}`, { status: "SHIPPED" })).status, 200, "입금 확인한 주문은 배송을 시작할 수 있다");
  eq((await call(admin, "PATCH", `/api/package-orders/${o1.orderItemId}`, { action: "cancel" })).status, 409, "배송을 시작한 주문은 취소할 수 없다");
  eq((await call(admin, "DELETE", `/api/package-products/${pkg.id}`)).status, 409, "주문이 있는 패키지는 지우지 않고 안내한다");

  console.log("\n── 상품 채팅·리뷰 ──");
  await db.productChat.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ productId: p1.id, senderId: admin.id, senderRole: "SUPER_ADMIN", senderName: "본사", message: "m" + i, createdAt: new Date(Date.now() - (200 - i) * 1000) })) });
  await call(brandUser, "POST", "/api/products/chat", { productId: p1.id, message: "새 메시지" });
  const chat = (await call(brandUser, "GET", `/api/products/chat?productId=${p1.id}`)).json.messages;
  eq([chat.length, chat.at(-1).message], [100, "새 메시지"], "대화가 100개를 넘어도 새 메시지가 보인다");
  const bought = await db.order.create({ data: { orderNumber: TAG, userId: buyer.id, sellerId: seller.id, status: "DELIVERED", paymentStatus: "COMPLETED", deliveryStatus: "DELIVERED", totalAmount: 10000, finalAmount: 10000, shippingName: "홍", shippingPhone: "010", shippingAddress: "서울", items: { create: { productId: p1.id, productName: "x", quantity: 1, price: 10000, totalPrice: 10000 } } } });
  const reviews = await Promise.all(Array.from({ length: 5 }, () => call(buyer, "POST", "/api/reviews", { orderId: bought.id, productId: p1.id, rating: 5, content: "정말 좋은 상품이에요 추천해요" })));
  eq([reviews.filter((r) => r.status === 200).length, await db.review.count({ where: { userId: buyer.id, productId: p1.id } })], [1, 1], "리뷰를 연달아 눌러도 하나만 등록된다");

  console.log("\n── 입력 확인·화면 ──");
  eq((await call(buyer, "PATCH", "/api/user/profile", { phone: "x" })).status, 400, "연락처에 글자를 넣으면 거절한다");
  eq((await call(buyer, "PATCH", "/api/user/avatar", { avatar: "javascript:alert(1)" })).status, 400, "프로필 사진에 이상한 주소를 넣으면 거절한다");
  const notice = (await call(admin, "POST", "/api/admin/notices", { title: TAG, content: "내용" })).json;
  eq([(await call(admin, "DELETE", `/api/admin/notices/${notice.id}`)).status, (await call(admin, "DELETE", `/api/admin/notices/${notice.id}`)).status, (await call(admin, "PUT", `/api/admin/notices/${notice.id}`, { title: "a", content: "b" })).status], [200, 200, 404], "이미 지운 공지를 다시 지우거나 고쳐도 오류가 나지 않는다");
  for (const path of ["/mall/login?callbackUrl=a&callbackUrl=b", "/mall/signup?code=a&code=b", "/mall/products?q=a&q=b&cat=a&cat=b", "/mall/join?next=a&next=b&code=a&code=b", "/search?q=a&q=b", "/content?category=a&category=b"])
    eq((await call(null, "GET", path)).status < 500, true, `주소 값이 겹쳐도 열린다: ${path.split("?")[0]}`);

  console.log(`\n통과 ${pass} / 실패 ${fail}`);
  await db.liveStream.update({ where: { id: live.id }, data: { status: "ENDED", endedAt: new Date() } });
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { await db.$disconnect(); process.exit(fail ? 1 : 0); });
