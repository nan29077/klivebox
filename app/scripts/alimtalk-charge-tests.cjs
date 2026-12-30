// 알림톡 충전 결제 — 본사 알림·본사 '충전 결제 내역' 점검(2026-12-20)
// 실행: node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/alimtalk-charge-tests.cjs
// 시드페이 승인 서버와 로그인만 프로세스 안에서 대체하고, 충전 건·잔액·알림은 실제 로컬 DB로 검사한다(끝나면 임시 데이터 삭제).
require("./klivebox-sim-guard.cjs");
require("./mall-tests/react-cache-for-sim.cjs");
process.env.SEEDPAY_MID = "testmid001";
process.env.SEEDPAY_MERCHANT_KEY = "test-merchant-key";
process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3099";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("../src/generated/prisma");
const prisma = new PrismaClient();
const tag = "atchg-" + randomUUID().slice(0, 8);
const seller = tag + "-s";
const admin = tag + "-admin";
let role = "SUPER_ADMIN";

function local(name, contents) {
  const path = require.resolve("../src/lib/" + name);
  require.cache[path] = { id: path, filename: path, loaded: true, exports: contents };
}
local("prisma", { prisma });
local("auth", { auth: async () => ({ user: { id: admin, role } }) });
const seedpay = require("../src/lib/seedpay");

let approval = { resultCd: "0000" };
const realFetch = global.fetch;
global.fetch = async (url, init) => {
  if (String(url).includes("seedpayments.co.kr")) {
    const b = new URLSearchParams(String(init.body));
    return new Response(JSON.stringify({ tid: b.get("tid"), goodsAmt: b.get("goodsAmt"), mid: b.get("mid"), ...approval }), { status: 200 });
  }
  return realFetch(url, init);
};
const result = require("../src/app/api/seller/alimtalk/charge/result/route");
const list = require("../src/app/api/admin/alimtalk/charges/route");

function form(charge, over = {}) {
  const ediDate = seedpay.getEdiDate();
  const tid = "T" + randomUUID().replace(/-/g, "").slice(0, 20);
  const amount = String(charge.totalAmount);
  const f = new FormData();
  const v = { resultCd: "0000", nonce: "n", tid, mid: "testmid001", ordNo: charge.id, amount, ediDate, payData: "p",
    signData: seedpay.buildSignVerifyHash(tid, "testmid001", ediDate, amount, charge.id), approvalUrl: "https://devpay.seedpayments.co.kr/approval",
    mbsReserved: charge.id, ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return { f, tid };
}
const post = (f) => result.POST(new Request("http://127.0.0.1:3099/api/seller/alimtalk/charge/result", { method: "POST", body: f }));
const notes = () => prisma.notification.findMany({ where: { userId: admin }, orderBy: { createdAt: "asc" } });

async function main() {
  await prisma.user.create({ data: { id: seller, email: seller + "@sim.local", name: "점검 셀러", role: "SELLER", isActive: true } });
  await prisma.user.create({ data: { id: admin, email: admin + "@sim.local", name: "점검 본사", role: "SUPER_ADMIN", isActive: true } });
  await prisma.sellerProfile.create({ data: { id: seller, userId: seller, shopName: "알림톡점검샵 " + tag.slice(-4), slug: seller, isApproved: true } });
  const account = await prisma.alimtalkAccount.create({ data: { sellerId: seller, balance: 100 } });
  const mk = (amount) => prisma.alimtalkCharge.create({ data: { accountId: account.id, amount, vat: amount / 10, totalAmount: amount * 1.1, credits: amount / 15 | 0, payMethod: "card", payStatus: "PENDING" } });

  // 1) 결제 완료 → 잔액·본사 알림
  const c1 = await mk(50000);
  const { f, tid } = form(c1);
  await post(f);
  assert.equal((await prisma.alimtalkCharge.findUnique({ where: { id: c1.id } })).payStatus, "PAID");
  assert.equal((await prisma.alimtalkAccount.findUnique({ where: { id: account.id } })).balance, 100 + 3333);
  let n = await notes();
  assert.equal(n.length, 1);
  assert.equal(n[0].title, "알림톡 충전 카드 결제");
  assert.match(n[0].message, /55,000원 결제\(부가세 5,000원 포함\) · 3,333건 충전 · 잔여 3,433건/);
  assert.equal(n[0].linkUrl, "/admin/alimtalk?tab=charges");
  // 같은 결과가 다시 와도 한 번
  await post(form(c1, { tid }).f);
  assert.equal((await notes()).length, 1);
  assert.equal((await prisma.alimtalkAccount.findUnique({ where: { id: account.id } })).balance, 3433);
  console.log("✓ 알림톡 카드 충전 완료 → 크레딧 반영, 최고관리자 종 알림(중복 없음)");

  // 2) 실패·미완료 건은 알림 없이 목록에만
  const c2 = await mk(100000);
  approval = { resultCd: "4100", resultMsg: "거절" };
  await post(form(c2).f);
  assert.equal((await prisma.alimtalkCharge.findUnique({ where: { id: c2.id } })).payStatus, "FAILED");
  const c3 = await mk(200000);
  assert.equal((await notes()).length, 1, "실패 건은 알림 없음");
  console.log("✓ 실패 건은 알림 없이 FAILED 로 남음");

  // 3) 본사 목록 API
  const get = async (qs) => (await list.GET(new Request("http://127.0.0.1:3099/api/admin/alimtalk/charges?" + qs))).json();
  let d = await get("q=" + encodeURIComponent("알림톡점검샵"));
  assert.equal(d.rows.length, 3);
  assert.deepEqual(d.rows.map((r) => r.id), [c3.id, c2.id, c1.id], "최신순");
  const paid = d.rows.find((r) => r.id === c1.id);
  assert.equal(paid.totalAmount, 55000);
  assert.equal(paid.vat, 5000);
  assert.equal(paid.credits, 3333);
  assert.ok(paid.pgTid && paid.shopName.startsWith("알림톡점검샵"));
  assert.equal(d.summary.paidCount, 1);
  assert.equal(d.summary.paidTotal, 55000);
  assert.equal(d.summary.failedCount, 1);
  assert.equal(d.summary.pendingCount, 1);
  d = await get("status=FAILED&q=" + encodeURIComponent("알림톡점검샵"));
  assert.deepEqual(d.rows.map((r) => r.id), [c2.id]);
  d = await get("from=" + new Date(Date.now() + 3600_000).toISOString() + "&q=" + encodeURIComponent("알림톡점검샵"));
  assert.equal(d.rows.length, 0, "기간 밖");
  role = "SELLER";
  assert.equal((await list.GET(new Request("http://127.0.0.1:3099/api/admin/alimtalk/charges"))).status, 403, "최고관리자만");
  console.log("✓ 본사 '충전 결제 내역' 목록: 셀러·금액·부가세·결제번호·상태, 상태·기간·검색 거르기, 최고관리자만");
  console.log("알림톡 충전 결제 내역 점검 통과");
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    global.fetch = realFetch;
    const acc = await prisma.alimtalkAccount.findUnique({ where: { sellerId: seller } }).catch(() => null);
    if (acc) {
      await prisma.alimtalkCharge.deleteMany({ where: { accountId: acc.id } }).catch(() => {});
      await prisma.alimtalkAccount.delete({ where: { id: acc.id } }).catch(() => {});
    }
    await prisma.notification.deleteMany({ where: { userId: { in: [seller, admin] } } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { id: seller } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [seller, admin] } } }).catch(() => {});
    await prisma.$disconnect();
  });
