require("./klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { PrismaClient } = require("../src/generated/prisma");
const db = new PrismaClient();
const root = "http://127.0.0.1:3099";
const { randomUUID } = require("node:crypto");
const { groups, templates } = require("../src/lib/klive/templates");
const {
  sceneSchema,
  librarySchema,
  emptyLibrary,
  blankScene,
  faceArt,
  faceNames,
} = require("../src/lib/klive/model");
const { costUsdToPoints } = require("../src/lib/ivsRatesShared");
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
async function api(token, body, path = "") {
  const headers = token?.includes("=")
    ? { cookie: token }
    : token
      ? { Authorization: "Bearer " + token }
      : {};
  const r = await fetch(root + "/api/klive" + path, {
    headers: { ...headers, "Content-Type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, ...(await r.json()) };
}
async function main() {
  const stats = groups.map(
    (group) => templates.filter((t) => t.group === group).length,
  );
  console.log("디자인", stats);
  assert.deepEqual(stats.slice(0, 8), [30, 25, 20, 20, 20, 30, 70, 20]);
  const keys = templates.map(d => d.group + "-" + d.name);
  assert.equal(new Set(keys).size, keys.length);
  const old = librarySchema.parse({
    ...emptyLibrary(), favorites: ["방송 효과-마감 임박", "방송 효과-크리스마스"],
  });
  assert.equal(old.favorites.length, 4);
  assert.ok(old.favorites.every(key => keys.includes(key)));
  assert.deepEqual(librarySchema.parse(old), old);
  assert.equal(faceNames.length, 51);
  assert.equal(faceArt.length, 50);
  for (const design of templates)
    sceneSchema.parse({ ...blankScene(), layers: design.layers });
  assert.equal(costUsdToPoints(0.85 + 0.15 * 25, 30, 1400), 8372);
  assert.equal((await api()).status, 401);
  const demo = await (await fetch(root + "/api/auth/dev-test-accounts")).json();
  assert.ok(demo.accounts.length > 0);
  const web = await connect("klb-dev-live");
  const buyer = await connect("klb-dev-buyer"),
    group = await connect("klb-dev-group");
  assert.equal((await api(buyer)).status, 403);
  assert.equal((await api(group)).status, 403);
  const apk = root + "/api/klive/apk";
  assert.equal((await fetch(apk)).status, 401);
  assert.equal((await fetch(apk, { headers: { cookie: buyer } })).status, 403);
  const version = await (await fetch(apk + "?version")).json();
  if (version.local && version.ready) {
    const { createHash } = require("node:crypto");
    const digest = async (source) => {
      const hash = createHash("sha256");
      for await (const chunk of source) hash.update(chunk);
      return hash.digest("hex");
    };
    const download = await fetch(apk, { headers: { cookie: web } });
    assert.equal(download.status, 200);
    assert.equal(Number(download.headers.get("Content-Length")), version.size);
    const expected = await digest(
      require("node:fs").createReadStream(
        "../android/build/outputs/apk/debug/K-LIVE-debug.apk",
      ),
    );
    assert.equal(await digest(download.body), expected);
    console.log("셀러 APK 다운로드 일치", version.size, expected);
  } else
    assert.equal((await fetch(apk, { headers: { cookie: web } })).status, 404);
  const state = await api(web);
  assert.equal(state.status, 200, state.error);
  const seller = await db.sellerProfile.findUniqueOrThrow({
    where: { userId: "klb-dev-live" },
  });
  const sellerId = seller.id;
  const name = "K-LIVE QA " + randomUUID();
  const id = "qa-" + randomUUID();
  const pairIds = [];
  const assets = ["poster", "frames"].map((suffix) => ({
    sellerId,
    scope: "asset-" + id + "-" + suffix,
    body: "/uploads/" + id + "-" + suffix + ".png",
  }));
  try {
    const show = await db.liveStream.create({
      data: {
        id,
        sellerId,
        title: "K-LIVE 연동 점검",
        platform: "IVS",
        shareCode: randomUUID().replaceAll("-", "").slice(0, 12),
        status: "SCHEDULED",
      },
    });
    const {
      FEATURE_DEFAULTS,
      FEATURE_SETTING_KEYS,
    } = require("../src/lib/featureFlags");
    const { getSellerFanCount } = require("../src/lib/sellerFans");
    const setting = await db.setting.findUnique({
      where: { key: FEATURE_SETTING_KEYS.referral },
      select: { value: true },
    });
    const includeReferred = setting
      ? ["true", "1"].includes(setting.value)
      : FEATURE_DEFAULTS.referral;
    const fanCount = await getSellerFanCount(sellerId, includeReferred);
    const viewer = await (
      await fetch(root + "/api/live?mode=detail&code=" + show.shareCode)
    ).json();
    assert.equal(viewer.live.seller.fanCount, fanCount);
    assert.equal(viewer.live.viewerCount, 0);
    assert.doesNotMatch(
      JSON.stringify(viewer),
      /streamKey|ivsStreamKey|rtmpUrl/,
    );
    console.log(
      "공개 시청 화면 전체 팬 수와 대시보드 일치, 시청자 수 분리 통과",
    );
    assert.equal(
      (await api(web, { action: "pair", liveId: "other" })).status,
      404,
    );
    const issue = await api(web, { action: "pair", liveId: id });
    pairIds.push(issue.id);
    assert.match(issue.code, /^klive:v1:[\w-]{43}$/);
    assert.equal(
      (await api(web, { action: "approve", id: issue.id })).status,
      410,
    );
    const attempts = await Promise.all(
      [1, 2].map(() => api(null, { action: "claim", name, code: issue.code })),
    );
    assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 410]);
    const { claim, match } = attempts.find((x) => x.claim);
    assert.equal((await api(null, { action: "redeem", claim })).status, 409);
    assert.ok((await api(web)).pairs.some((p) => p.match === match));
    assert.equal(
      (await api(web, { action: "approve", id: issue.id })).status,
      200,
    );
    const done = await Promise.all(
      [1, 2].map(() => api(null, { action: "redeem", claim })),
    );
    assert.deepEqual(done.map((x) => x.status).sort(), [200, 410]);
    const mobile = done.find((x) => x.access);
    assert.equal(mobile.liveId, id);
    const data = await api(mobile.access, undefined, "?liveId=" + id);
    assert.equal(data.status, 200);
    assert.doesNotMatch(
      JSON.stringify(data),
      /streamKey|ivsChannelArn|claimHash|accessHash|password|rtmpUrl/i,
    );
    const draft = {
      action: "scene",
      liveId: id,
      revision: 0,
      data: blankScene(),
    };
    const events = await fetch(root + "/api/klive?events&liveId=" + id, {
      headers: { Authorization: "Bearer " + mobile.access },
      signal: AbortSignal.timeout(25000),
    });
    assert.equal(events.status, 200);
    const reader = events.body.getReader();
    const event = async () =>
      Buffer.from((await reader.read()).value).toString("utf8");
    assert.match(await event(), /data: sync/);
    const change = await Promise.all([
      api(web, draft),
      api(mobile.access, draft),
    ]);
    assert.deepEqual(change.map((x) => x.status).sort(), [200, 409]);
    assert.match(await event(), /data: design/);
    await reader.cancel();
    console.log("휴대폰 실시간 설정 수신 통과");
    const replay = await api(mobile.access, {
      ...draft,
      revision: 1,
      data: { ...blankScene(), face: 999 },
    });
    assert.equal(replay.status, 400);
    const sample = {
      ...templates[0].layers[0],
      src: "https://example.org/x.png",
    };
    assert.equal(
      (
        await api(web, {
          ...draft,
          revision: 1,
          data: { ...blankScene(), layers: [sample] },
        })
      ).status,
      400,
    );
    const example = await api(web, {
      ...draft, revision: 1,
      data: { ...blankScene(), layers: [{ ...sample, src: "/klive-host.webp" }] },
    });
    assert.equal(example.status, 400);
    const layer = {
      ...templates[0].layers[0],
      depth: 7,
      wrap: true,
      gradientAngle: 60,
      accent: "#ff0044",
    };
    const refined = { ...blankScene(), layers: [layer], beautyStrength: 47 };
    refined.beauty.iris = 25;
    refined.face = 1;
    for (const name of ["뷰티 시연", "눈 내리기", "토끼 쇼핑백"]) {
      const { layers } = templates.find(d => d.name === name);
      for (const item of layers)
        refined.layers.push({ ...item, id: "art" + refined.layers.length });
    }
    assert.doesNotMatch(JSON.stringify(refined), /klive-host/);
    const unowned = {
      src: "/hq/chat-effects/clap.webp",
      sheet: "/uploads/unauthorized.webp",
      cols: 1,
      delays: [80, 100],
    };
    const unauthorized = await api(web, {
      ...draft,
      revision: 1,
      data: {
        ...refined,
        layers: [{ ...layer, src: unowned.src, clips: [unowned] }],
      },
    });
    assert.equal(unauthorized.status, 400);
    await db.studioProject.createMany({ data: assets });
    const clip = { ...unowned, src: assets[0].body, sheet: assets[1].body };
    refined.layers.push({
      ...templates.find((d) => d.group === "프레임").layers[0],
      id: "movie",
      src: clip.src,
      clips: [clip],
      playback: "왕복",
      playRate: 1.5,
    });
    assert.equal(
      (await api(web, { ...draft, revision: 1, data: refined })).status,
      200,
    );
    const restored = await api(mobile.access, undefined, "?liveId=" + id);
    assert.deepEqual(restored.scene.data, refined);
    const handset = structuredClone(restored.scene.data);
    handset.beauty.iris = 42;
    handset.layers[0].hidden = true;
    const response = await api(mobile.access, {
      ...draft,
      revision: restored.scene.revision,
      data: handset,
    });
    assert.equal(response.status, 200);
    const pc = await api(web, undefined, "?liveId=" + id);
    assert.equal(pc.scene.revision, response.revision);
    assert.deepEqual(pc.scene.data, handset);
    assert.equal(
      (
        await api(web, {
          ...draft,
          revision: restored.scene.revision,
          data: refined,
        })
      ).status,
      409,
    );
    console.log(
      "PC ↔ 앱 문자·움직이는 이미지·뷰티 설정 왕복, 이전 버전 덮어쓰기 및 타인 프레임 파일 차단 통과",
    );
    assert.equal((await api(mobile.access, { action: "pair" })).status, 403);
    assert.equal(
      (await api(mobile.access, { action: "take", liveId: id })).status,
      503,
    );
    assert.equal(
      (await db.liveStream.findUnique({ where: { id } })).status,
      "SCHEDULED",
    );
    const res = await api(null, { action: "refresh", refresh: mobile.refresh });
    assert.equal(res.status, 200);
    assert.equal((await api(mobile.access)).status, 401);
    assert.equal(
      (await api(null, { action: "refresh", refresh: mobile.refresh })).status,
      401,
    );
    assert.equal((await api(res.access, { action: "logout" })).status, 200);
    assert.equal((await api(res.access)).status, 401);
    const old = await api(web, { action: "pair", liveId: id });
    pairIds.push(old.id);
    await db.studioPair.update({
      where: { id: old.id },
      data: { expiresAt: new Date(0) },
    });
    assert.equal(
      (await api(null, { action: "claim", code: old.code, name })).status,
      410,
    );
    console.log(
      "계정 격리, 동시 QR·만료, 토큰 회전, 권한 회수, 충돌, 송출 차단 점검 통과",
    );
  } finally {
    await db.studioPair.deleteMany({
      where: { id: { in: pairIds.filter(Boolean) }, sellerId, liveId: id },
    });
    await db.studioDevice.deleteMany({ where: { name, sellerId } });
    await db.studioProject.deleteMany({
      where: { sellerId, scope: { in: [id, ...assets.map((a) => a.scope)] } },
    });
    await db.liveStream.deleteMany({
      where: { id, sellerId, status: "SCHEDULED" },
    });
  }
}
main()
  .catch((e) => {
    console.error(e.message, e.stack?.split("\n").slice(-3));
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
