// 스트림 키 바뀜 안내 점검(2026-12-20)
//  - 셀러가 [스트림 키 재발급]을 직접 눌러도 셀러·채널 대표에게 알림
//  - 충전 후 새 키 발급도 '키 바뀜'으로 기록
//  - 키가 바뀐 뒤 새 자체 송출 라이브를 만들면 알림 + 응답에 keyChanged
//  - 새 키로 송출 신호(Stream Start)·방송 시작 때 안내 끝
// 실행: node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/live-tests/stream-key-change-sim.cjs
// AWS·알림·채널은 프로세스 안에서만 대체하고 키·설정은 실제 로컬 DB로 검사한다(끝나면 임시 데이터 삭제).
require("../klivebox-sim-guard.cjs");
process.env.AWS_ACCESS_KEY_ID ||= "qa";
process.env.AWS_SECRET_ACCESS_KEY ||= "qa";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("../../src/generated/prisma");
const prisma = new PrismaClient();
const tag = "skchg-" + randomUUID().slice(0, 8);
const solo = tag + "-solo";
const room2 = tag + "-r2";
const ids = [solo, room2];

function local(name, contents) {
  const path = require.resolve("../../src/lib/" + name);
  require.cache[path] = { id: path, filename: path, loaded: true, exports: contents };
}
// AWS IVS 호출 대체: 키 삭제·발급만 흉내
const sdk = require("@aws-sdk/client-ivs");
let keyNo = 0;
const awsCalls = [];
sdk.IvsClient.prototype.send = async function (cmd) {
  const name = cmd.constructor.name;
  awsCalls.push(name);
  if (name === "GetChannelCommand") return { channel: { ingestEndpoint: "qa.invalid", playbackUrl: "https://play.qa/x.m3u8" } };
  if (name === "CreateStreamKeyCommand") { keyNo++; return { streamKey: { value: "sk_live_new_" + keyNo, arn: "arn:key:" + keyNo } }; }
  return {};
};
const sent = [];
local("notifications", {
  createNotificationsForUsers: async (userIds, payload) => { sent.push({ userIds, ...payload }); return userIds.length; },
  notifyAdmins: async () => 1,
});
let partner = null;
const slots = new Map();
local("liveChannel", {
  HOST_LABEL: { PARTNER: "파트너", AGENCY: "에이전시" },
  slotOf: async (sellerId) => slots.get(sellerId) ?? null,
  walletSellerId: async (sellerId) => sellerId,
  walletMembers: async (w) => [w],
});

const { rotateSellerIvsStreamKey, ensureSellerIvsChannel, revokeSellerIvsStreamKey } = require("../../src/lib/ivs");
const { readPointAlert, pendingKeyChange, alertKeyChangedOnCreate, clearKeyChange, alertKeyRevokedForPoints, dismissNewKeyNotice } = require("../../src/lib/live/pointAlerts");

async function makeSeller(id, name) {
  await prisma.user.create({ data: { id, email: id + "@klivebox.test", name, role: "SELLER" } });
  await prisma.sellerProfile.create({
    data: { id, userId: id, shopName: name, slug: id, ivsChannelArn: "arn:qa:" + id, ivsIngestEndpoint: "qa.invalid", ivsPlaybackUrl: "https://play.qa/" + id, ivsStreamKey: "sk_old_" + id, ivsStreamKeyArn: "arn:key:old", livePointBalance: 10000 },
  });
}
let pass = 0;
const ok = (m) => { pass++; console.log("✓ " + m); };

async function main() {
  partner = await prisma.middleAdminProfile.findFirst({ select: { id: true, userId: true } });
  for (const id of ids) await makeSeller(id, "키점검 " + id.slice(-4));
  if (partner) slots.set(room2, { sellerId: room2, hostType: "PARTNER", hostId: partner.id, slotNo: 2 });
  const live = await prisma.liveStream.create({ data: { id: tag + "-l1", shareCode: tag + "-l1", sellerId: room2, title: "예정 방송", platform: "IVS", status: "SCHEDULED", streamKey: "sk_old_" + room2 } });

  // 1) 직접 재발급 → 새 키 + 셀러·채널 대표 알림 + 키 바뀜 기록 + 예정 방송 키 맞춤
  assert.equal(await pendingKeyChange(room2), null);
  const ch = await rotateSellerIvsStreamKey(room2);
  assert.match(ch.streamKey, /^sk_live_new_/);
  assert.ok(awsCalls.includes("DeleteStreamKeyCommand"), "예전 키 삭제");
  const notes = sent.filter((n) => n.title === "스트림 키가 새로 발급됐어요");
  const users = notes.flatMap((n) => n.userIds);
  assert.ok(users.includes(room2), "방송실 셀러 알림");
  if (partner) assert.ok(users.includes(partner.userId), "채널 대표 알림");
  assert.ok(notes.every((n) => /OBS·PRISM/.test(n.message) && /K-LIVE 앱은 새 키를 자동으로/.test(n.message)), "문구");
  const a = await readPointAlert(room2);
  assert.ok(a.newKeyAt && a.keyChangedAt, "방송실 안내·키 바뀜 기록");
  assert.equal((await prisma.liveStream.findUnique({ where: { id: live.id } })).streamKey, ch.streamKey, "예정 방송 키도 새 키");
  ok("직접 재발급: 새 키 발급, 셀러" + (partner ? "·채널 대표" : "") + " 알림, 예정 방송 키 맞춤");

  // 2) 방송실 안내 [확인]을 눌러도 '키 바뀜'은 새 키로 방송할 때까지 남는다
  await dismissNewKeyNotice(room2);
  const b = await readPointAlert(room2);
  assert.equal(b.newKeyAt, null);
  assert.ok(await pendingKeyChange(room2));
  ok("방송실 안내 확인 후에도 새 라이브 생성 때 안내는 유지");

  // 3) 새 라이브 생성 알림(같은 방송 중복 없음 — eventKey)
  sent.length = 0;
  await alertKeyChangedOnCreate(room2, live.id, "봄 특가");
  const c = sent.filter((n) => /스트림 키가 바뀌었어요/.test(n.title));
  assert.ok(c.length >= 1 && c.flatMap((n) => n.userIds).includes(room2));
  if (partner) assert.ok(c.flatMap((n) => n.userIds).includes(partner.userId));
  assert.ok(c.every((n) => n.eventKey.startsWith("stream-key-on-create-" + live.id)), "방송별 1번");
  assert.ok(/봄 특가/.test(c[0].message));
  ok("키 바뀐 뒤 새 라이브 생성 알림(셀러·채널 대표)");

  // 4) 새 키로 방송 → 안내 끝
  await clearKeyChange(room2);
  assert.equal(await pendingKeyChange(room2), null);
  ok("새 키로 방송하면 안내 끝");

  // 5) 포인트 회수 → 충전 후 새 키: 기존 '새 키 발급' 알림 + 키 바뀜 기록(직접 재발급 알림은 따로 안 감)
  await revokeSellerIvsStreamKey(solo);
  await alertKeyRevokedForPoints(solo, 0);
  sent.length = 0;
  await ensureSellerIvsChannel(solo);
  assert.ok(sent.some((n) => n.title === "새 스트림 키가 발급됐어요"));
  assert.ok(!sent.some((n) => n.title === "스트림 키가 새로 발급됐어요"));
  assert.ok(await pendingKeyChange(solo), "충전 후 새 키도 키 바뀜");
  // 키가 그대로면(평소 조회·생성) 알림 없음
  sent.length = 0;
  await ensureSellerIvsChannel(solo);
  assert.equal(sent.length, 0);
  ok("충전 후 새 키 발급도 키 바뀜으로 기록, 평소에는 알림 없음");

  console.log(`\n${pass}개 통과`);
}

main()
  .catch((e) => { console.error("✗", e); process.exitCode = 1; })
  .finally(async () => {
    await prisma.setting.deleteMany({ where: { key: { in: ids.map((i) => "livePoints.alert." + i) } } }).catch(() => {});
    await prisma.liveStream.deleteMany({ where: { sellerId: { in: ids } } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
    await prisma.$disconnect();
  });
