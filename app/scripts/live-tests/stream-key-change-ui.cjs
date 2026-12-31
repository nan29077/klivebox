// 스트림 키 바뀜 안내 화면 점검(2026-12-20)
//  - 키가 바뀐 뒤 [새 라이브] 생성 창 맨 위에 빨간 안내 + 새 키 복사
//  - 자체 송출 라이브를 만들면 안내 창 + 셀러 알림
//  - 새 키로 송출 신호(Stream Start 웹훅)가 들어오면 안내가 사라짐
// 실행: 개발 서버(3099, .env에 AWS_ACCESS_KEY_ID·IVS_WEBHOOK_SECRET) 켠 뒤
//   CHROME_PATH=/opt/pw-browsers/chromium node --env-file=.env scripts/live-tests/stream-key-change-ui.cjs
require("../klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../../src/generated/prisma");
const db = new PrismaClient();
const origin = process.env.BASE_URL || "http://127.0.0.1:3099";
const SHOT = process.env.SHOT_DIR || "tmp";
let pass = 0;
const ok = (m) => { pass++; console.log("✓ " + m); };

(async () => {
  assert.ok(process.env.AWS_ACCESS_KEY_ID && process.env.IVS_WEBHOOK_SECRET, ".env에 시험용 AWS_ACCESS_KEY_ID·IVS_WEBHOOK_SECRET 필요");
  let browser, seller, before, createdIds = [];
  const started = new Date();
  try {
    seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
    before = { ivsChannelArn: seller.ivsChannelArn, ivsIngestEndpoint: seller.ivsIngestEndpoint, ivsPlaybackUrl: seller.ivsPlaybackUrl, ivsStreamKey: seller.ivsStreamKey, ivsStreamKeyArn: seller.ivsStreamKeyArn, livePointBalance: seller.livePointBalance };
    const arn = "arn:aws:ivs:ap-northeast-2:000:channel/skqa" + Date.now();
    await db.sellerProfile.update({ where: { id: seller.id }, data: { ivsChannelArn: arn, ivsIngestEndpoint: "qa.global-contribute.live-video.net", ivsPlaybackUrl: "https://qa.invalid/p.m3u8", ivsStreamKey: "sk_ap-northeast-2_NEWKEYqa1234", ivsStreamKeyArn: "arn:key:qa", livePointBalance: 20000 } });
    const alertKey = "livePoints.alert." + seller.id;
    const changedAt = Date.now() - 3600_000;
    await db.setting.upsert({ where: { key: alertKey }, update: { value: JSON.stringify({ keyChangedAt: changedAt }) }, create: { key: alertKey, value: JSON.stringify({ keyChangedAt: changedAt }) } });

    browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox", "--no-first-run"] });
    const ctx = browser.defaultBrowserContext();
    await ctx.overridePermissions(origin, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
    const page = await browser.newPage();
    page.setDefaultTimeout(Number(process.env.WAIT_MS || 120000));
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin + "/api/auth/csrf", { waitUntil: "domcontentloaded" });
    const who = await page.evaluate(async (userId) => {
      const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
      await fetch("/api/auth/callback/test-login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" }, body: new URLSearchParams({ userId, csrfToken, callbackUrl: "/" }) });
      return (await (await fetch("/api/auth/session")).json())?.user?.id;
    }, "klb-dev-live");
    assert.equal(who, "klb-dev-live");
    const visible = (sel) => page.waitForFunction((s) => [...document.querySelectorAll(s)].some((el) => el.offsetWidth), {}, sel);
    // 첫 컴파일·하이드레이션 전 클릭은 무시될 수 있어 생성 창이 열릴 때까지 다시 누른다
    const openCreate = async () => {
      for (let i = 0; i < 30; i++) {
        await clickText("새 라이브");
        const opened = await page.waitForSelector('input[placeholder="예: 봄 신상품 특가 라이브"]', { visible: true, timeout: 3000 }).catch(() => null);
        if (opened) return;
      }
      throw new Error("생성 창이 열리지 않음");
    };
    const clickText = async (text) => {
      const h = await page.waitForFunction((t) => [...document.querySelectorAll("button")].find((b) => b.offsetWidth && b.textContent.trim().includes(t) && !b.disabled), {}, text);
      await h.asElement().click();
    };

    for (const vp of [{ name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true }, { name: "pc", width: 1440, height: 900 }]) {
      await page.setViewport(vp);
      await page.goto(origin + "/seller/live", { waitUntil: "domcontentloaded" });
      await openCreate();
      await visible('[data-testid="create-key-changed"]');
      const txt = await page.$eval('[data-testid="create-key-changed"]', (e) => e.innerText);
      assert.match(txt, /스트림 키가 바뀌었어요/);
      assert.match(txt, /OBS·PRISM/);
      assert.ok(!txt.includes("NEWKEYqa1234".slice(0, 8)) || txt.includes("•"), "키는 가려서 표시");
      await visible('[data-testid="create-key-copy"]');
      await page.screenshot({ path: `${SHOT}/create-key-changed-${vp.name}.png` });
      ok(`${vp.name}: 생성 창 맨 위 빨간 키 바뀜 안내 + 새 키 복사 버튼`);
      if (vp.name === "pc") {
        await page.click('[data-testid="create-key-copy"]');
        await page.waitForFunction(() => document.querySelector('[data-testid="create-key-copy"]').textContent.includes("복사됨"));
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        assert.equal(clip, "sk_ap-northeast-2_NEWKEYqa1234");
        ok("새 키 복사 → 실제 키가 복사됨");
      }
    }

    // 자체 송출 라이브 만들기 → 만든 뒤 안내 창
    await page.click('[data-testid="live-mode-ivs"]');
    await page.type('input[placeholder="예: 봄 신상품 특가 라이브"]', "키 바뀜 점검 방송");
    for (let i = 0; i < 3; i++) await clickText("다음");
    await clickText("라이브 생성");
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], div')].some((d) => d.offsetWidth && /스트림 키가 바뀌었어요/.test(d.textContent) && /\[송출 설정\]/.test(d.textContent)));
    await page.screenshot({ path: `${SHOT}/create-key-changed-after-create.png` });
    const live = await db.liveStream.findFirst({ where: { sellerId: seller.id, title: "키 바뀜 점검 방송" }, orderBy: { createdAt: "desc" } });
    assert.ok(live && live.platform === "IVS");
    createdIds.push(live.id);
    assert.equal(live.streamKey, "sk_ap-northeast-2_NEWKEYqa1234");
    const note = await db.notification.findFirst({ where: { userId: "klb-dev-live", title: { startsWith: "스트림 키가 바뀌었어요" }, createdAt: { gte: started } } });
    assert.ok(note && /키 바뀜 점검 방송/.test(note.message));
    ok("자체 송출 라이브 생성 → 안내 창 + 셀러 알림");

    // 새 키로 송출 신호 → 안내 끝
    const r = await fetch(origin + "/api/live/ivs-events", { method: "POST", headers: { "Content-Type": "application/json", "x-ivs-webhook-secret": process.env.IVS_WEBHOOK_SECRET },
      body: JSON.stringify({ "detail-type": "IVS Stream State Change", time: new Date().toISOString(), resources: [arn], detail: { event_name: "Stream Start", stream_id: "st-skqa-" + Date.now() } }) });
    assert.equal(r.status, 200);
    const st = JSON.parse((await db.setting.findUnique({ where: { key: alertKey } })).value);
    assert.equal(st.keyChangedAt, null);
    await page.goto(origin + "/seller/live", { waitUntil: "domcontentloaded" });
    await openCreate();
    await new Promise((res) => setTimeout(res, 2500));
    assert.equal(await page.$('[data-testid="create-key-changed"]'), null);
    ok("새 키로 송출 신호가 들어오면 생성 창 안내 사라짐");
    assert.deepEqual(errors, []);
    ok("화면 오류 없음");
    console.log(`\n${pass}개 통과`);
  } catch (e) {
    console.error("✗", e);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (createdIds.length) {
      await db.ivsStreamBinding.deleteMany({ where: { liveStreamId: { in: createdIds } } }).catch(() => {});
      await db.liveStream.deleteMany({ where: { id: { in: createdIds } } }).catch(() => {});
    }
    if (seller) {
      await db.notification.deleteMany({ where: { userId: "klb-dev-live", createdAt: { gte: started }, title: { contains: "스트림 키" } } }).catch(() => {});
      await db.setting.deleteMany({ where: { key: "livePoints.alert." + seller.id } }).catch(() => {});
      if (before) await db.sellerProfile.update({ where: { id: seller.id }, data: before }).catch(() => {});
    }
    await db.$disconnect();
  }
})();
