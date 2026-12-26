const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// node --env-file=.env scripts/live-tests/live-watch-controls-ui.cjs
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../../src/generated/prisma");
const { randomUUID } = require("node:crypto");
const origin = "http://127.0.0.1:3099";
assert.equal(databaseUrl.pathname, "/klivebox_dev");
assert.equal(process.env.AUTH_URL, origin);
require("node:fs").mkdirSync("tmp", { recursive: true });
const db = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// 외부 영상 요청은 로컬 HTML로 응답하고 플레이어가 실제 받은 명령을 검사한다.
const player = `<!doctype html><body style="margin:0;background:linear-gradient(155deg,#102447,#091428);color:white">
<script>
window.commands=[];
addEventListener("message",e=>{
 const d=JSON.parse(e.data);
 if(d.event==="listening")parent.postMessage(JSON.stringify({event:"onReady"}),"*");
 if(d.event==="command")commands.push(d.func);
});
</script>`;
async function run() {
  let browser, live, product;
  const errors = [];
  try {
    const seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
    assert.equal(await db.liveStream.count({ where: { sellerId: seller.id, status: "LIVE" } }), 0);
    product = await db.product.create({ data: {
      sellerId: seller.id, slug: "watch-" + tag, name: "겨울 한정 니트 가디건 세트", basePrice: 69000, totalStock: 5, isApproved: true,
    } });
    live = await db.liveStream.create({ data: {
      sellerId: seller.id, shareCode: tag, title: "겨울 신상품 소개 · 라이브 단독 혜택", status: "LIVE", startedAt: new Date(),
      products: { create: { productId: product.id, sortOrder: 0, isVisible: true, isActive: true, livePrice: 49000 } },
    } });
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run"] });
    const page = await browser.newPage();
    page.setDefaultTimeout(90000);
    await page.setRequestInterception(true);
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => {
      const url = new URL(req.url());
      if (url.hostname === "www.youtube-nocookie.com") return req.respond({ status: 200, contentType: "text/html", body: player });
      if (url.origin === origin && /youtube-chat|youtube-sync|chatbot|active-game/.test(url.pathname)) {
        return req.respond({ status: 200, contentType: "application/json", body: "{}" });
      }
      if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) return req.continue();
      return req.abort();
    });
    // B11(2026-12-16): 비로그인 시청은 대문으로 보내므로 구매자 시험 계정으로 로그인한 뒤 본다.
    await page.goto(origin + "/api/auth/csrf", { waitUntil: "domcontentloaded" });
    const signedIn = await page.evaluate(async userId => {
      const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
      await fetch("/api/auth/callback/test-login", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
        body: new URLSearchParams({ userId, csrfToken, callbackUrl: "/" }),
      });
      return (await (await fetch("/api/auth/session")).json())?.user?.id;
    }, "klb-dev-buyer");
    assert.equal(signedIn, "klb-dev-buyer", "전용 개발 서버의 테스트 계정 로그인을 확인해 주세요.");
    const go = () => page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    const like = '[aria-label^="좋아요"]';
    const group = '[aria-label="영상 재생 조작"]';
    const snap = name => page.screenshot({ path: "tmp/watch-" + name + ".png" });
    const profile = async selector => {
      const avatar = await page.waitForFunction(selector => {
        const image = [...document.querySelectorAll(selector)].find(el => el.offsetWidth);
        return image?.complete && image.naturalWidth > 0 && image.currentSrc;
      }, {}, selector);
      return avatar.jsonValue();
    };
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(origin + "/live/" + tag, { waitUntil: "domcontentloaded" });
    const lobbyAvatar = await profile('header [data-testid="live-seller-avatar"]');
    await go();
    await page.waitForSelector(like, { visible: true });
    assert.equal(await profile('[data-testid="live-seller-avatar"]'), lobbyAvatar);
    assert.equal(await page.$(group), null);
    assert.equal(await page.$('[data-testid="live-product-controls"]'), null);
    await snap("waiting");
    console.log("통과 · 영상 대기 중 조작 숨김, 구매자에게 관리 버튼 숨김");
    await db.liveStream.update({ where: { id: live.id }, data: { externalUrl: "https://youtu.be/local_test1", platform: "YOUTUBE" } });
    await pause(2200);
    for (const [width, height] of [[2560, 950], [1280, 800], [1024, 600], [430, 900], [375, 812], [320, 568]]) {
      await page.setViewport({ width, height, isMobile: width < 1024, hasTouch: width < 1024 });
      await go();
      await page.waitForSelector(group, { visible: true });
      assert.equal(await profile('[data-testid="live-seller-avatar"]'), lobbyAvatar);
      await pause(350);
      await snap(width);
      const positions = await page.evaluate((group, like) => {
        const controls = [...document.querySelectorAll(group + " button, " + like)].filter(b => b.offsetWidth);
        return controls.map(b => {
          const r = b.getBoundingClientRect();
          return [b.getAttribute("aria-label"), Math.round(r.top), r.left >= 0 && r.right <= innerWidth &&
            b.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2))];
        });
      }, group, like);
      assert.equal(positions.length, 3);
      assert(positions.every(([,top,clickable]) => top < 150 && clickable), JSON.stringify(positions));
      assert.equal(await page.$eval("header h1", el => el.textContent), live.title);
      if (width < 1024) {
        const clear = await page.evaluate(() => {
          const cart = document.querySelector('header button[aria-label="장바구니"]');
          const menu = document.querySelector('[aria-label="방송 참여 메뉴"]');
          const rect = cart.getBoundingClientRect();
          return menu.getBoundingClientRect().top >= rect.bottom &&
            cart.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        });
        assert(clear, `${width}px에서 방송 제목 아래 참여 메뉴와 장바구니 겹침`);
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const click = async selector => width < 1024 ? page.tap(selector) : page.click(selector);
      for (const name of ["일시정지", "재생", "소리 끄기", "소리 켜기"]) await click('[aria-label="' + name + '"]');
      const frame = page.frames().find(f => f.url().includes("youtube-nocookie"));
      await frame.waitForFunction(() => ["pauseVideo", "playVideo", "mute", "unMute"].every(k => window.commands.includes(k)), { timeout: 10000 });
      // 좋아요는 계정당 한 번(2026-12-26) — 처음 누를 때만 서버로 보내고, 다시 들어와도 눌린 상태다
      if (width === 2560) {
        const sent = page.waitForResponse(r => r.url().endsWith("/" + tag + "/like") && r.request().method() === "POST");
        await click(like);
        const res = await sent;
        assert.equal(res.status(), 200);
        assert.equal((await res.json()).likeCount, 1);
      } else {
        await page.waitForFunction(q => [...document.querySelectorAll(q)].some(b => b.offsetWidth && b.getAttribute("aria-pressed") === "true"), {}, like);
        await click(like);
      }
      console.log("통과 ·", width, "재생·음소거·좋아요, 상단 좌표", positions.map(p => p[1]));
    }
    assert.equal((await db.liveStream.findUnique({ where: { id: live.id } })).likeCount, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (live) await db.liveStream.deleteMany({ where: { id: live.id, shareCode: tag } });
    if (product) await db.product.deleteMany({ where: { id: product.id, slug: "watch-" + tag } });
    await db.$disconnect();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
