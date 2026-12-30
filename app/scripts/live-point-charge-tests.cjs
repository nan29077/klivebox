// 자체 송출 포인트 충전 기록·카드 충전 점검(2026-12-20)
// 실행: node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/live-point-charge-tests.cjs
// 시드페이 승인 서버·AWS·알림은 프로세스 안에서만 대체하고, 잔액·원장·충전 기록은 실제 로컬 DB로 검사한다(끝나면 임시 데이터 삭제).
require("./klivebox-sim-guard.cjs");
require("./mall-tests/react-cache-for-sim.cjs");
// 결제 서명 검증을 실제 코드로 돌리기 위한 점검용 가맹점 값(이 프로세스 안에서만)
process.env.SEEDPAY_MID = "testmid001";
process.env.SEEDPAY_MERCHANT_KEY = "test-merchant-key";
process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3099";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("../src/generated/prisma");
const prisma = new PrismaClient();
const tag = "ptchg-" + randomUUID().slice(0, 8);
const solo = tag + "-solo";
const room1 = tag + "-r1";
const room2 = tag + "-r2";
const host = tag + "-host";
const ids = [solo, room1, room2];
const userIds = [...ids, host];

function local(name, contents) {
  const path = require.resolve("../src/lib/" + name);
  require.cache[path] = { id: path, filename: path, loaded: true, exports: contents };
}
const sent = [];
const admin = [];
local("prisma", { prisma });
local("ivs", {
  isIvsConfigured: () => false,
  getIvsStreamState: async () => ({ live: false }),
  fetchIvsChannelMetrics: async () => ({ inputSeconds: 0, deliveredSeconds: 0 }),
  revokeSellerIvsStreamKey: async () => {},
  ensureSellerIvsChannel: async () => {},
});
local("ivsUsage", { getIvsRates: async () => ({ ...require("../src/lib/ivsRatesShared").IVS_RATE_DEFAULTS }) });
local("notifications", {
  createNotificationsForUsers: async (u, payload) => { sent.push({ userIds: u, ...payload }); return u.length; },
  notifyAdmins: async (payload) => { admin.push(payload); return 1; },
});
const slots = new Map();
local("liveChannel", {
  HOST_LABEL: { PARTNER: "파트너", AGENCY: "에이전시" },
  slotOf: async (sellerId) => slots.get(sellerId) ?? null,
  walletSellerId: async (sellerId) => {
    const s = slots.get(sellerId);
    if (!s || s.slotNo === 1) return sellerId;
    return [...slots.values()].find((x) => x.hostId === s.hostId && x.slotNo === 1)?.sellerId ?? sellerId;
  },
  walletMembers: async (walletId) => {
    const s = slots.get(walletId);
    return s ? [...slots.values()].filter((x) => x.hostId === s.hostId).map((x) => x.sellerId) : [walletId];
  },
  liveChannelReady: async () => true,
  requireHost: async () => null,
});
// 파트너 대표 계정 조회만 대체(실제 파트너 표를 건드리지 않는다)
local("live/pointRecipients", {
  hostUserIds: async () => [host],
  pointRecipients: async (sellerId) => {
    const out = [{ userId: sellerId, link: "/seller/live" }];
    if (slots.get(sellerId)) out.push({ userId: host, link: "/middle/live" });
    return out;
  },
  notifyPointRecipients: async (sellerId, title, message, eventKey) => {
    const out = [sellerId];
    if (slots.get(sellerId)) out.push(host);
    sent.push({ userIds: out, title, message, eventKey });
  },
});

const { adjustLivePoints } = require("../src/lib/livePoints");
const { requestCharge } = require("../src/lib/live/pointDebt");
const pc = require("../src/lib/live/pointCharge");
const seedpay = require("../src/lib/seedpay");

const balanceOf = async (id) => Number((await prisma.sellerProfile.findUnique({ where: { id }, select: { livePointBalance: true } })).livePointBalance);
const payer = (sellerId, walletId = sellerId, userId = sellerId) => ({ userId, sellerId, walletId, host: false, role: "SELLER" });

// 시드페이 콜백 form 을 실제 서명 규칙대로 만든다
function seedpayForm(charge, over = {}) {
  const ediDate = seedpay.getEdiDate();
  const tid = over.tid || "T" + randomUUID().replace(/-/g, "").slice(0, 20);
  const amount = String(over.amount ?? charge.totalAmount);
  const ordNo = charge.id.replace(/[^A-Za-z0-9]/g, "");
  const f = new FormData();
  const fields = {
    resultCd: "0000", resultMsg: "인증 성공", nonce: "n1", tid, mid: "testmid001", ordNo, amount, ediDate,
    payData: "pd", signData: seedpay.buildSignVerifyHash(tid, "testmid001", ediDate, amount, ordNo),
    approvalUrl: "https://devpay.seedpayments.co.kr/payment/v1/approval", netCancelUrl: "https://devpay.seedpayments.co.kr/payment/v1/netcancel",
    mbsReserved: charge.id, ...over,
  };
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  return { form: f, tid, amount };
}
let approvalReply = null;
let netCancels = 0;
const realFetch = global.fetch;
global.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("seedpayments.co.kr") && u.includes("netcancel")) { netCancels++; return new Response(JSON.stringify({ resultCd: "2001" }), { status: 200 }); }
  if (u.includes("seedpayments.co.kr")) {
    if (approvalReply instanceof Error) throw approvalReply;
    const body = new URLSearchParams(String(init.body));
    return new Response(JSON.stringify({ resultCd: "3001", resultMsg: "승인 성공", tid: body.get("tid"), goodsAmt: body.get("goodsAmt"), mid: body.get("mid"), ...(approvalReply || {}) }), { status: 200 });
  }
  return realFetch(url, init);
};
const resultRoute = require("../src/app/api/live-points/charge/result/route");
const callResult = async (form) => {
  const res = await resultRoute.POST(new Request("http://127.0.0.1:3099/api/live-points/charge/result", { method: "POST", body: form }));
  const html = await res.text();
  return /var target = "([^"]+)"/.exec(html)?.[1] ?? "";
};

async function main() {
  for (const id of userIds) {
    await prisma.user.create({ data: { id, email: id + "@sim.local", name: id, role: id === host ? "MIDDLE_ADMIN" : "SELLER", isActive: true } });
  }
  for (const id of ids) {
    await prisma.sellerProfile.create({ data: { id, userId: id, shopName: "점검 " + id.slice(-4), slug: id, isApproved: true, livePointBalance: 0 } });
  }

  // 0) 금액 규칙
  assert.deepEqual(pc.cardQuote(50000), { amount: 50000, vat: 5000, totalAmount: 55000, points: 50000 });
  assert.equal(pc.validCardAmount(10000), true);
  assert.equal(pc.validCardAmount(9000), false, "최소 1만 원");
  assert.equal(pc.validCardAmount(10500), false, "1,000원 단위");
  assert.equal(pc.validCardAmount(10_001_000), false, "최대 1천만 원");
  assert.equal(pc.safeReturnPath("/seller/live?tab=ivs&pointCharge=fail&msg=x"), "/seller/live?tab=ivs");
  assert.equal(pc.safeReturnPath("/agency?tab=live"), "/agency?tab=live");
  assert.equal(pc.safeReturnPath("//evil.com/seller"), null);
  assert.equal(pc.safeReturnPath("https://evil.com/seller"), null);
  assert.equal(pc.safeReturnPath("/admin/live-costs"), null);
  assert.equal(pc.safeReturnPath("/seller\\..\\x"), null);
  console.log("✓ 금액 규칙(1P=1원·부가세 10%·1만~1천만 원·1,000원 단위)과 돌아갈 주소 제한");

  // 1) 충전 요청 기록 → 본사 지급하면 자동으로 지급 완료
  admin.length = 0;
  let r = await requestCharge(solo, "charge", solo);
  assert.equal(r.again, false);
  r = await requestCharge(solo, "charge", solo);
  assert.equal(r.again, true, "10분 안 중복 요청은 새로 만들지 않음");
  assert.equal(admin.length, 1);
  assert.equal(admin[0].linkUrl, "/admin/live-costs?tab=charges");
  assert.match(admin[0].message, /잔액 0P/);
  const req1 = await prisma.livePointCharge.findFirst({ where: { sellerId: solo, kind: "REQUEST" } });
  assert.equal(req1.status, "REQUESTED");
  assert.equal(req1.requestedById, solo);
  const g = await adjustLivePoints({ sellerId: solo, amount: 30000, memo: "[충전 요청] 입금 확인 30,000원", adminId: host });
  const req1b = await prisma.livePointCharge.findUnique({ where: { id: req1.id } });
  assert.equal(req1b.status, "DONE");
  assert.equal(req1b.ledgerId, g.ledgerId);
  assert.equal(req1b.handledById, host);
  console.log("✓ 충전 요청 기록·본사 알림(10분 중복 방지) → 본사 지급 시 자동 '지급 완료'");

  // 2) 요청을 지급 없이 닫기
  await prisma.livePointCharge.updateMany({ where: { sellerId: solo }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
  await requestCharge(solo, "debt", solo);
  const req2 = await prisma.livePointCharge.findFirst({ where: { sellerId: solo, kind: "REQUEST", status: "REQUESTED" } });
  assert.equal(req2.reason, "debt");
  assert.equal(await pc.cancelChargeRequest(req2.id, host, "중복 요청"), true);
  assert.equal(await pc.cancelChargeRequest(req2.id, host, "다시"), false, "이미 닫힌 요청");
  assert.equal((await prisma.livePointCharge.findUnique({ where: { id: req2.id } })).status, "CANCELED");
  console.log("✓ 지급 없이 요청 닫기(이유 기록, 두 번 닫히지 않음)");

  // 3) 카드 결제 — 미납이 있으면 먼저 빠지고, 본사·셀러 알림
  await adjustLivePoints({ sellerId: solo, amount: -35000, memo: "점검 미납 만들기" });
  assert.equal(await balanceOf(solo), -5000);
  const c1 = await pc.prepareCardCharge(payer(solo), 50000, "/seller/live");
  assert.equal(c1.status, "PENDING");
  assert.equal(c1.totalAmount, 55000);
  assert.equal(c1.balanceAtRequest, -5000);
  assert.equal(await balanceOf(solo), -5000, "결제 전에는 포인트 그대로");
  admin.length = 0; sent.length = 0;
  approvalReply = { resultCd: "0000" };
  const f1 = seedpayForm(c1);
  let target = await callResult(f1.form);
  assert.equal(target, "http://127.0.0.1:3099/seller/live?pointCharge=success&points=50000");
  const c1b = await prisma.livePointCharge.findUnique({ where: { id: c1.id } });
  assert.equal(c1b.status, "PAID");
  assert.equal(c1b.pgTid, f1.tid);
  assert.ok(c1b.ledgerId);
  assert.equal(await balanceOf(solo), 45000, "미납 5,000P 먼저 빠지고 45,000P");
  const led = await prisma.livePointLedger.findUnique({ where: { id: c1b.ledgerId } });
  assert.equal(led.type, "GRANT");
  assert.match(led.memo, /\[카드 결제\] 55,000원\(부가세 5,000원 포함\)/);
  assert.equal(admin.length, 1);
  assert.match(admin[0].message, /55,000원 결제\(부가세 5,000원 포함\) · 50,000P 충전 · 잔액 45,000P/);
  assert.equal(admin[0].linkUrl, "/admin/live-costs?tab=charges");
  assert.ok(sent.some((n) => n.userIds.includes(solo) && /충전 완료/.test(n.title)), "셀러 알림");
  console.log("✓ 카드 결제 승인 → PAID·결제번호·원장 연결, 미납 먼저 차감, 본사·셀러 종 알림");

  // 4) 같은 결제 결과가 두 번 와도 한 번만
  target = await callResult(seedpayForm(c1, { tid: f1.tid }).form);
  assert.match(target, /pointCharge=success/);
  assert.equal(await pc.completeCardCharge(c1.id, f1.tid).then((x) => x.credited), false);
  assert.equal(await balanceOf(solo), 45000, "중복 지급 없음");
  assert.equal(await prisma.livePointLedger.count({ where: { sellerId: solo, memo: { contains: "카드 결제" } } }), 1);
  assert.equal(admin.length, 1, "알림도 한 번");
  console.log("✓ 중복 콜백·중복 처리에도 포인트·알림 1회");

  // 5) 실패 경로 — 인증 실패, 금액 위조, 서명 위조, 승인 거절, 승인 오류(망취소)
  const c2 = await pc.prepareCardCharge(payer(solo), 10000, "/seller/live?tab=ivs");
  target = await callResult(seedpayForm(c2, { resultCd: "9999", resultMsg: "사용자 취소" }).form);
  assert.match(target, /\/seller\/live\?tab=ivs&pointCharge=fail&msg=/);
  let c2b = await prisma.livePointCharge.findUnique({ where: { id: c2.id } });
  assert.equal(c2b.status, "FAILED");
  assert.match(c2b.failReason, /사용자 취소/);
  const c3 = await pc.prepareCardCharge(payer(solo), 10000, null);
  const f3 = seedpayForm(c3, { amount: 100 });
  target = await callResult(f3.form);
  assert.match(target, /\/seller\/live\?pointCharge=fail/);
  assert.match((await prisma.livePointCharge.findUnique({ where: { id: c3.id } })).failReason, /금액 불일치/);
  const c4 = await pc.prepareCardCharge(payer(solo), 10000, null);
  const f4 = seedpayForm(c4);
  f4.form.set("signData", "0".repeat(64));
  await callResult(f4.form);
  assert.match((await prisma.livePointCharge.findUnique({ where: { id: c4.id } })).failReason, /인증 정보 불일치/);
  const c5 = await pc.prepareCardCharge(payer(solo), 10000, null);
  approvalReply = { resultCd: "4100", resultMsg: "한도 초과" };
  await callResult(seedpayForm(c5).form);
  assert.match((await prisma.livePointCharge.findUnique({ where: { id: c5.id } })).failReason, /한도 초과/);
  const c6 = await pc.prepareCardCharge(payer(solo), 10000, null);
  approvalReply = new Error("timeout");
  await callResult(seedpayForm(c6).form);
  assert.equal(netCancels, 1, "승인 오류면 망취소");
  assert.match((await prisma.livePointCharge.findUnique({ where: { id: c6.id } })).failReason, /승인 요청 오류/);
  assert.equal(await balanceOf(solo), 45000, "실패 건은 포인트 변화 없음");
  // 실패로 적힌 건이라도 나중에 승인이 확인되면 포인트를 넣는다
  approvalReply = { resultCd: "0000" };
  await callResult(seedpayForm(c2).form);
  c2b = await prisma.livePointCharge.findUnique({ where: { id: c2.id } });
  assert.equal(c2b.status, "PAID");
  assert.equal(c2b.failReason, null);
  assert.equal(await balanceOf(solo), 55000);
  // 결제 완료 건은 실패로 덮이지 않는다
  await pc.failCardCharge(c2.id, "늦은 실패");
  assert.equal((await prisma.livePointCharge.findUnique({ where: { id: c2.id } })).status, "PAID");
  console.log("✓ 실패 5가지(인증 실패·금액·서명 위조·승인 거절·승인 오류+망취소) 기록, 나중 승인은 반영, 완료 건 보호");

  // 6) 채널 방송실 — 방송실 2에서 결제해도 방송실 1 지갑으로, 대표에게도 알림
  slots.set(room1, { hostType: "PARTNER", hostId: host, slotNo: 1, sellerId: room1 });
  slots.set(room2, { hostType: "PARTNER", hostId: host, slotNo: 2, sellerId: room2 });
  await requestCharge(room2, "charge", room2);
  const reqRoom = await prisma.livePointCharge.findFirst({ where: { requestedSellerId: room2, kind: "REQUEST" } });
  assert.equal(reqRoom.sellerId, room1, "요청도 지갑 기준");
  const c7 = await pc.prepareCardCharge(payer(room2, room1, host), 20000, "/middle/live");
  sent.length = 0;
  target = await callResult(seedpayForm(c7).form);
  assert.equal(target, "http://127.0.0.1:3099/middle/live?pointCharge=success&points=20000");
  assert.equal(await balanceOf(room1), 20000);
  assert.equal(await balanceOf(room2), 0);
  assert.ok(sent.some((n) => n.userIds.includes(host)), "파트너 대표에게도 충전 완료 알림");
  assert.equal((await prisma.livePointCharge.findUnique({ where: { id: reqRoom.id } })).status, "DONE", "카드 충전으로도 대기 요청이 닫힘");
  console.log("✓ 채널 방송실: 요청·카드 충전 모두 방송실 1 지갑, 대표 알림, 대기 요청 자동 완료");

  // 7) 본사 목록 — 요청·카드·본사 지급을 한 목록으로, 카드 원장 줄은 겹치지 않게
  const start = new Date(Date.now() - 3600_000);
  const end = new Date(Date.now() + 3600_000);
  const { rows, summary } = await pc.listCharges(start, end);
  const mine = rows.filter((x) => ids.includes(x.walletId));
  const cards = mine.filter((x) => x.source === "CARD");
  assert.equal(cards.length, 7);
  assert.equal(cards.filter((x) => x.status === "PAID").length, 3);
  assert.ok(cards.every((x) => x.name.startsWith("점검") || x.name.startsWith("[파트너]")), "계정 이름: " + cards.map((x) => x.name).join(","));
  const grants = mine.filter((x) => x.source === "GRANT");
  assert.equal(grants.length, 1, "본사 지급 1건(카드 원장 줄은 빠짐)");
  assert.equal(grants[0].points, 30000);
  assert.equal(grants[0].handlerName, host);
  assert.ok(mine.filter((x) => x.source === "REQUEST").length === 3, "요청 3건(중복 요청은 1건으로)");
  assert.ok(mine.find((x) => x.id === req1.id && x.requesterName === solo));
  assert.ok(summary.cardPaidCount >= 3 && summary.cardPaidTotal >= 55000 + 11000 + 22000 && summary.failedCount >= 4);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].createdAt >= rows[i].createdAt, "최신순");
  console.log(`✓ 본사 '충전 요청·결제 내역' 목록(요청 ${mine.filter((x) => x.source === "REQUEST").length}·카드 ${cards.length}·지급 ${grants.length}), 합계·최신순`);

  console.log("자체 송출 포인트 충전 기록·카드 충전 점검 통과");
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    global.fetch = realFetch;
    await prisma.livePointCharge.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.livePointLedger.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    await prisma.$disconnect();
  });
