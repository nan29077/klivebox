const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 로컬 개발 서버에서 node --env-file=.env scripts/live-tests/live-quick-product-ui.cjs
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../../src/generated/prisma");

const origin = "http://127.0.0.1:3099";
assert.equal(databaseUrl.pathname, "/klivebox_dev");
assert.equal(process.env.AUTH_URL, origin);
const db = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const controls = '[data-testid="live-product-controls"]';
const quick = '[data-testid="quick-live-product"]';
const ordered = 'ol[aria-label="방송 상품 순서"]';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const goto = (page, path) => page.goto(origin + path, { waitUntil: "domcontentloaded", timeout: 120000 });

async function login(browser, account) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.setDefaultTimeout(90000);
  await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  page.on("request", req => {
    const url = new URL(req.url());
    if (url.origin === origin && /\/(active-game|notifications|chatbot)$/.test(url.pathname)) {
      req.respond({ status: 200, contentType: "application/json", body: "{}" });
    } else if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) req.continue();
    else req.abort();
  });
  page.on("pageerror", e => console.error(account, e.message.slice(0, 180)));
  await goto(page, "/api/auth/csrf");
  const userId = "klb-dev-" + account;
  const signedIn = await page.evaluate(async userId => {
    const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
    await fetch("/api/auth/callback/test-login", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
      body: new URLSearchParams({ userId, csrfToken, callbackUrl: "/" }),
    });
    return (await (await fetch("/api/auth/session")).json()).user?.id;
  }, userId);
  assert.equal(signedIn, userId, "전용 개발 서버의 테스트 계정 로그인을 확인해 주세요.");
  return page;
}

function post(page, path, body) {
  return page.evaluate(async (path, body) => {
    const res = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }, path, body);
}

async function click(page, label) {
  const button = await page.waitForFunction(text =>
    [...document.querySelectorAll("button")].reverse().find(b =>
      b.offsetWidth && !b.disabled && b.innerText.trim().startsWith(text)), {}, label);
  await button.asElement().click();
}
async function fill(page, name, price) {
  await page.waitForSelector(quick);
  const fields = await page.$$(quick + " input:not([type=file])");
  await fields[0].click();
  await page.keyboard.type(name);
  await fields[1].type("125000");
  if (price) await fields[2].type(price);
}
async function submit(page, label) {
  const result = page.waitForResponse(r => r.url() === origin + "/api/products/register" && r.request().method() === "POST");
  await click(page, label);
  const response = await result;
  const data = await response.json();
  assert.equal(response.status(), 200, data.error);
  await page.waitForSelector(quick, { hidden: true });
  return data.product.id;
}
async function snapshot(page, name) {
  if (!process.argv.includes("--shots")) return;
  await pause(250);
  await page.screenshot({ path: "tmp/live-quick-" + name + ".png" });
}

async function run() {
  let browser, live, seller;
  try {
    browser = await puppeteer.launch({
      headless: true, executablePath: process.env.CHROME_PATH || undefined,
      args: ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run"],
    });
    const host = await login(browser, "live");
    const buyer = await login(browser, "buyer");
    const other = await login(browser, "group");
    seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
    assert.equal(await db.liveStream.count({ where: { sellerId: seller.id, status: "LIVE" } }), 0, "개발 셀러의 방송이 진행 중이에요.");
    const firstName = "프리미엄 겨울 한정 구성 캐시미어 가디건 롱슬리브 레이어드 세트 " + tag;
    const first = await post(host, "/api/products/register", { name: firstName, basePrice: 12345678, stock: 20 });
    assert.equal(first.status, 200, first.data.error);
    const firstId = first.data.product.id;
    const created = await post(host, "/api/live", { action: "create", title: "라이브 상품 등록 점검 " + tag, productIds: [firstId] });
    assert.equal(created.status, 200, created.data.error);
    live = created.data.live;
    const target = { liveId: live.id, feature: true, livePrice: 9800 };
    const add = (page, options) => post(page, "/api/products/register", {
      name: "점검 상품 " + tag, basePrice: 10000, stock: 7, liveTarget: { ...target, ...options },
    });
    assert.equal((await add(host, {})).status, 409);
    // 방송 시작 알림을 발송하지 않고 방금 만든 점검 방송만 진행 상태로 바꾼다.
    await db.liveStream.update({ where: { id: live.id }, data: { status: "LIVE", startedAt: new Date() } });
    assert.equal((await add(other, {})).status, 403);
    assert.equal((await add(buyer, {})).status, 403);
    assert.equal((await add(host, { livePrice: 10000 })).status, 400);
    assert.equal(await db.product.count({ where: { name: "점검 상품 " + tag } }), 0);
    console.log("통과 · 예정 방송 소개 차단, 소유자 및 특가 검증, 실패 시 미등록");

    const watch = "/live/" + live.shareCode + "/watch";
    await goto(host, "/seller/live");
    await host.waitForSelector(controls + " button:nth-child(2)", { visible: true, timeout: 60000 });
    await goto(buyer, watch);
    await buyer.waitForFunction(name => document.body.innerText.includes(name), { timeout: 60000 }, firstName);
    await goto(other, watch);
    await other.waitForFunction(name => document.body.innerText.includes(name), {}, firstName);
    await pause(500);
    for (const page of [buyer, other]) {
      assert.equal(await page.$(controls), null);
      const canManage = await page.evaluate(async id => (await (await fetch("/api/live?mode=product_access&liveId=" + id)).json()).canManage, live.id);
      assert.equal(canManage, false);
    }
    await other.close();
    console.log("통과 · 구매자와 다른 셀러에게 관리 버튼 미표시");

    await host.bringToFront();
    await host.$eval(controls, node => node.scrollIntoView({ block: "center" }));
    await snapshot(host, "dashboard");
    await host.click(controls + " button:nth-child(2)");
    const secondName = "여성 울 니트 특별 구성 " + tag;
    await fill(host, secondName, "89000");
    await snapshot(host, "quick");
    const secondId = await submit(host, "등록하고 바로 소개");
    const start = Date.now();
    await buyer.waitForFunction(n => document.body.innerText.includes(n) && document.body.innerText.includes("89,000원"), { polling: 50, timeout: 30000 }, secondName);
    console.log("통과 · 방송 카드에서 등록한 특가 상품을 구매자가 새로고침 없이 확인", Date.now() - start, "ms");
    await snapshot(buyer, "buyer");
    await buyer.close();
    await host.waitForFunction(name => document.querySelector('[data-testid="broadcast-products"]')?.lastElementChild.innerText.includes(name), {}, secondName);
    await snapshot(host, "second");

    await host.click(controls + " button:first-child");
    await host.waitForSelector(ordered + " li:nth-child(2)");
    for (const width of [320, 375, 430]) {
      await host.setViewport({ width, height: width === 320 ? 640 : 812, isMobile: true, hasTouch: true });
      await pause(200);
      await snapshot(host, "manage-" + width);
      assert.ok(await host.$eval(ordered, ol => {
        const dlg = ol.closest('[role="dialog"]');
        return dlg.scrollWidth <= dlg.clientWidth && [...ol.querySelectorAll("li,button,p")].every(el => el.scrollWidth <= el.clientWidth + 1);
      }), width + "px 너비 초과");
    }
    await host.click('[aria-label="2번 위로 이동"]');
    await host.type('[aria-label="2번 방송 특가"]', "79000");
    await host.click('[data-testid="quick-product-manage"]');
    await fill(host, "방송 목록 추가 " + tag);
    await click(host, "목록에만 추가");
    const thirdId = await submit(host, "등록하고 방송에 추가");
    assert.equal(await host.$eval('[aria-label="2번 방송 특가"]', el => el.value), "79000");
    const saved = () => db.liveStreamProduct.findMany({ where: { liveStreamId: live.id }, orderBy: { sortOrder: "asc" } });
    let rows = await saved();
    assert.deepEqual(rows.map(r => r.productId), [firstId, secondId, thirdId]);
    assert.deepEqual(rows.filter(r => r.isActive).map(r => r.productId), [secondId]);
    assert.equal(rows[0].livePrice, null);
    await host.click(ordered + ' li:nth-child(2) button[aria-pressed="true"]');
    await click(host, "상품 업데이트");
    await host.waitForSelector(ordered, { hidden: true });
    rows = await saved();
    assert.deepEqual(rows.map(r => r.productId), [secondId, firstId, thirdId]);
    assert.equal(rows[1].isVisible, false);
    assert.equal(Number(rows[1].livePrice), 79000);
    console.log("통과 · 320/375/430px, 순서와 특가 편집 유지, 목록만 추가, 숨김 저장");

    const studio = await host.browserContext().newPage();
    await studio.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await goto(studio, "/seller/live");
    await studio.waitForSelector(controls);
    await host.bringToFront();
    await goto(host, watch);
    await host.waitForSelector(controls + " button:nth-child(2)", { visible: true });
    await snapshot(host, "watch");
    await host.click(controls + " button:first-child");
    await host.waitForSelector(ordered + " li:nth-child(3)");
    await host.click(ordered + ' li:nth-child(3) button[aria-pressed="false"]');
    await click(host, "상품 업데이트");
    await host.waitForSelector(ordered, { hidden: true });
    rows = await saved();
    assert.equal(rows[1].isVisible, false);
    assert.deepEqual(rows.filter(r => r.isActive).map(r => r.productId), [thirdId]);
    await host.click(controls + " button:nth-child(2)");
    await fill(host, "시청 화면에서 등록 " + tag);
    const fourthId = await submit(host, "등록하고 바로 소개");
    rows = await saved();
    assert.deepEqual(rows.map(r => r.sortOrder), [0, 1, 2, 3]);
    assert.deepEqual(rows.filter(r => r.isActive).map(r => r.productId), [fourthId]);
    assert.equal(rows[1].isVisible, false);
    const fifth = await add(host, { feature: false });
    assert.equal(fifth.status, 200);
    await studio.waitForFunction(tag => {
      const list = document.querySelector('[data-testid="broadcast-products"]');
      return list?.children.length === 5 && list.lastElementChild.innerText.includes("점검 상품 " + tag)
        && list.lastElementChild.firstElementChild.innerText === "5";
    }, { polling: 100, timeout: 20000 }, tag);
    await studio.$eval(controls, el => el.scrollIntoView({ block: "end" }));
    await snapshot(studio, "fifth");
    await studio.close();
    console.log("통과 · 별도로 열어 둔 방송 카드에 4번 다음 5번으로 자동 추가");
    await host.setViewport({ width: 1280, height: 800 });
    await host.waitForSelector(".lg\\:block " + controls, { visible: true });
    await snapshot(host, "desktop");
    await db.liveStream.update({ where: { id: live.id }, data: { status: "ENDED" } });
    assert.equal((await add(host, {})).status, 409);
    console.log("통과 · 시청 중 번호 관리와 등록, 숨긴 상품 보존, PC, 종료 방송 등록 차단");
  } catch (e) {
    if (browser) for (const [index, ctx] of browser.browserContexts().entries()) {
      const page = (await ctx.pages())[0];
      if (page?.url().startsWith(origin)) await snapshot(page, "failure-" + index).catch(() => {});
    }
    throw e;
  } finally {
    await browser?.close();
    if (live) await db.liveStream.deleteMany({ where: { id: live.id, sellerId: seller.id, title: { endsWith: tag } } });
    if (seller) await db.product.deleteMany({ where: { sellerId: seller.id, name: { endsWith: tag } } });
    await db.$disconnect();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
