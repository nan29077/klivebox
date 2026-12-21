const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 로컬 개발 서버(3099) 실행 후 node --env-file=.env --import tsx scripts/live-tests/game-overlay.cjs
const assert = require("node:assert/strict"),
  puppeteer = require("puppeteer"),
  fs = require("node:fs");
const { GAME_TYPES, GAME_TYPE_META, defaultConfig } = require("@/lib/gameTypes");
const { modeOf, defaults } = require("@/lib/gameStudio");
assert.equal(databaseUrl.pathname, "/klivebox_dev");
async function inspect(browser, portrait) {
  const page = await browser.newPage(),
    errors = [];
  const width = portrait ? 540 : 960,
    height = portrait ? 960 : 540;
  await page.setViewport({ width, height });
  const layout = portrait
    ? defaults
    : { ...defaults, portrait, card: { x: 48, y: 50, size: 76 }, qr: { x: 84, y: 70, size: 28 } };
  let view = null;
  await page.setRequestInterception(true);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().startsWith("http://127.0.0.1:3099/api/overlay/game"))
      return r.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(view && { ...view, serverTime: Date.now() }),
      });
    return /^(data:|blob:|http:\/\/127\.0\.0\.1:3099\/)/.test(r.url()) ? r.continue() : r.abort();
  });
  const orientation = portrait ? "portrait" : "landscape";
  await page.goto("http://127.0.0.1:3099/overlay/game?k=simulation", {
    timeout: 90000,
    waitUntil: "domcontentloaded",
  });
  for (const type of GAME_TYPES) {
    const mode = modeOf(type, {});
    view = {
      type,
      title: GAME_TYPE_META[type].label,
      id: "simulation",
      status: "RUNNING",
      roundId: "demo-" + type,
      items: ["머그컵", "커피", "가방", "열쇠고리"],
      mode,
      layout,
      config: {
        ...defaultConfig(type),
        question: "새로운 컬러 중 가장 좋아하는 색은?",
        topic: "오늘은 어떤 색이 제일 마음에 드세요?",
        choices: ["파랑", "하늘", "노랑", "보라"],
        keyword: "쇼핑데이",
        prize: "쇼핑백 세트",
      },
      progress: { stage: 1, success: 2, calls: [0, 1, 5] },
      participantCount: 12,
      counts: [3, 2, 4, 2, 1],
      goalCurrent: 37,
      event: null,
      result: null,
      closed: false,
      startedAt: Date.now(),
    };
    await page.waitForFunction(
      (t, q) =>
        document.querySelector(".kbg-card")?.dataset.game === t &&
        !!document.querySelector(".kbg-qr img")?.naturalWidth === q,
      { timeout: 20000 },
      type,
      !!mode,
    );
    await new Promise((resolve) => setTimeout(resolve, 130));
    const dims = await page.evaluate(() =>
      [".kbg-card", ".kbg-qr"].map((s) => document.querySelector(s)?.getBoundingClientRect().toJSON()),
    );
    const [a, b] = dims;
    const within = ({ left, top, bottom, right }) =>
      left >= -1 && top >= -1 && bottom <= height + 1 && right <= width + 1;
    if (
      !within(a) ||
      (b &&
        (!within(b) || !(a.bottom <= b.top || a.right <= b.left || b.right <= a.left || b.bottom <= a.top)))
    )
      errors.push({ type, dims });
    if (process.env.GAME_SCREENSHOTS) {
      fs.mkdirSync("tmp/klb-games", { recursive: true });
      await page.screenshot({
        path: "tmp/klb-games/" + orientation + "-" + type + ".png",
        omitBackground: true,
      });
    }
  }
  await page.close();
  assert.deepEqual(errors, []);
  console.log(orientation, GAME_TYPES.length, "종 카드와 QR 위치·크기 통과");
}
(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: [
      "--disable-background-networking",
      "--mute-audio",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  try {
    await Promise.all([inspect(browser, true), inspect(browser, false)]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
