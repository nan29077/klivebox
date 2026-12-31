// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-31 전체 점검 수정분: 카드 주문서 입금 확인 차단, 입금 확인·취소·금액 수정이 겹칠 때, 배송 상태의 취소 값,
// 승인 전 콘텐츠 비공개, 좋아요 연속 누름, 비밀번호 규칙과 관리자 확인 API 횟수 제한을 실제 Next 서버(HTTP)와 로컬 DB로 확인한다. 실행(app 폴더):
//   node --env-file=.env --require=./scripts/mall-tests/react-cache-for-sim.cjs --import tsx scripts/fix-tests/audit-1231-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@/generated/prisma";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "a31" + randomUUID().slice(0, 8);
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
  const [sellerUser, otherUser, buyer, admin] = await Promise.all([makeUser("SELLER", "s1"), makeUser("SELLER", "s2"), makeUser("BUYER", "b1"), makeUser("SUPER_ADMIN", "adm")]);
  const mk = (u, k) => db.sellerProfile.create({ data: { userId: u.id, shopName: TAG + k, slug: TAG + k, isApproved: true, productInputMode: "QUICK" } });
  const seller = await mk(sellerUser, "s1");
  await mk(otherUser, "s2");
  const form = (extra = {}) => db.socialOrder.create({ data: { sellerId: seller.id, name: "홍길동", address: "서울 시험로 1", phone: "01000000000", buyerUserId: buyer.id, orderType: "ACCOUNT", amount: 10000, paymentStatus: "PENDING", shippingStatus: "AWAITING_PAYMENT", ...extra } });
  const row = (id) => db.socialOrder.findUnique({ where: { id } });
  const confirm = (id, amount = 10000) => call(sellerUser, "POST", `/api/social-orders/${id}/confirm-payment`, { amount });

  console.log("\n── 셀러샵 주문서 ──");
  const card = await form({ orderType: "CARD" });
  eq((await confirm(card.id, 5000000)).status, 400, "카드 주문서는 셀러가 입금 확인으로 결제 완료 처리할 수 없다");
  const summary = await call(sellerUser, "GET", "/api/seller/payouts");
  eq([summary.json?.summary?.availableTotal, summary.json?.summary?.scheduledTotal], [0, 0], "결제되지 않은 카드 주문서는 정산금에 잡히지 않는다");
  const account = await form();
  const twice = await Promise.all([confirm(account.id), confirm(account.id), confirm(account.id)]);
  eq(twice.filter((r) => r.status === 200).length, 1, "입금 확인을 연달아 눌러도 한 번만 확정된다");
  eq((await row(account.id)).paymentStatus, "PAID", "계좌 주문서 입금 확인은 그대로 된다");
  eq((await call(sellerUser, "PATCH", `/api/social-orders/${account.id}`, { amount: 99999 })).status, 400, "입금 확인된 주문서 금액은 못 바꾼다");
  eq((await call(sellerUser, "PATCH", `/api/social-orders/${account.id}`, { sellerMemo: "감사해요" })).status, 200, "입금 확인 뒤에도 메모는 고칠 수 있다");
  eq((await call(sellerUser, "PATCH", `/api/social-orders/${account.id}`, { deliveryCourier: "CJ", deliveryTracking: "123456789012" })).json?.order?.shippingStatus, "SHIPPING", "송장을 넣으면 배송 중으로 바뀐다");
  const both = [];
  for (let i = 0; i < 12; i++) {
    const o = await form();
    await Promise.all([confirm(o.id), call(sellerUser, "POST", `/api/social-orders/${o.id}/cancel`, { action: "cancel", reason: "시험" })]);
    const r = await row(o.id);
    if (r.cancelStatus === "COMPLETED" && r.paymentStatus === "PAID") both.push(o.id);
  }
  eq(both.length, 0, "입금 확인과 취소가 겹쳐도 '취소됐는데 입금 완료'인 주문서가 없다 (12회)");
  const editable = await form();
  eq((await call(sellerUser, "PATCH", `/api/social-orders/${editable.id}`, { amount: 12000 })).status, 200, "결제 전 금액 수정은 그대로 된다");
  eq((await call(buyer, "PATCH", `/api/social-orders/${editable.id}`, { address: "부산 시험로 2" })).status, 200, "구매자의 결제 전 배송지 수정은 그대로 된다");
  const link = await call(sellerUser, "POST", `/api/social-orders/${card.id}/payment-link`, { amount: 15000 });
  eq([link.status, link.json?.amount], [200, 15000], "카드 주문서 결제창 만들기는 그대로 된다");

  console.log("\n── 재입고 대기 주문서: 주문 진행과 취소가 겹칠 때 ──");
  const quick = await db.sellerQuickProduct.create({ data: { sellerId: sellerUser.id, name: TAG + " 대기", price: 5000, stock: 100, useStock: true, isActive: true } });
  for (let i = 0; i < 12; i++) {
    const w = await form({ isWaiting: true, quickProductItems: JSON.stringify([{ id: quick.id, name: quick.name, price: 5000, quantity: 2 }]) });
    await Promise.all([call(buyer, "POST", `/api/social-orders/${w.id}/claim-waiting`), call(sellerUser, "POST", `/api/social-orders/${w.id}/cancel`, { action: "cancel", reason: "시험" })]);
  }
  eq((await db.sellerQuickProduct.findUnique({ where: { id: quick.id } })).stock, 100, "취소된 대기 주문서가 재고를 붙잡지 않는다 (12회)");
  const go = await form({ isWaiting: true, quickProductItems: JSON.stringify([{ id: quick.id, name: quick.name, price: 5000, quantity: 2 }]) });
  eq((await call(buyer, "POST", `/api/social-orders/${go.id}/claim-waiting`)).status, 200, "대기 주문서의 주문 진행은 그대로 된다");
  eq((await db.sellerQuickProduct.findUnique({ where: { id: quick.id } })).stock, 98, "주문 진행한 수량만 재고에서 빠진다");

  console.log("\n── 상품 주문 배송 상태 ──");
  const order = (extra = {}) => db.order.create({ data: { orderNumber: TAG + randomUUID().slice(0, 6), userId: buyer.id, sellerId: seller.id, status: "PAID", paymentStatus: "COMPLETED", totalAmount: 10000, finalAmount: 10000, shippingName: "홍길동", shippingPhone: "01000000000", shippingAddress: "서울", deliveryStatus: "PAYMENT_COMPLETED", paidAt: new Date(), ...extra } });
  const deliver = (id, body) => call(sellerUser, "PATCH", `/api/orders/${id}/delivery`, body);
  const paid = await order();
  eq((await deliver(paid.id, { deliveryStatus: "CANCEL_COMPLETED" })).status, 400, "환불 없이 '결제취소 완료'로 바꿀 수 없다");
  eq((await deliver(paid.id, { deliveryStatus: "PREPARING" })).status, 200, "상품 준비 중으로 바꾸기는 그대로 된다");
  const cancelling = await order({ cancelStatus: "REQUESTED", deliveryStatus: "CANCEL_REQUESTED" });
  eq((await deliver(cancelling.id, { deliveryStatus: "DELIVERING", deliveryTracking: "123456789012" })).status, 409, "취소 요청 중인 주문은 배송을 시작할 수 없다");

  console.log("\n── 콘텐츠 공개 범위·좋아요 ──");
  const post = (extra) => db.contentPost.create({ data: { sellerId: seller.id, title: TAG + " 글", images: "[]", ...extra } });
  const draft = await post({ isPublished: true, isApproved: false }), open = await post({ isPublished: true, isApproved: true });
  const see = async (who, p) => (await call(who, "GET", `/api/content-posts/${p.id}`)).status;
  eq([await see(null, draft), await see(buyer, draft), await see(otherUser, draft)], [404, 404, 404], "승인 전 콘텐츠는 다른 사람에게 보이지 않는다");
  eq([await see(sellerUser, draft), await see(admin, draft), await see(null, open)], [200, 200, 200], "쓴 셀러·최고관리자와 공개된 글은 그대로 보인다");
  // 화면은 불러오는 표시가 먼저 나가 상태 코드가 200일 수 있어, 글 내용이 실렸는지로 본다
  const shown = async (who, p) => (await call(who, "GET", `/content/${p.id}`)).text.includes(TAG + " 글");
  eq([await shown(null, draft), await shown(sellerUser, draft), await shown(null, open)], [false, true, true], "콘텐츠 화면도 같은 기준이다");
  const likes = await Promise.all(Array.from({ length: 5 }, () => call(buyer, "POST", `/api/content-posts/${open.id}/like`)));
  const count = (await db.contentPost.findUnique({ where: { id: open.id } })).likeCount;
  eq([likes.every((r) => r.status === 200), count], [true, await db.contentLike.count({ where: { contentId: open.id } })], "좋아요를 5번 연달아 눌러도 오류가 없고 숫자가 맞는다");

  console.log("\n── 가입·비밀번호 ──");
  const ip = { "x-real-ip": "10.31." + Math.floor(Math.random() * 250) + "." + Math.floor(Math.random() * 250) };
  const join = (email, password) => call(null, "POST", "/api/auth/register", { name: "시험", email, password, phone: "01012345678", role: "BUYER", gender: "male", birthday: "1990-01-01", address1: "서울 시험로 1", zipCode: "01234" }, ip);
  eq((await join(`${TAG}-j@sim.test`, "1")).status, 400, "8자보다 짧은 비밀번호로는 가입할 수 없다");
  eq((await join("주소아님", "abcd12345")).status, 400, "이메일 모양이 아니면 가입할 수 없다");
  eq((await join(`${TAG}-j@sim.test`, "abcd12345")).status, 200, "정상 가입은 그대로 된다");
  const hash = await bcrypt.hash("oldpass123", 8);
  const normal = await makeUser("BUYER", "pw1", { password: hash }), temp = await makeUser("BUYER", "pw2", { password: hash, mustResetPassword: true });
  eq((await call(normal, "POST", "/api/auth/reset-password", { newPassword: "newpass123" })).status, 403, "현재 비밀번호 확인 없이는 바꿀 수 없다");
  eq((await call(temp, "POST", "/api/auth/reset-password", { newPassword: "newpass123" })).status, 200, "임시 비밀번호 계정은 새 비밀번호를 정할 수 있다");
  eq((await call(normal, "POST", "/api/auth/change-password", { currentPassword: "oldpass123", newPassword: "newpass123" })).status, 200, "현재 비밀번호를 넣은 변경은 그대로 된다");
  const boss = await makeUser("SUPER_ADMIN", "otp", { password: hash });
  const probe = async (password) => (await call(null, "POST", "/api/auth/otp-status", { email: boss.email, password }, ip)).json?.otpRequired;
  eq(await probe("oldpass123"), true, "최고관리자 비밀번호가 맞으면 인증번호 단계로 간다");
  for (let i = 0; i < 5; i++) await probe("wrong" + i);
  eq(await probe("oldpass123"), false, "비밀번호를 5번 틀리면 더 맞춰 볼 수 없다");

  // 화면 점검에 섞이지 않게 시험 자료를 치운다
  const users = (await db.user.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map((u) => u.id);
  await db.contentPost.deleteMany({ where: { sellerId: seller.id } });
  await db.order.deleteMany({ where: { sellerId: seller.id } });
  await db.socialOrder.deleteMany({ where: { sellerId: seller.id } });
  await db.sellerQuickProduct.deleteMany({ where: { sellerId: sellerUser.id } });
  await db.user.updateMany({ where: { id: { in: users } }, data: { isActive: false } });
  await db.sellerProfile.updateMany({ where: { userId: { in: users } }, data: { isApproved: false } });
}
main().catch((e) => { fail++; console.error(e); }).finally(async () => {
  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
  await db.$disconnect();
  process.exit(fail ? 1 : 0);
});
