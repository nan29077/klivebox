const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 전용 개발 DB와 로컬 서버(3099)에서 node --env-file=.env scripts/live-tests/game-studio-ui.cjs
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  puppeteer = require("puppeteer");
const { PNG } = require("pngjs"),
  { randomUUID } = require("node:crypto");
assert.equal(databaseUrl.pathname, "/klivebox_dev");
const db = new (require("../../src/generated/prisma").PrismaClient)();
const root = "http://127.0.0.1:3099",
  tag = "kbg" + randomUUID().slice(0, 9);
let browser,
  seller,
  oldRoom,
  managed = false,
  live,
  game,
  control,
  watched,
  output;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const folder = "tmp/klb-games/";
fs.mkdirSync(folder, { recursive: true });
async function page(role, w, h) {
  const context = await browser.createBrowserContext(),
    p = await context.newPage();
  p.setDefaultTimeout(80000);
  await p.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600 });
  await p.setRequestInterception(true);
  p.on("request", (r) =>
    /^(data:|blob:|http:\/\/127\.0\.0\.1:3099\/)/.test(r.url()) ? r.continue() : r.abort(),
  );
  p.on("pageerror", (e) => console.log("page error", e.message.slice(0, 140)));
  p.on("response", (r) => {
    if (r.status() >= 500) console.log("server error", r.status(), new URL(r.url()).pathname);
  });
  if (role) {
    await p.goto(root + "/api/auth/csrf");
    const result = await p.evaluate(async (userId) => {
      const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
      await fetch("/api/auth/callback/test-login", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
        body: new URLSearchParams({ csrfToken, userId, callbackUrl: location.origin }),
      });
      return (await (await fetch("/api/auth/session")).json())?.user?.id;
    }, role);
    assert.equal(result, role);
  }
  return p;
}
const api = async (p, path, method = "GET", body) =>
  p.evaluate(
    async (path, method, body) => {
      const r = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      const text = await r.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: "non-json" };
      }
      if (!r.ok) throw Error(path.split("?")[0] + " " + r.status + " " + data.error);
      return data;
    },
    path,
    method,
    body,
  );
const click = async (p, label) => {
  await p.waitForFunction(
    (name) =>
      Array.from(document.querySelectorAll("button")).some((b) => b.innerText.trim() === name && !b.disabled),
    {},
    label,
  );
  await p.evaluate(
    (name) =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.innerText.trim() === name && !b.disabled)
        .click(),
    label,
  );
};
const shot = async (p, name) => p.screenshot({ path: folder + name + ".png", omitBackground: true });
const dbRun = () => db.gameRun.findFirst({ where: { gameId: game.id, sellerId: seller.id } });
async function run() {
  seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
  oldRoom = await db.gameRoom.findUnique({ where: { sellerId: seller.id } });
  assert(!oldRoom?.gameId, "데모 방송실의 기존 게임을 보존합니다.");
  assert.equal(
    await db.liveStream.count({ where: { sellerId: seller.id, status: "LIVE" } }),
    0,
    "진행 중인 데모 방송 보존",
  );
  browser = await puppeteer.launch({
    headless: true,
    args: [
      "--disable-background-networking",
      "--mute-audio",
      "--no-first-run",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  control = await page("klb-dev-live", 1440, 960);
  console.log("판매자 로그인 통과");
  managed = true;
  const { room } = await api(control, "/api/seller/game-studio");
  live = await db.liveStream.create({
    data: {
      sellerId: seller.id,
      title: "라이브 게임 시청 확인",
      shareCode: tag,
      status: "LIVE",
      platform: "YOUTUBE",
      startedAt: new Date(),
    },
  });
  game = (
    await api(control, "/api/seller/games", "POST", {
      type: "RACE",
      items: [],
      title: "오늘의 쇼핑 레이스",
      config: { winnerCount: 1, prize: "행운의 선물 세트", modeJoin: "both" },
    })
  ).game;
  await control.goto(root + "/seller/games/" + game.id, { waitUntil: "domcontentloaded" });
  await control.waitForSelector(".kbg-studio", { visible: true });
  await click(control, "게임 리허설");
  await wait(350);
  await click(control, "가로 16:9");
  await wait(500);
  assert.equal(await dbRun(), null);
  assert.equal((await db.gameRoom.findUnique({ where: { sellerId: seller.id } })).visible, false);
  await click(control, "리허설 마치기");
  await click(control, "참여 열기");
  await control.waitForFunction(() => document.querySelector(".kbg-metric")?.innerText.includes("진행 중"));
  const a = await dbRun();
  assert.equal(a.status, "RUNNING");
  await shot(control, "studio");
  console.log("리허설 격리와 시작 통과");
  output = await page(null, 540, 960);
  await output.goto(root + "/overlay/game?k=" + room.token, { waitUntil: "domcontentloaded" });
  await output.waitForSelector(".kbg-qr img");
  await wait(500);
  const shotAlpha = async (name) => {
    const img = PNG.sync.read(await shot(output, name));
    const px = (x, y) => img.data[4 * (y * img.width + x) + 3];
    assert.equal(px(0, 0), 0);
    assert.equal(px(img.width - 1, img.height - 1), 0);
    assert(img.data.some((v, i) => i % 4 === 3 && v === 255));
  };
  await shotAlpha("vertical");
  const join = root + "/game/" + game.id + "/join?round=" + a.roundId;
  const expected = await require("qrcode").toDataURL(join, {
    width: 384,
    margin: 4,
    color: { dark: "#0a2352" },
  });
  const decode = async (data) => PNG.sync.read(Buffer.from(data.split(",")[1], "base64")).data;
  const observed = await output.$eval(".kbg-qr img", (img) => img.src);
  assert((await decode(observed)).equals(await decode(expected)), "QR의 주소와 회차 확인");
  const original = await page(null, 540, 960);
  await original.goto(
    root + "/game/" + game.id + "?overlay=true&k=" + encodeURIComponent(game.overlayToken),
    { waitUntil: "domcontentloaded" },
  );
  await original.waitForSelector(".kbg-qr img");
  await original.close();
  console.log("QR 픽셀과 회차, 기존 게임별 URL 통과");
  await click(control, "가로 16:9");
  await wait(1500);
  await output.setViewport({ width: 1280, height: 720 });
  await output.waitForFunction(() => {
    const r = document.querySelector(".kbg-stage")?.getBoundingClientRect();
    return r && r.width > r.height;
  });
  await shotAlpha("horizontal");
  await click(control, "QR");
  await control.click('[aria-label="빠른 위치 9"]');
  await wait(1200);
  assert.equal(JSON.parse((await dbRun()).layout).qr.x, 100);
  await control.reload({ waitUntil: "domcontentloaded" });
  await control.waitForSelector(".kbg-qr");
  assert.equal(await control.$eval(".kbg-stage", (e) => e.style.aspectRatio.replaceAll(" ", "")), "16/9");
  console.log("투명 픽셀, 세로·가로 QR, 위치 저장 및 새로고침 통과");
  const watchUrl = root + "/live/" + tag + "/watch";
  watched = await page("klb-dev-buyer", 1440, 900);
  await watched.goto(watchUrl, { waitUntil: "domcontentloaded" });
  await watched.waitForSelector(".kbg-join-btn", { visible: true });
  await watched.click(".kbg-join-btn");
  await watched.waitForSelector(".kbg-picks button:not(:disabled)");
  await shot(watched, "desktop");
  await watched.click(".kbg-dialog > button");
  await watched.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await watched.goto(watchUrl, { waitUntil: "domcontentloaded" });
  await watched.waitForSelector(".kbg-join-btn.kbg-short", { visible: true });
  await watched.click(".kbg-join-btn");
  await watched.waitForSelector(".kbg-picks button:not(:disabled)");
  await shot(watched, "mobile");
  await watched.type(".kbg-paper input", "테스트별명");
  await watched.click(".kbg-picks button");
  await watched.waitForFunction(() => document.body.innerText.includes("참여 완료"));
  assert.equal(watched.url(), watchUrl);
  await watched.click(".kbg-dialog > button");
  const phone = await watched.browserContext().newPage();
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await phone.setRequestInterception(true);
  phone.on("request", (r) =>
    r.url().startsWith(root + "/") || /^(data:|blob:)/.test(r.url()) ? r.continue() : r.abort(),
  );
  await phone.goto(join, { waitUntil: "domcontentloaded", timeout: 60000 });
  await phone.waitForFunction(() => document.body.innerText.includes("참여 완료"));
  await phone.setOfflineMode(true);
  await wait(1800);
  await phone.setOfflineMode(false);
  await phone.reload({ waitUntil: "domcontentloaded" });
  await phone.waitForFunction(() => document.body.innerText.includes("참여 완료"));
  assert.equal(await db.gameEntry.count({ where: { roundId: a.roundId } }), 1);
  await phone.close();
  console.log("PC 및 모바일 시청 중 참여, QR 재접속 및 오프라인 복귀 통과");
  await click(control, "참여 마감");
  await watched.waitForSelector(".kbg-join-btn", { hidden: true });
  await output.waitForSelector(".kbg-qr", { hidden: true });
  await click(control, "레이싱 시작");
  await output.waitForFunction(() => document.body.innerText.includes("우승!"));
  await shot(output, "finish");
  const prev = await dbRun();
  await control.waitForFunction(() => document.querySelector(".kbg-metric")?.innerText.includes("발표 완료"));
  await click(control, "화면 숨기기");
  await output.waitForSelector(".kbg-card", { hidden: true });
  await click(control, "방송에 표시");
  await output.waitForSelector(".kbg-card");
  await wait(600);

  await control.click(".kbg-desk button[aria-expanded]");
  await control.waitForSelector(".kbg-fx-grid button");
  assert.equal(await control.$$eval(".kbg-fx-grid button", (a) => a.length), 10);
  for (let i = 0; i < 10; i++) {
    await control.$$eval(".kbg-fx-grid button", (a, i) => a[i].click(), i);
    await wait(170);
    assert(await control.$(".kbg-party canvas"));
  }
  assert.equal((await dbRun()).roundId, prev.roundId);
  assert.equal((await dbRun()).result, prev.result);
  await control.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await wait(300);
  await shot(control, "mobile-studio");
  console.log("마감·경주·결과 공개·효과 10종 미리보기 통과");
}
run()
  .catch(async (e) => {
    console.error(String(e).slice(0, 250), e.stack?.split("\n").slice(1, 4));
    for (const [p, n] of [
      [control, "seller"],
      [watched, "buyer"],
      [output, "out"],
    ])
      if (p) await shot(p, "error-" + n).catch(() => {});
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    if (game) {
      const run = await dbRun();
      if (run) await db.gameEntry.deleteMany({ where: { roundId: run.roundId } });
      await db.gameWinner.deleteMany({ where: { gameId: game.id } });
      await db.gameRun.deleteMany({ where: { gameId: game.id } });
      await db.game.deleteMany({ where: { id: game.id } });
    }
    if (managed) {
      const filter = { sellerId: seller.id, OR: [{ gameId: null }, ...(game ? [{ gameId: game.id }] : [])] };
      if (oldRoom)
        await db.gameRoom.updateMany({
          where: filter,
          data: { gameId: oldRoom.gameId, visible: oldRoom.visible },
        });
      else await db.gameRoom.deleteMany({ where: filter });
    }
    if (live) await db.liveStream.deleteMany({ where: { id: live.id } });
    await db.$disconnect();
  });
