const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// node --env-file=.env --import tsx scripts/live-tests/live-continuity-sim.cjs
// 방송 끊김 대비·실시간 채팅·시험 영상 숨김·게임 확인 주기·동시 송출 복구를 실제 로컬 DB로 점검한다.
// 로그인, AWS, YouTube만 이 프로세스 안에서 대체한다.
require("../klivebox-local-network.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
assert.equal(databaseUrl.pathname, "/klivebox_dev");
Object.assign(process.env, { SIMULCAST_CLUSTER: "qa", SIMULCAST_TASK_DEFINITION: "qa", SIMULCAST_SUBNETS: "qa" });
const tag = "contqa" + randomUUID().slice(0, 8);
const seller = tag + "s", fan = tag + "f";
let session = null;
let ivs = { live: false };
let task = "RUNNING", youtube = "live";
const ran = [], created = [];
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/auth") return { auth: async () => session };
  if (name === "@/lib/live/hostRoom") return { roomAuth: async () => session, studioAuth: async () => session };
  if (name === "@/lib/shortform/aws") return { AWS_REGION: "qa", signedFetch: async ({ headers, body }) => {
    const target = headers["x-amz-target"].split(".")[1];
    if (target === "DescribeTasks") return Response.json(task === "MISSING" ? { tasks: [], failures: [{ reason: "MISSING" }] } : { tasks: [{ lastStatus: task }] });
    if (target === "RunTask") { ran.push(JSON.parse(body)); return Response.json({ tasks: [{ taskArn: "task" + ran.length }] }); }
    return Response.json({});
  } };
  if (name === "@/lib/youtube/live") return {
    createYoutubeLive: async () => { created.push(1); return { broadcastId: "b" + created.length, streamId: "s", rtmpUrl: "rtmp://qa/new", liveChatId: null }; },
    resumableYoutubeLive: async () => (youtube === "live" ? "rtmp://qa/same" : null),
    completeYoutubeLive: async () => true,
  };
  if (name === "@/lib/youtubeOAuth") return { getValidYoutubeAccessToken: async () => "qa" };
  if (name === "@/lib/youtube/quota") return { youtubeQuotaRatio: async () => 0 };
  if (name === "@/lib/ivs") return { ...load.call(this, name, ...args), getIvsStreamState: async () => ivs };
  return load.call(this, name, ...args);
};
const React = require("react");
React.cache ??= (fn) => fn;
const { prisma: db } = require("@/lib/prisma");
const api = require("@/app/api/live/route");
const active = require("@/app/api/live/[code]/active-game/route");
const { liveProductEvents } = require("@/lib/live/productEvents");
const { invalidateHotCache } = require("@/lib/hotCache");
const { getSellerFanCount } = require("@/lib/sellerFans");
const { alertSignalLost, watchSignalLost } = require("@/lib/live/signalAlert");
const { startSimulcast, healSimulcast } = require("@/lib/simulcast");
const { gameDelayMs, gamePollMs } = require("@/lib/live/delayedGame");
const { controlGame } = require("@/lib/gameControl");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const url = "http://127.0.0.1:3099/api/live";
const say = (text) => console.log("✔ " + text);

async function main() {
  const close = new AbortController();
  try {
    await db.user.create({ data: { id: seller, email: seller + "@klivebox.test", role: "SELLER", name: tag,
      sellerProfile: { create: { id: seller, slug: seller, shopName: tag, isApproved: true, ivsPlaybackUrl: "https://qa.invalid/live.m3u8", ivsChannelArn: tag } } } });
    await db.user.create({ data: { id: fan, email: fan + "@klivebox.test", role: "BUYER", name: "구매자", buyerProfile: { create: { id: fan } } } });
    const live = await db.liveStream.create({ data: { sellerId: seller, shareCode: tag, title: tag, platform: "IVS", status: "SCHEDULED" } });
    const detail = async () => {
      invalidateHotCache("live-detail:");
      return (await (await api.GET(new Request(url + "?mode=detail&code=" + tag))).json()).live;
    };
    const set = (data) => db.liveStream.update({ where: { id: live.id }, data });

    let d = await detail();
    assert.equal(d.playbackUrl, null);
    assert.equal(d.hadSignal, false);
    assert.ok(!JSON.stringify(d).includes("qa.invalid"));
    await set({ status: "LIVE", startedAt: new Date() });
    d = await detail();
    assert.equal(d.playbackUrl, "https://qa.invalid/live.m3u8");
    assert.equal(d.hadSignal, false);
    await set({ ivsStreamId: "one" });
    d = await detail();
    assert.equal(d.hadSignal, true);
    assert.equal("ivsStreamId" in d, false);
    say("예정 방송의 시험 영상 숨김·방송 중 영상 표시·끊김 안내 기준");

    // 채팅: 실시간 연결로 1초 안에, 몰려도 묶어서, 가린 채팅은 빼고
    const reader = liveProductEvents(live.id, close.signal).body.getReader();
    let feed = "";
    void (async () => { for (;;) { const r = await reader.read(); if (r.done) return; feed += new TextDecoder().decode(r.value); } })();
    const chats = () => feed.split("\n\n").filter((x) => x.startsWith("event: chat\n")).map((x) => JSON.parse(x.split("data: ")[1]));
    const say1 = async (message) => (await api.POST(new Request(url, { method: "POST", body: JSON.stringify({ action: "chat", liveId: live.id, message }) }))).status;
    session = { user: { id: fan, role: "BUYER", name: "구매자" } };
    let at = Date.now();
    assert.equal(await say1("안녕하세요"), 200);
    while (!chats().length && Date.now() - at < 3000) await wait(20);
    const took = Date.now() - at;
    assert.equal(chats().flat()[0]?.message, "안녕하세요");
    assert.ok(took < 1500, took + "ms");
    session = { user: { id: seller, role: "SELLER", name: tag } };
    const before = chats().length;
    await Promise.all(["하나", "둘", "셋", "넷"].map((m) => say1(m)));
    await wait(900);
    assert.equal(new Set(chats().flat().map((m) => m.message)).size, 5);
    assert.ok(chats().length - before <= 3);
    for (const row of await db.liveChatMessage.findMany({ where: { liveStreamId: live.id } })) assert.ok(chats().flat().some((m) => m.id === row.id));
    say(`다른 사람 채팅이 ${took}ms 만에 도착, 몰린 채팅은 묶어서 전달`);

    // 영상 끊김 알림: 다시 붙었으면 알리지 않고, 끊긴 신호마다 한 번만
    const notices = () => db.notification.count({ where: { userId: seller, title: "방송 영상이 끊겼어요" } });
    ivs = { live: true };
    watchSignalLost(live.id, "one", tag, 20);
    await wait(300);
    assert.equal(await notices(), 0);
    ivs = { live: false };
    watchSignalLost(live.id, "one", tag, 20);
    await wait(500);
    await alertSignalLost(live.id, "one");
    assert.equal(await notices(), 1);
    assert.equal(await alertSignalLost(live.id, "old"), false);
    say("영상이 끊긴 채면 셀러에게 한 번만 알림, 바로 이어지면 알리지 않음");

    // 동시 송출 중계
    await db.sellerShortformSetting.create({ data: { sellerId: seller, ytSimulcastEnabled: true } });
    assert.equal((await startSimulcast(live.id)).started, true);
    assert.equal((await healSimulcast(live.id)).started, false);
    assert.equal(ran.length, 1);
    task = "STOPPED";
    const both = await Promise.all([healSimulcast(live.id), healSimulcast(live.id)]);
    assert.equal(both.filter((r) => r.started).length, 1);
    assert.equal(ran.length, 2);
    assert.equal(created.length, 1);
    assert.ok(JSON.stringify(ran[1]).includes("rtmp://qa/same"));
    task = "MISSING"; youtube = "ended";
    assert.equal((await startSimulcast(live.id)).started, true);
    assert.equal(created.length, 2);
    task = "RUNNING";
    assert.equal((await healSimulcast(live.id)).reason, "already");
    say("동시 송출 중계가 멈추면 같은 유튜브 방송으로 한 번만 다시 시작");

    // 구독자도 팬
    assert.equal(await getSellerFanCount(seller), 0);
    await db.sellerSubscription.create({ data: { userId: fan, sellerId: seller } });
    assert.equal(await getSellerFanCount(seller), 1);
    await db.sellerFollower.create({ data: { sellerId: seller, buyerId: fan } });
    assert.equal(await getSellerFanCount(seller), 1);
    say("구독자도 전체 팬에 포함, 중복은 한 명");

    // 게임
    const game = await db.game.create({ data: { sellerId: seller, title: "룰렛", type: "ROULETTE", items: '["A","B"]' } });
    const now = async () => { invalidateHotCache("active-game:"); return (await (await active.GET(new Request(url), { params: Promise.resolve({ code: tag }) })).json()).game; };
    assert.equal(await now(), null);
    feed = "";
    await controlGame(seller, [seller], game.id, "start", { roundId: "" });
    await wait(300);
    assert.ok(feed.includes("event: game"));
    assert.equal((await now())?.running, true);
    assert.equal(gamePollMs(true, 1e6), 3000);
    assert.equal(gamePollMs(false, 1000), 950);
    assert.equal(gamePollMs(false, 60_000), 8000);
    assert.deepEqual([gameDelayMs(null), gameDelayMs(-3), gameDelayMs(NaN), gameDelayMs(4.2), gameDelayMs(90)], [0, 0, 0, 4200, 20000]);
    say("게임 시작을 시청 화면에 바로 알림, 게임이 없을 때는 천천히 확인");
  } finally {
    close.abort();
    const sellerId = seller, id = { in: [seller, fan] };
    await db.liveSimulcast.deleteMany({ where: { sellerId } });
    await db.sellerShortformSetting.deleteMany({ where: { sellerId } });
    await db.gameRun.deleteMany({ where: { sellerId } });
    await db.game.deleteMany({ where: { sellerId } });
    await db.sellerSubscription.deleteMany({ where: { sellerId } });
    await db.sellerFollower.deleteMany({ where: { sellerId } });
    await db.liveStream.deleteMany({ where: { sellerId } });
    await db.notification.deleteMany({ where: { userId: id } });
    await db.sellerProfile.deleteMany({ where: { id: seller } });
    await db.buyerProfile.deleteMany({ where: { id: fan } });
    await db.user.deleteMany({ where: { id } });
  }
}
main().then(() => console.log("모두 통과"), (e) => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect().then(() => process.exit()));
