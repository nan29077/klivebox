// 자체 송출 포인트 무제한 유예·미납 처리 점검(2026-12-19)
// 실행: node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/live-points-debt-tests.cjs
// AWS·알림은 프로세스 안에서만 대체하고, 잔액·원장·방송 상태는 실제 로컬 DB로 검사한다(끝나면 임시 데이터 삭제).
require("./klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("../src/generated/prisma");
const prisma = new PrismaClient();
const tag = "ptdebt-" + randomUUID().slice(0, 8);
const solo = tag + "-solo";
const room1 = tag + "-r1";
const room2 = tag + "-r2";
const ids = [solo, room1, room2];

function local(name, contents) {
  const path = require.resolve("../src/lib/" + name);
  require.cache[path] = { id: path, filename: path, loaded: true, exports: contents };
}
let clock = Math.floor((Date.now() - 86400000) / 60000) * 60000;
let usage = { inputSeconds: 0, deliveredSeconds: 0 };
let signal = { live: false, state: "OFFLINE", viewerCount: 0 };
const revoked = [];
const sent = [];
const admin = [];
let partner = null;
local("prisma", { prisma });
local("ivs", {
  isIvsConfigured: () => true,
  getIvsStreamState: async () => signal,
  fetchIvsChannelMetrics: async () => usage,
  revokeSellerIvsStreamKey: async (sellerId) => {
    revoked.push(sellerId);
    await prisma.sellerProfile.update({ where: { id: sellerId }, data: { ivsStreamKey: null } });
  },
  ensureSellerIvsChannel: async (sellerId) => {
    await prisma.sellerProfile.update({ where: { id: sellerId }, data: { ivsStreamKey: "sk_new_" + sellerId } });
  },
});
local("ivsUsage", { getIvsRates: async () => ({ ...require("../src/lib/ivsRatesShared").IVS_RATE_DEFAULTS }) });
local("notifications", {
  createNotificationsForUsers: async (userIds, payload) => { sent.push({ userIds, ...payload }); return userIds.length; },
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
});

const { meterSellerLivePoints, adjustLivePoints, canIssueSellerStreamKey } = require("../src/lib/livePoints");
const { pointStatus, settleAfterLive, listDebts, requestCharge, remindDebt, debtOf } = require("../src/lib/live/pointDebt");
const { readPointAlert } = require("../src/lib/live/pointAlerts");

const balanceOf = async (id) => Number((await prisma.sellerProfile.findUnique({ where: { id } })).livePointBalance);
// 1시간 송출(시청자 0) 포인트 — 기본 단가 기준으로 원장에서 역산
async function meterMinutes(sellerId, minutes, viewers = 0) {
  usage = { inputSeconds: minutes * 60, deliveredSeconds: minutes * 60 * viewers };
  // 커서를 계량 가능한 구간 바로 앞으로 옮긴다(지표 지연 10분 + 1분 구간)
  // 계량 구간이 겹치지 않게 가상 시각을 5분씩 앞으로 옮긴다(1분 구간, 미계량 예상분은 약 11분)
  clock += 5 * 60000;
  await prisma.sellerProfile.update({ where: { id: sellerId }, data: { ivsMeteredUntil: new Date(clock - 11 * 60000 - 60000) } });
  const r = await meterSellerLivePoints(sellerId, { now: new Date(clock) });
  usage = { inputSeconds: 0, deliveredSeconds: 0 };
  return r;
}
async function makeSeller(id, name) {
  await prisma.user.create({ data: { id, email: id + "@klivebox.test", name, role: "SELLER" } });
  await prisma.sellerProfile.create({
    data: {
      id, userId: id, shopName: name, slug: id,
      ivsChannelArn: "arn:qa:" + id, ivsIngestEndpoint: "qa.invalid", ivsStreamKey: "sk_" + id,
      livePointBalance: 0,
    },
  });
}
async function makeLive(sellerId, status) {
  const lid = sellerId + "-" + randomUUID().slice(0, 6);
  return prisma.liveStream.create({
    data: { id: lid, shareCode: lid, sellerId, title: "포인트 점검", platform: "IVS", status, startedAt: new Date() },
  });
}

async function main() {
  const p = await prisma.middleAdminProfile.findFirst({ select: { id: true, userId: true } });
  partner = p;
  for (const id of ids) await makeSeller(id, "포인트점검 " + id.slice(-4));
  if (partner) {
    slots.set(room1, { sellerId: room1, hostType: "PARTNER", hostId: partner.id, slotNo: 1 });
    slots.set(room2, { sellerId: room2, hostType: "PARTNER", hostId: partner.id, slotNo: 2 });
  }

  // 1) 충전 → 시작 가능, 남은 시간 계산
  await adjustLivePoints({ sellerId: solo, amount: 5000, memo: "점검 충전" });
  let st = await pointStatus(solo);
  assert.equal(st.debt, 0);
  assert.ok(st.minutesLeft > 0, "남은 분 계산");
  const perHour = st.perHour;
  assert.ok(perHour > 0);
  assert.equal((await canIssueSellerStreamKey(solo)).ok, true);
  console.log("✓ 충전·남은 방송 가능 시간 계산 (1시간 약 " + perHour + "P, 5,000P면 약 " + st.minutesLeft + "분)");

  // 2) 방송 중(공개 LIVE) 잔액이 바닥나도 끊지 않음 + 30·10·5·0 경고 1번씩 + 1시간분 미납마다 본사 알림
  const live = await makeLive(solo, "LIVE");
  signal = { live: true, state: "LIVE", viewerCount: 0 };
  const perMinute = perHour / 60;
  // 남은 시간을 25분 → 8분 → 3분 → 0분 → 미납으로 만들며 계량
  const steps = [];
  for (const target of [25 + 11, 8 + 11, 3 + 11]) { // 미계량 예상분(약 11분)만큼 더해 둔다
    const bal = await balanceOf(solo);
    const minutes = Math.max(1, Math.round((bal - target * perMinute) / perMinute));
    await meterMinutes(solo, minutes);
    const a = await readPointAlert(solo);
    steps.push(a.warned.slice());
  }
  assert.deepEqual(steps[0], [30]);
  assert.deepEqual(steps[1], [30, 10]);
  assert.deepEqual(steps[2], [30, 10, 5]);
  const lows = sent.filter((n) => /분 남았어요/.test(n.title));
  assert.equal(lows.length, 3, "30·10·5분 경고 각 1번");
  assert.ok(lows.every((n) => /끊기지 않지만/.test(n.message)), "방송 중 문구");
  // 같은 단계에서 다시 계량해도 중복 경고 없음
  await meterMinutes(solo, 0);
  assert.equal(sent.filter((n) => /분 남았어요/.test(n.title)).length, 3);
  // 바닥 + 1시간 30분 사용 → 미납, 키 유지
  await meterMinutes(solo, 90 + 3);
  const after = await balanceOf(solo);
  assert.ok(after < 0, "잔액 마이너스(미납)");
  assert.equal(revoked.includes(solo), false, "공개 방송 중에는 키 회수 안 함");
  assert.ok((await prisma.sellerProfile.findUnique({ where: { id: solo } })).ivsStreamKey, "키 유지");
  assert.ok(sent.some((n) => n.title === "자체 송출 포인트가 모두 사용됐어요"), "0분 알림");
  assert.equal(admin.filter((n) => n.title === "자체 송출 미납 · 방송 중").length, 1, "1시간분 미납 본사 알림 1번");
  await meterMinutes(solo, 65);
  assert.equal(admin.filter((n) => n.title === "자체 송출 미납 · 방송 중").length, 2, "2시간분에서 한 번 더");
  st = await pointStatus(solo);
  assert.ok(st.debt > 0 && st.live && st.debtSince);
  console.log("✓ 방송 중 무제한 유예: 잔액 " + Math.round(after) + "P에서도 키 유지, 30·10·5·0분 경고 1번씩, 1시간분 미납마다 본사 알림");

  // 3) 신호가 잠깐 끊겨도(남은 시간 모름) 경고 단계 유지
  signal = { live: false, state: "OFFLINE", viewerCount: 0 };
  await meterMinutes(solo, 0);
  assert.ok((await readPointAlert(solo)).warned.includes(5));
  assert.equal(revoked.includes(solo), false, "방송 중 신호 끊김에도 회수 안 함");

  // 4) 방송 종료 → 키 회수 + 미납 안내
  await prisma.liveStream.update({ where: { id: live.id }, data: { status: "ENDED", endedAt: new Date() } });
  sent.length = 0;
  assert.equal(await settleAfterLive(live.id), true);
  assert.ok(revoked.includes(solo), "종료 후 키 회수");
  assert.ok(sent.some((n) => /미납/.test(n.title + n.message)), "종료 후 미납 안내");
  console.log("✓ 방송 종료 후 미납 남으면 키 회수·결제 안내");

  // 5) 미납이면 새 방송 시작 불가, 목록·충전 요청
  assert.equal((await canIssueSellerStreamKey(solo)).ok, false);
  const debts = await listDebts();
  const row = debts.find((d) => d.walletId === solo);
  assert.ok(row && row.debt === debtOf(await balanceOf(solo)) && !row.live);
  admin.length = 0;
  await requestCharge(solo, "debt");
  await requestCharge(solo, "debt");
  assert.equal(admin.length, 1, "충전 요청은 10분에 한 번");
  // 2026-12-20 요청은 기록으로 남고, 본사 '충전 요청·결제 내역'으로 연결된다
  assert.equal(await prisma.livePointCharge.count({ where: { sellerId: solo, kind: "REQUEST", status: "REQUESTED" } }), 1, "충전 요청 기록 1건");
  assert.equal(admin[0].linkUrl, "/admin/live-costs?tab=charges");
  console.log("✓ 미납 시 시작 차단, 본사 미납 목록 표시(" + row.debt + "P), 결제 요청 알림(중복 방지)");

  // 6) 충전하면 미납 먼저 빠지고 남는 만큼 잔액, 키 재발급
  const debt = row.debt;
  await adjustLivePoints({ sellerId: solo, amount: debt + 4000, memo: "점검 충전" });
  const bal = await balanceOf(solo);
  assert.ok(bal > 3000 && bal < 4001, "미납 차감 후 남은 잔액");
  assert.equal((await canIssueSellerStreamKey(solo)).ok, true);
  assert.ok((await prisma.sellerProfile.findUnique({ where: { id: solo } })).ivsStreamKey, "충전 후 키 재발급");
  assert.equal((await listDebts()).some((d) => d.walletId === solo), false);
  console.log("✓ 충전 시 미납 먼저 차감, 남은 " + Math.round(bal) + "P로 바로 시작 가능");

  // 7) 방송이 아닌 송출(예열·OBS 켜 둠)은 예전처럼 잔액이 바닥나면 끊음
  signal = { live: true, state: "LIVE", viewerCount: 0 };
  await meterMinutes(solo, Math.ceil(bal / perMinute) + 2);
  assert.ok(revoked.filter((x) => x === solo).length >= 2, "방송 아닌 송출은 차단");
  console.log("✓ 공개 방송이 아닌 신호는 잔액 소진 시 기존처럼 차단");

  // 8) 면제(WAIVE)·수동 차감
  let b = await balanceOf(solo);
  assert.ok(b < 0);
  await adjustLivePoints({ sellerId: solo, amount: Math.round(-b / 2), memo: "[미납 입금 확인] 점검" });
  b = await balanceOf(solo);
  assert.ok(b < 0, "수동 차감 후 남은 미납");
  await adjustLivePoints({ sellerId: solo, amount: -b, memo: "[미납 면제] 점검", waive: true });
  assert.equal(Math.round((await balanceOf(solo)) * 100) / 100, 0);
  const last = await prisma.livePointLedger.findFirst({ where: { sellerId: solo }, orderBy: { createdAt: "desc" } });
  assert.equal(last.type, "WAIVE");
  console.log("✓ 수동 차감·면제(WAIVE 기록) 후 미납 0");

  // 9) 채널 방송실: 지갑(방송실 1) 공유, 대표 계정에도 알림
  if (partner) {
    await adjustLivePoints({ sellerId: room2, amount: 3500, memo: "채널 충전" });
    assert.equal(await balanceOf(room1), 3500, "방송실 2 충전은 방송실 1 지갑으로");
    const l2 = await makeLive(room2, "LIVE");
    signal = { live: true, state: "LIVE", viewerCount: 0 };
    sent.length = 0;
    await meterMinutes(room2, Math.round((3500 - 31 * (perHour / 60)) / (perHour / 60)));
    const warn = sent.find((n) => /분 남았어요/.test(n.title));
    assert.ok(warn, "채널 경고");
    const users = sent.filter((n) => /분 남았어요/.test(n.title)).flatMap((n) => n.userIds);
    assert.ok(users.includes(room2) && users.includes(partner.userId), "셀러 + 파트너 대표");
    assert.ok(sent.some((n) => n.linkUrl === "/middle/live"));
    await meterMinutes(room2, 60);
    assert.ok((await balanceOf(room1)) < 0 && !revoked.includes(room2));
    const cs = await pointStatus(room2);
    assert.ok(cs.debt > 0 && cs.live);
    await prisma.liveStream.update({ where: { id: l2.id }, data: { status: "ENDED", endedAt: new Date() } });
    assert.equal(await settleAfterLive(l2.id), true);
    assert.ok(revoked.includes(room2));
    const dr = (await listDebts()).find((d) => d.walletId === room1);
    assert.ok(dr && dr.name.startsWith("[파트너]"), "채널은 방송실 1 지갑으로 목록");
    sent.length = 0;
    assert.equal(await remindDebt(room1), dr.debt);
    assert.ok(sent.flatMap((n) => n.userIds).includes(partner.userId), "독촉 알림은 대표에게도");
    console.log("✓ 채널 방송실: 지갑 공유, 파트너 대표에게도 경고, 종료 후 회수, 미납 목록은 [파트너] 채널로");
  } else console.log("- 파트너 데이터가 없어 채널 점검은 건너뜀");
  console.log("자체 송출 포인트 유예·미납 점검 통과");
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    await prisma.livePointCharge.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.livePointLedger.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.liveStream.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.setting.deleteMany({ where: { key: { in: ids.map((i) => "livePoints.alert." + i) } } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    await prisma.$disconnect();
  });
