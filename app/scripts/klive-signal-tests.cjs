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
local("liveChannel", {
  startLiveProblem: async () => null,
  walletSellerId: async (sellerId) => sellerId,
});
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
local("ivsUsage", {
  collectLiveUsage: async () => ({ ok: true }),
  recordingPlaybackUrl: (prefix) =>
    "https://qa.invalid/" + prefix + "/index.m3u8",
});
local("liveViewers", { clearLiveViewers: () => {} });
local("auth", {});
local("settings", {});
local("kliveboxGuard", {});
const { takeControl, confirm, finish } = require("../src/lib/klive/lease");
const {
  acknowledge,
  purchaseOutput,
  saveProject,
} = require("../src/lib/klive/project");
const { blankScene } = require("../src/lib/klive/model");
const { POST: receiveEvent } = require("../src/app/api/live/ivs-events/route");
// 이 테스트 프로세스 안에서만 쓰는 이벤트 수신 키다.
const secret = randomUUID();
process.env.IVS_WEBHOOK_SECRET = secret;
async function event(streamId, name, prefix) {
  const recording = name === "Recording End";
  const response = await receiveEvent(
    new Request("http://127.0.0.1:3099/api/live/ivs-events", {
      method: "POST",
      headers: {
        "x-ivs-webhook-secret": secret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        "detail-type": recording
          ? "IVS Recording State Change"
          : "IVS Stream State Change",
        resources: [id],
        detail: {
          stream_id: streamId,
          ...(recording
            ? { recording_status: name, recording_s3_key_prefix: prefix }
            : { event_name: name }),
        },
      }),
    }),
  );
  return { status: response.status, ...(await response.json()) };
}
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
        // 키 발급 제한은 allow로 검증한다. 종료 처리는 미납이 없는 개인 지갑을 사용한다.
        livePointBalance: 1000,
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
    state = null;
    await assert.rejects(takeControl(actor, { liveId }), { status: 503 });
    state = { live: false, state: null };
    await assert.rejects(takeControl(actor, { liveId }), { status: 409 });
    assert.equal(await hasActiveLease(prisma, id), false);
    state = signal("external");
    await assert.rejects(takeControl(actor, { liveId }), { status: 409 });
    allow = false;
    state = offline;
    await assert.rejects(takeControl(actor, { liveId }), { status: 402 });
    allow = true;
    // 웹에서 먼저 공개했을 때는 기존 시작 시각·알림을 유지하고 실제 신호를 확인한 기기만 종료할 수 있다.
    const webStart = new Date(Date.now() - 60000);
    await prisma.liveStream.update({ where: { id }, data: { status: "LIVE", startedAt: webStart } });
    state = signal("external");
    await assert.rejects(takeControl(actor, { liveId }), { status: 409 });
    state = offline;
    const pending = await takeControl(actor, { liveId });
    await finish(actor, { liveId, nonce: pending.nonce });
    assert.equal(await status(), "LIVE");
    const web = await takeControl(actor, { liveId });
    await assert.rejects(takeControl(other, { liveId }), { status: 409 });
    state = signal("web-start");
    await event("web-start", "Stream Start");
    const receipt = { liveId, nonce: web.nonce };
    await confirm(actor, receipt);
    await confirm(actor, receipt);
    const joined = await prisma.liveStream.findUniqueOrThrow({ where: { id } });
    assert.equal(joined.startedAt.getTime(), webStart.getTime());
    assert.equal(joined.ivsStreamId, "web-start");
    assert.equal(starts, 0);
    await finish(actor, receipt);
    assert.equal(await status(), "ENDED");
    assert.equal(ends, 1);
    ends = 0;
    state = offline;
    await prisma.liveStream.update({ where: { id }, data: {
      status: "SCHEDULED", startedAt: null, endedAt: null, ivsStreamId: null, ivsSignalAt: null,
    } });
    console.log("웹에서 시작한 라이브의 앱 연결·신호 중복 차단·시작 시각과 알림 유지 확인");
    const abandoned = await takeControl(actor, { liveId });
    await prisma.studioLease.update({
      where: { sellerId: id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    assert.equal(await hasActiveLease(prisma, id), false);
    await assert.rejects(finish(actor, { liveId, nonce: abandoned.nonce }), {
      status: 409,
    });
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
    state = { ...signal("starving"), health: "STARVING" };
    await assert.rejects(confirm(owner, first), { status: 425 });
    state = {
      ...signal("old"),
      startTime: new Date(Date.now() - 60000).toISOString(),
    };
    await assert.rejects(confirm(owner, first), { status: 409 });
    assert.equal(starts, 0);
    assert.equal(
      (await event("unbound", "Recording End", "early")).status,
      503,
    );
    assert.equal((await event("alpha", "Stream Start")).liveId, id);
    assert.equal(await status(), "SCHEDULED");
    assert.equal(
      (await prisma.sellerProfile.findUniqueOrThrow({ where: { id } }))
        .selfStreamEnabledAt,
      null,
    );
    state = signal("alpha");
    await assert.rejects(confirm(second, first), { status: 409 });
    await confirm(owner, first);
    await confirm(owner, first);
    assert.equal(starts, 1);
    assert.equal(await status(), "LIVE");
    await assert.rejects(rotateSellerIvsStreamKey(id), AppStreamBusy);
    await acknowledge(owner, { ...first, revision: 0 });
    const output = () => purchaseOutput(id, liveId);
    assert.equal(await output(), "web");
    const scene = await saveProject(owner, {
      action: "scene",
      liveId,
      revision: 0,
      data: { ...blankScene(), purchase: "app" },
    });
    assert.equal(await output(), "web");
    await acknowledge(owner, { ...first, revision: scene.revision });
    assert.equal(await output(), "app");
    await assert.rejects(finish(second, first), { status: 409 });
    await assert.rejects(takeControl(owner, { ...first, action: "resume" }), {
      status: 409,
    });
    state = offline;
    const resume = await takeControl(owner, { ...first, action: "resume" });
    const secondSignal = { liveId, nonce: resume.nonce };
    assert.equal(await output(), "web");
    await assert.rejects(
      acknowledge(owner, { ...first, revision: scene.revision }),
      { status: 409 },
    );
    await assert.rejects(finish(owner, first), { status: 409 });
    state = signal("beta");
    await confirm(owner, secondSignal);
    await acknowledge(owner, { ...secondSignal, revision: scene.revision });
    assert.equal(await output(), "app");
    await event("alpha", "Stream End");
    await event("alpha", "Stream Start");
    const current = await prisma.liveStream.findUniqueOrThrow({
      where: { id },
    });
    assert.equal(current.status, "LIVE");
    assert.equal(current.ivsStreamId, "beta");
    assert.equal(ends, 0);
    assert.equal(starts, 1);
    await finish(owner, secondSignal);
    assert.equal(await output(), "web");
    assert.equal((await event("beta", "Recording End", "new")).status, 200);
    assert.equal((await event("beta", "Recording End", "new")).liveId, id);
    await event("alpha", "Recording End", "previous");
    const replay = await prisma.liveStream.findUniqueOrThrow({ where: { id } });
    assert.equal(replay.ivsRecordPrefix, "new");
    assert.equal(replay.vodUrl, "https://qa.invalid/new/index.m3u8");
    console.log(
      "송출 권한 만료, 지연 신호, 구매 알림 출력 전환, 중복 이벤트와 최신 다시보기 보호 통과",
    );
    assert.equal(await status(), "ENDED");
    assert.equal(ends, 1);
    assert.equal(await hasActiveLease(prisma, id), false);
    console.log("앱 준비·송출 중 수동 키 재발급 차단 및 종료 후 해제 통과");
    await assert.rejects(finish(owner, secondSignal), { status: 409 });
    // 2026-12-22 끊김 복구: 휴대폰이 끊겨도 방송은 유지되고 같은 휴대폰이 이어 간다.
    await prisma.liveStream.update({ where: { id }, data: {
      status: "SCHEDULED", startedAt: null, endedAt: null, ivsStreamId: null, ivsSignalAt: null,
    } });
    ends = 0;
    const expire = () => prisma.studioLease.update({ where: { sellerId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const attach = async (streamId, nonce) => {
      state = signal(streamId);
      await confirm(owner, { liveId, nonce });
      return { liveId, nonce };
    };
    state = offline;
    let link = await attach("r1", (await takeControl(owner, { liveId })).nonce);
    await expire();
    await acknowledge(owner, { ...link, revision: scene.revision });
    assert.equal(await hasActiveLease(prisma, id), true);
    // 90초 넘게 끊기고 포인트가 바닥나도 이어진다. 재연결 응답을 못 받았으면 이전 확인값으로 다시 받는다.
    state = offline;
    allow = false;
    await expire();
    await takeControl(owner, { ...link, action: "resume" });
    await assert.rejects(takeControl(second, { ...link, action: "resume" }), { status: 410 });
    // 웹훅이 새 신호를 먼저 기록한 뒤 다시 끊겨도 이어진다.
    state = signal("r2");
    await event("r2", "Stream Start");
    state = offline;
    link = await attach("r3", (await takeControl(owner, { ...link, action: "resume" })).nonce);
    assert.equal(await status(), "LIVE");
    // 발열·앱 닫힘(end: false)은 연결만 놓는다.
    await finish(owner, { ...link, end: false });
    assert.equal(await status(), "LIVE");
    assert.equal(await hasActiveLease(prisma, id), false);
    assert.equal(ends, 0);
    state = offline;
    await assert.rejects(takeControl(owner, { ...link, action: "resume" }), { status: 410 });
    // 앱이 꺼졌다 켜진 같은 휴대폰은 바로, 다른 휴대폰은 기존 연결이 끝난 뒤에만 이어받는다.
    await takeControl(owner, { liveId });
    await assert.rejects(takeControl(second, { liveId }), { status: 409 });
    link = await attach("r4", (await takeControl(owner, { liveId })).nonce);
    // 예전 앱(end 없음)이 재연결을 포기하면 방송을 끝내지 않는다.
    state = offline;
    link.nonce = (await takeControl(owner, { ...link, action: "resume" })).nonce;
    await finish(owner, link);
    assert.equal(await status(), "LIVE");
    // 다시 연결하는 중에 [방송 종료]를 누르면 이전 확인값이라도 끝난다.
    link = await attach("r5", (await takeControl(owner, { liveId })).nonce);
    state = offline;
    await takeControl(owner, { ...link, action: "resume" });
    await assert.rejects(finish(second, { ...link, end: true }), { status: 409 });
    await finish(owner, { ...link, end: true });
    assert.equal(await status(), "ENDED");
    assert.equal(ends, 1);
    assert.equal(starts, 2);
    allow = true;
    console.log("끊김 뒤 방송 유지·같은 휴대폰 재연결·미납 중 재연결·앱 닫힘·종료 버튼 구분 통과");
    console.log(
      "모의 IVS 신호, 기기 경합, 미수신 비공개, 잔액 부족, 재연결, 종료, 중복 알림 방지 통과",
    );
  } finally {
    await prisma.studioProject.deleteMany({
      where: { sellerId: id, scope: liveId },
    });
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
