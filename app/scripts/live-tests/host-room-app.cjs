require("../klivebox-sim-guard.cjs");
// 3099 로컬 테스트 계정 전용. 실제 송출 없이 웹 방송실 → QR → 기기별 방송 목록을 확인한다.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("../../src/generated/prisma");
const db = new PrismaClient();
const root = "http://127.0.0.1:3099";
const tag = "qa-" + randomUUID();

async function connect(userId) {
  const res = await fetch(root + "/api/auth/csrf");
  const { csrfToken } = await res.json();
  const headers = {
    "content-type": "application/x-www-form-urlencoded",
    "x-auth-return-redirect": "1",
    cookie: res.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; "),
  };
  const logged = await fetch(root + "/api/auth/callback/test-login", {
    method: "POST",
    headers,
    redirect: "manual",
    body: new URLSearchParams({ userId, csrfToken, callbackUrl: root }),
  });
  const cookie = logged.headers
    .getSetCookie()
    .find((l) => l.startsWith("klivebox.session="));
  assert.ok(cookie, "로컬 테스트 로그인 확인 필요");
  return cookie.split(";")[0];
}

async function request(headers, path, body) {
  const res = await fetch(root + path, {
    headers: { ...headers, "Content-Type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { data, status: res.status };
}

async function verify(account, otherRoom) {
  const cookie = await connect(account);
  const host = await request({ cookie }, "/api/live-channel/host");
  const slots = host.data.slots;
  assert.deepEqual(slots.map(s => s.slotNo), [1, 2, 3, 4, 5]);
  const inRoom = room => ({ cookie, "x-klb-live-room": room });
  for (const { sellerId, roomTitle, slotNo } of slots) {
    const headers = inRoom(sellerId);
    const list = await request(headers, "/api/live");
    assert.equal(list.data.roomId, sellerId);
    assert.equal(list.data.roomTitle, roomTitle);
    const api = await request(headers, "/api/klive");
    assert.equal(api.status, 200, account + " " + slotNo + " " + api.data.error);
    assert.equal(api.data.roomTitle, roomTitle);
    const state = (await request({}, "/api/live-room/" + sellerId)).data;
    const channel = await request({}, "/api/live/" + (state.code || "room~" + sellerId) + "/channel");
    assert.equal(channel.data.channel.roomTitle, roomTitle);
    if (!state.code) assert.equal(channel.data.channel.status, "WAITING");
  }
  const sellerId = slots[2].sellerId;
  const headers = inRoom(sellerId);
  assert.ok([401,403].includes((await request(inRoom(otherRoom), "/api/klive")).status));
  assert.ok([401,403].includes((await request(inRoom(otherRoom), "/api/live")).status));
  assert.ok([401,403].includes((await request(headers, "/api/seller/live-site-settings")).status));
  const subscribe = room => fetch(root + "/api/klive?events&room=" + room, { headers: { cookie } });
  const denied = await subscribe(otherRoom);
  await denied.body?.cancel();
  assert.ok([401,403].includes(denied.status));
  const events = await subscribe(sellerId);
  try {
    assert.equal(events.status, 200);
    assert.match(events.headers.get("content-type"), /text\/event-stream/);
    const reader = events.body.getReader();
    try {
      assert.match(new TextDecoder().decode((await reader.read()).value), /data: sync/);
    } finally {
      await reader.cancel();
    }
  } finally {
    if (!events.body?.locked) await events.body?.cancel();
  }
  const id = "qa-" + randomUUID();
  const name = tag + "-" + account;
  const pairIds = [];
  try {
    assert.equal(await db.liveStream.count({where:{sellerId,status:"LIVE"}}),0);
    await db.liveStream.create({ data: {
      id, sellerId, title: "방송실 앱 연결 확인", platform: "IVS", status: "SCHEDULED",
      shareCode: randomUUID().replaceAll("-", "").slice(0, 12),
    } });
    const api = (h, body, query = "") => request(h,"/api/klive"+query,body);
    const wrong = inRoom(slots[1].sellerId);
    assert.equal((await api(wrong, { action: "pair", liveId: id })).status, 404);
    for (const liveId of [null, id]) {
      const issue = await api(headers, { action: "pair", liveId });
      assert.equal(issue.status, 200);
      pairIds.push(issue.data.id);
      const claim = await api({}, { action: "claim", name, code: issue.data.code });
      assert.equal(claim.status, 200);
      const approve = { action: "approve", id: issue.data.id };
      assert.equal((await api(wrong, approve)).status, 410);
      assert.equal((await api(headers, approve)).status, 200);
      const redeem = { action: "redeem", claim: claim.data.claim };
      const mobile = await api({}, redeem);
      assert.equal(mobile.status, 200);
      assert.equal(mobile.data.liveId, liveId);
      assert.equal((await api({}, redeem)).status, 410);
      const device = { Authorization: "Bearer " + mobile.data.access };
      const list = await api(device);
      assert.equal(list.status, 200);
      assert.equal(list.data.rooms, undefined);
      assert.equal((await api(device, { action: "switchRoom", roomId: slots[1].sellerId })).status, 403);
      assert.ok(list.data.shows.some(show => show.id === id));
      assert.equal((await api(device, null, "?liveId=" + id)).status, 200);
      const update = await request(device, "/api/klive/apk?version");
      if (update.data.ready) assert.match(update.data.href, /^\/api\/klive\/apk\?t=.+/);
      assert.equal((await api(device, { action: "logout" })).status, 200);
      assert.equal((await api(device)).status, 401);
    }
    const ver = await request(headers, "/api/klive/apk?version");
    if (ver.data.local && ver.data.ready) {
      assert.ok(ver.data.href);
      const apk = await fetch(root + ver.data.href);
      assert.equal(apk.status, 200);
      const original = require("node:fs").readFileSync("../android/build/outputs/apk/debug/K-LIVE-debug.apk");
      assert.ok(original.equals(Buffer.from(await apk.arrayBuffer())));
      console.log("다운로드 일치",ver.data.version,original.length);
    }
    assert.equal((await request({cookie}, "/api/auth/session")).data.user.id,account);
    console.log(account, "5개 방송실, 대문, 접근 제어, 로그인·방송 QR, 기기 연결과 해제 통과");
  } finally {
    await db.studioDevice.deleteMany({where:{sellerId,name}});
    await db.studioPair.deleteMany({where:{sellerId,id:{in:pairIds}}});
    await db.liveStream.deleteMany({where:{sellerId,id}});
  }
}

async function run() {
  const partner = await db.middleAdminProfile.findUniqueOrThrow({ where: { userId: "klb-dev-partner" } });
  const agency = await db.kliveboxAgencyAccount.findUniqueOrThrow({ where: { userId: "klb-dev-agency" } });
  const getRoom = async (hostType,hostId) => (await db.kliveboxLiveChannelSlot.findFirstOrThrow({where:{hostType,hostId,slotNo:1}})).sellerId;
  await verify("klb-dev-partner", await getRoom("AGENCY",agency.agencyId));
  await verify("klb-dev-agency", await getRoom("PARTNER",partner.id));
}
run().catch(e => { console.error(e.message, e.stack?.split("\n")[1]); process.exitCode=1; }).finally(()=>db.$disconnect());
