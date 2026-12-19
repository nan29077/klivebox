// K 라이브 박스 로컬 시뮬레이션 DB(klivebox_sim)에서 tsx로 실행한다. 로그인 세션과 외부 발송만 대체한다.
require("../klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
const url = new URL(process.env.KLIVEBOX_DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== "43861" || url.pathname !== "/klivebox_sim") throw Error("로컬 시험 DB가 필요합니다.");
let session;
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/auth") return { auth: async () => session };
  if (name === "@/lib/alimtalkTriggers") return { notifySignupWelcome: async () => {} };
  return load.call(this, name, ...args);
};
require("../mall-tests/react-cache-for-sim.cjs");
const { prisma: db } = require("@/lib/prisma");
const { countSubscribers } = require("@/lib/subscription");
const { countAgencyLinkVisit } = require("@/lib/agencyAccount");
const { joinMall } = require("@/lib/mall/core");
const address = require("@/app/api/addresses/route");
const register = require("@/app/api/auth/register/route");
const applySeller = require("@/app/api/my/apply-seller/route");
const review = require("@/app/api/seller-approvals/route");
const { listReviews } = require("@/lib/sellerReviews");
async function decision(admin, userId, approve) {
  const { email } = await db.user.findUniqueOrThrow({where:{id:userId}});
  const {items} = await listReviews(admin, new URLSearchParams({q:email}));
  const row=items.find(x=>x.userId===userId);
  assert.ok(row);
  return {userId,key:row.key,approve,reason:approve?"":"신청 자료 확인"};
}
const manage = require("@/app/api/admin/sellers/route");
const withdraw = require("@/app/api/my/withdraw/route");
const run = randomUUID().slice(0, 8);
const as = (user) => { session = { user }; };
const user = (label, role = "BUYER") => db.user.create({ data: { email: run + label + "@fixture.invalid", name: label, role } });
const request = (data) => new Request("http://localhost/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const call = async (handler, data, status = 200) => {
  const r = await handler(request(data));
  const body = await r.json();
  assert.equal(r.status, status, JSON.stringify(body));
  return body;
};
async function main() {
  const buyer = await user("구매자");
  const admin = await user("관리자", "SUPER_ADMIN");
  const partnerUser = await user("파트너", "MIDDLE_ADMIN");
  const partner = await db.middleAdminProfile.create({ data: { userId: partnerUser.id, name: "파트너", isActive: true, isApproved: true } });
  const base = { name: "수령인", phone: "01012341234", zipCode: "01234", address1: "시험로 1", isDefault: true };
  as(buyer);
  const one = (await call(address.POST, { ...base, address2: "101호" })).address;
  const two = (await call(address.POST, { ...base, address2: "202호" })).address;
  assert.notEqual(one.id, two.id);
  assert.equal((await call(address.POST, { ...base, address2: "101호" })).address.id, one.id);
  await call(address.PATCH, { id: "missing" }, 404);
  await call(address.PUT, { ...base, id: "missing" }, 404);
  const defaults = () => db.address.findMany({ where: { userId: buyer.id, isDefault: true } });
  assert.deepEqual((await defaults()).map(a => a.id), [one.id]);
  await Promise.all([call(address.PATCH, { id: two.id }), call(address.PATCH, { id: one.id })]);
  assert.equal((await defaults()).length, 1);
  await call(address.DELETE, { id: (await defaults())[0].id });
  assert.equal((await defaults()).length, 1);

  await call(applySeller.POST, {});
  const pending = await db.sellerProfile.findUniqueOrThrow({ where: { userId: buyer.id } });
  as(admin);
  await call(review.POST, await decision(admin, buyer.id, false));
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: buyer.id } })).role, "BUYER");
  assert.equal((await defaults()).length, 1);
  as(buyer);
  await call(applySeller.POST, {});
  const again = await db.sellerProfile.findUniqueOrThrow({ where: { userId: buyer.id } });
  as(admin);
  const approval = await decision(admin, buyer.id, true);
  await call(review.POST, approval);
  await call(review.POST, { ...approval, approve: false, reason: "중복" }, 409);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: buyer.id } })).role, "SELLER");
  await call(manage.PUT, { sellerId: again.id, middleAdminMarginRate: 17.5 });
  await call(manage.PUT, { sellerId: again.id, middleAdminId: partner.id });
  const attached = await db.sellerProfile.findUniqueOrThrow({ where: { id: again.id }, include: { user: true } });
  assert.equal(attached.middleAdminId, partner.id);
  assert.equal(attached.user.managedByMiddleAdminId, partner.id);
  assert.equal(Number(attached.middleAdminMarginRate), 17.5);
  const rows = await require("@/lib/adminSellers").getAdminSellers();
  assert.equal(rows.find(s => s.id === again.id).middleAdminMarginRate, 17.5);
  await call(manage.PUT, { sellerId: again.id, middleAdminMarginRate: 101 }, 400);
  await call(manage.PUT, { sellerId: again.id, middleAdminId: null });
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: buyer.id } })).managedByMiddleAdminId, null);

  const signup = { name: "시험 셀러", role: "SELLER", gender: "male", birthday: "2000-01-01", address1: "시험로", phone: "01033332222", password: "local-fixture-password" };
  const registrations = await Promise.all(["one.invalid","two.invalid"].map(domain => call(register.POST, { ...signup, email: run + "shop@" + domain })));
  const shops = await db.sellerProfile.findMany({ where: { userId: { in: registrations.map(r => r.userId) } } });
  assert.equal(new Set(shops.map(p => p.slug)).size, 2);
  await call(review.POST, await decision(admin, shops[0].userId, false));
  assert.ok(await db.user.findUnique({ where: { id: shops[0].userId } }));
  assert.ok(await db.sellerReview.findUnique({ where:{heldSellerId:shops[0].id} }));

  const agency = await db.mallAgency.create({ data: { code: "A" + run, name: "시험 에이전시" } });
  const agencyUser = await user("에이전시");
  await db.kliveboxAgencyAccount.create({ data: { agencyId: agency.id, userId: agencyUser.id, status: "APPROVED" } });
  const linkCode = "L" + run;
  await db.kliveboxAgencyPartner.create({ data: { agencyId: agency.id, middleAdminId: partner.id, code: linkCode, status: "APPROVED" } });
  await countAgencyLinkVisit(linkCode, db);
  await countAgencyLinkVisit(agency.code, db);
  assert.equal((await db.kliveboxAgencyAccount.findUniqueOrThrow({ where: { agencyId: agency.id } })).linkVisits, 2);

  const customer = await user("탈퇴");
  as(customer);
  await call(applySeller.POST, {});
  const application = await db.sellerProfile.findUniqueOrThrow({ where: { userId: customer.id } });
  const phone = "010" + String(parseInt(run, 16)).padStart(8, "0").slice(-8);
  const code = await db.mallSellerCode.create({ data: { code: "S" + run, name: "셀러코드", sellerId: again.id } });
  await joinMall(db, customer.id, code.code, { phone, source: "SMS" });
  const social = await db.socialOrder.create({ data: { sellerId: again.id, buyerUserId: customer.id, name: "구매자", address: "주소", phone, paymentStatus: "PAID", status: "CONFIRMED", shippingStatus: "SHIPPING" } });
  const confirm = { confirm: "탈퇴합니다" };
  await call(withdraw.POST, confirm, 409);
  assert(await db.sellerProfile.findUnique({ where: { id: application.id } }));
  await db.socialOrder.update({ where: { id: social.id }, data: { shippingStatus: "DELIVERED" } });
  const mall = await db.mallOrder.create({ data: { userId: customer.id, orderNumber: "L" + run, status: "SHIPPING", listAmount: 100, itemAmount: 100, finalAmount: 100, entryType: "SELLER", captainSellerId: again.id } });
  await call(withdraw.POST, confirm, 409);
  await db.mallOrder.update({ where: { id: mall.id }, data: { status: "DELIVERED" } });
  const claim = await db.mallCsRequest.create({ data: { userId: customer.id, orderId: mall.id, type: "RETURN", title: "반품", content: "시험" } });
  await call(withdraw.POST, confirm, 409);
  await db.mallCsRequest.update({ where: { id: claim.id }, data: { status: "DONE" } });
  const before = (await countSubscribers(db, [again.id])).get(again.id);
  await call(withdraw.POST, confirm);
  assert.equal(await db.sellerProfile.findUnique({ where: { id: application.id } }), null);
  assert.equal(await db.mallSellerTag.findUnique({ where: { userId: customer.id } }), null);
  // 이전 배포 때 남은 탈퇴 신청도 두 관리자 화면의 공용 목록에서 제외해야 한다.
  const legacy = await db.sellerProfile.create({ data: { userId: customer.id, slug: "old-" + run, shopName: "옛 대기 신청" } });
  assert(!(await require("@/lib/adminSellers").getAdminSellers()).some(row => row.id === legacy.id));
  const competing = await user("승인탈퇴");
  as(competing);
  await call(applySeller.POST, {});
  const competingDecision = await decision(admin,competing.id,true);
  const withdrawal = withdraw.POST(request({ confirm: "탈퇴합니다" }));
  as(admin);
  const [withdrawalResult, approvalResult] = await Promise.all([withdrawal, review.POST(request(competingDecision))]);
  const final = await db.user.findUniqueOrThrow({ where: { id: competing.id }, include: { sellerProfile: true } });
  if (withdrawalResult.ok) {
    assert.equal(approvalResult.status, 409);
    assert(!final.isActive && !final.sellerProfile);
  } else {
    assert([403, 409].includes(withdrawalResult.status));
    assert(approvalResult.ok && final.isActive && final.role === "SELLER" && final.sellerProfile.isApproved);
  }
  assert.equal((await countSubscribers(db, [again.id])).get(again.id), before - 1);
  const old = await db.mallMember.findUniqueOrThrow({ where: { userId: customer.id } });
  assert.equal(old.phone, null);
  assert.equal(old.captainSellerId, null);
  assert.equal((await db.mallOrder.findUniqueOrThrow({ where: { id: mall.id } })).captainSellerId, again.id);
  // 구버전에서 탈퇴해 번호·구독이 남은 회원도 같은 기준으로 집계하고 재가입할 수 있다.
  await db.mallMember.update({ where: { userId: customer.id }, data: { phone, captainSellerId: again.id, entryType: "SELLER" } });
  await db.sellerSubscription.create({ data: { userId: customer.id, sellerId: again.id } });
  assert.equal((await countSubscribers(db, [again.id])).get(again.id), before - 1);
  const rejoined = await user("재가입");
  assert.equal((await joinMall(db, rejoined.id, code.code, { phone, source: "SMS" })).userId, rejoined.id);
  console.log("배송지 동시 변경·입점 승인/거절·소속/마진·동시 가입·초대 방문·배송/반품/탈퇴/재가입 회귀 검사 통과");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
