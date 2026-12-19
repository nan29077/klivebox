require("./klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("../src/generated/prisma");
const prisma = new PrismaClient();
const id = "klivetest-" + randomUUID();
const actor = { sellerId: id, deviceId: "phone1" };
const other = { ...actor, deviceId: "phone2" };
const liveId = id;
const offline = { live: false, state: "OFFLINE" };
const signal = (streamId) => ({
  live: true,
  state: "LIVE",
  streamId,
  health: "HEALTHY",
  startTime: new Date().toISOString(),
});
let state = offline,
  allow = true,
  starts = 0,
  ends = 0;
// 프로세스 안에서만 AWS와 알림을 대체한다. 잠금, 방송 소유권, 방송 상태 전이는 실제 로컬 DB로 검사한다.
function local(name, contents) {
  const path = require.resolve("../src/lib/" + name);
  require.cache[path] = {
    id: path,
    filename: path,
    loaded: true,
    exports: contents,
  };
}
local("prisma", { prisma });
const { rotateSellerIvsStreamKey } = require("../src/lib/ivs");
const { AppStreamBusy, hasActiveLease } = require("../src/lib/klive/active");
local("ivs", {
  getIvsStreamState: async () => state,
  isIvsConfigured: () => true,
});
local("livePoints", { canIssueSellerStreamKey: async () => ({ ok: allow }) });
local("liveChannel", { startLiveProblem: async () => null });
local("liveNotify", {
  notifyLiveStartToFollowers: async () => {
    starts++;
  },
});
local("notifications", { createLiveStartNotifications: async () => {} });
local("simulcast", {
  startSimulcast: async () => {},
  stopSimulcast: async () => {
    ends++;
  },
});
local("live/productEvents", {
  notifyLiveProducts: () => {},
  clearChatEffects: () => {},
});
local("live/roomEffectServer", { clearRoomEffect: () => {} });
local("ivsUsage", { collectLiveUsage: async () => {} });
local("liveViewers", { clearLiveViewers: () => {} });
local("auth", {});
local("settings", {});
local("kliveboxGuard", {});
const { takeControl, confirm, finish } = require("../src/lib/klive/lease");
const { acknowledge } = require("../src/lib/klive/project");
async function main() {
  await prisma.user.create({
    data: {
      id,
      email: id + "@klivebox.test",
      name: "임시 송출 점검",
      role: "SELLER",
    },
  });
  try {
    await prisma.sellerProfile.create({
      data: {
        id,
        userId: id,
        slug: id,
        shopName: id,
        ivsChannelArn: id,
        ivsIngestEndpoint: "qa.invalid",
        ivsStreamKey: id,
      },
    });
    await prisma.liveStream.create({
      data: {
        id,
        sellerId: id,
        shareCode: randomUUID().slice(0, 10),
        title: id,
        platform: "IVS",
        status: "SCHEDULED",
      },
    });
    const status = async () =>
      (await prisma.liveStream.findUniqueOrThrow({ where: { id } })).status;
    state = signal("external");
    await assert.rejects(takeControl(actor, { liveId }), { status: 409 });
    allow = false;
    state = offline;
    await assert.rejects(takeControl(actor, { liveId }), { status: 402 });
    allow = true;
    const result = await Promise.allSettled(
      [actor, other].map((a) => takeControl(a, { liveId })),
    );
    assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
    const i = result.findIndex((r) => r.status === "fulfilled");
    const owner = [actor, other][i],
      second = [other, actor][i];
    assert.equal(result[i].value.endpoint, "rtmps://qa.invalid/app");
    const first = { nonce: result[i].value.nonce, liveId };
    assert.equal(await hasActiveLease(prisma, id), true);
    await assert.rejects(rotateSellerIvsStreamKey(id), AppStreamBusy);
    await assert.rejects(confirm(owner, first), { status: 425 });
    assert.equal(await status(), "SCHEDULED");
    assert.equal((await prisma.sellerProfile.findUniqueOrThrow({where:{id}})).selfStreamEnabledAt,null);
    state = signal("alpha");
    await assert.rejects(confirm(second, first), { status: 409 });
    await confirm(owner, first);
    await confirm(owner, first);
    assert.equal(starts, 1);
    assert.equal(await status(), "LIVE");
    await assert.rejects(rotateSellerIvsStreamKey(id), AppStreamBusy);
    await acknowledge(owner, { ...first, revision: 0 });
    await assert.rejects(finish(second, first), { status: 409 });
    await assert.rejects(takeControl(owner, { ...first, action: "resume" }), {
      status: 409,
    });
    state = offline;
    const resume = await takeControl(owner, { ...first, action: "resume" });
    const secondSignal = { liveId, nonce: resume.nonce };
    await assert.rejects(finish(owner, first), { status: 409 });
    state = signal("beta");
    await confirm(owner, secondSignal);
    assert.equal(starts, 1);
    await finish(owner, secondSignal);
    assert.equal(await status(), "ENDED");
    assert.equal(ends, 1);
    assert.equal(await hasActiveLease(prisma, id), false);
    console.log("앱 준비·송출 중 수동 키 재발급 차단 및 종료 후 해제 통과");
    await assert.rejects(finish(owner, secondSignal), { status: 409 });
    console.log(
      "모의 IVS 신호, 기기 경합, 미수신 비공개, 잔액 부족, 재연결, 종료, 중복 알림 방지 통과",
    );
  } finally {
    await prisma.studioLease.deleteMany({ where: { sellerId: id, liveId } });
    await prisma.ivsStreamBinding.deleteMany({
      where: { sellerId: id, liveStreamId: liveId },
    });
    await prisma.liveStream.deleteMany({ where: { id, sellerId: id } });
    await prisma.sellerProfile.deleteMany({ where: { id, userId: id } });
    await prisma.user.deleteMany({
      where: { id, email: id + "@klivebox.test" },
    });
  }
}
main()
  .catch((e) => {
    console.error(e.message, e.stack?.split("\n").slice(-4));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
