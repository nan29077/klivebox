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
const shipping = quick + ' [data-testid="live-shipping-field"]';
const review = quick + ' [data-testid="quick-live-review"]';
const ordered = '[role="dialog"] ol[aria-label="방송 상품 순서"]';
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
async function setField(page, field, text) {
  const input = await page.waitForSelector(quick + ' input[name="' + field + '"]', { visible: true });
  await input.click();
  await input.evaluate(el => el.select());
  await page.keyboard.press("Backspace");
  await page.keyboard.type(text);
}
async function chooseShipping(page, label) {
  await page.$eval(shipping, (field, label) => {
    [...field.querySelectorAll("button")].find(b => b.innerText.trim() === label).click();
  }, label);
  await page.waitForFunction((selector, label) =>
    document.querySelector(selector + ' button[aria-pressed="true"]')?.innerText.trim() === label, {}, shipping, label);
}
async function fitQuick(page) {
  const width = page.viewport().width;
  assert.ok(await page.$eval(quick, field => {
    const dlg = field.closest('[role="dialog"]');
    return [dlg, field, ...field.querySelectorAll('button,fieldset,dd')].every(el => el.scrollWidth <= el.clientWidth + 1);
  }), width + "px 빠른 등록 가로 넘침");
}
async function fill(page, name, defaults, price) {
  await page.waitForSelector(quick);
  await setField(page, "name", name);
  await setField(page, "basePrice", "125000");
  if (price) await setField(page, "livePrice", price);
  assert.equal(await page.$eval(quick + ' input[name="stock"]', el => el.value), "", "재고를 임의로 채우지 않음");
  if (price) {
    await invalidAmount(page, "stock", "", "재고를 입력");
    await invalidAmount(page, "stock", "0", "1 이상");
  }
  await setField(page, "stock", "24");
  await page.waitForSelector(shipping + ' button[aria-pressed="true"]');
  const selected = await page.$eval(shipping, field => ({
    mode: field.querySelector('button[aria-pressed="true"]').innerText.trim(),
    fee: field.querySelector('input[name="shippingFee"]')?.value || "",
    threshold: field.querySelector('input[name="freeShippingThreshold"]')?.value || "",
  }));
  assert.deepEqual(selected, {
    mode: defaults.freeShippingThreshold ? "조건부 무료배송" : defaults.shippingFee ? "유료배송" : "무료배송",
    fee: defaults.shippingFee ? String(defaults.shippingFee) : "",
    threshold: defaults.freeShippingThreshold ? String(defaults.freeShippingThreshold) : "",
  }, "상품별 수정과 관계없이 화면을 열 때 셀러 기본 배송 조건을 적용");
  await fitQuick(page);
}
async function invalidAmount(page, field, value, message) {
  await setField(page, field, value);
  await click(page, "등록 내용 확인");
  await page.waitForFunction((selector, message) =>
    document.querySelector(selector)?.closest('[role="dialog"]').querySelector('[role="alert"]')?.innerText.includes(message),
    {}, quick, message);
  assert.equal(await page.$(review), null);
}
async function preview(page, name, expected) {
  await click(page, "등록 내용 확인");
  await page.waitForSelector(review, { visible: true });
  const text = await page.$eval(review, el => el.innerText.replace(/\s+/g, " "));
  for (const value of [name, "125,000원", "24개", ...expected]) {
    assert.ok(text.includes(value), "등록 전 확인 누락 " + value + " / " + text);
  }
  assert.equal(await db.product.count({ where: { name } }), 0, "확인 단계에서는 상품을 만들지 않음");
  await fitQuick(page);
}
async function submit(page, label, fee, threshold = null) {
  const result = page.waitForResponse(r => r.url() === origin + "/api/products/register" && r.request().method() === "POST");
  await click(page, label);
  const response = await result;
  const data = await response.json();
  assert.equal(response.status(), 200, data.error);
  await page.waitForSelector(quick, { hidden: true });
  const row = await db.product.findUniqueOrThrow({ where: { id: data.product.id },
    select: { totalStock: true, shippingFee: true, freeShipping: true, freeShippingThreshold: true } });
  assert.equal(row.totalStock, 24);
  assert.equal(Number(row.shippingFee), fee);
  assert.equal(row.freeShipping, fee === 0);
  assert.equal(row.freeShippingThreshold == null ? null : Number(row.freeShippingThreshold), threshold);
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
    const first = await post(host, "/api/products/register", {
      name: firstName, basePrice: 12345678, stock: 20, shippingFee: 4200, freeShipping: false, freeShippingThreshold: 100000,
    });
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
    const defaults = await host.evaluate(async () => (await (await fetch("/api/seller/live/assistant/command", { cache: "no-store" })).json()).shippingDefaults);
    assert.ok(defaults && Number.isInteger(defaults.shippingFee), "셀러 기본 배송 조건을 조회할 수 있어야 함");
    await host.$eval(controls, node => node.scrollIntoView({ block: "center" }));
    await snapshot(host, "dashboard");
    await host.click(controls + " button:nth-child(2)");
    const secondName = "여성 울 니트 특별 구성 " + tag;
    await fill(host, secondName, defaults, "89000");
    await chooseShipping(host, "조건부 무료배송");
    await invalidAmount(host, "shippingFee", "0", "배송비");
    await invalidAmount(host, "shippingFee", "1000000", "배송비");
    await setField(host, "shippingFee", "3000");
    await invalidAmount(host, "freeShippingThreshold", "0", "무료배송 기준");
    await invalidAmount(host, "freeShippingThreshold", "100000000", "무료배송 기준");
    await setField(host, "freeShippingThreshold", "150000");
    await snapshot(host, "quick");
    await preview(host, secondName, ["89,000원", "바로 소개", "3,000원", "150,000원 이상 무료배송"]);
    await click(host, "수정하기");
    await setField(host, "shippingFee", "3500");
    for (const width of [320, 375, 430]) {
      await host.setViewport({ width, height: width === 320 ? 640 : 812, isMobile: true, hasTouch: true });
      await fitQuick(host);
      await snapshot(host, "shipping-" + width);
    }
    await host.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await preview(host, secondName, ["89,000원", "바로 소개", "3,500원", "150,000원 이상 무료배송"]);
    await snapshot(host, "review");
    const secondId = await submit(host, "등록하고 바로 소개", 3500, 150000);
    console.log("통과 · 기본 배송 조건 자동 적용, 배송비·기준액 범위 검사, 확인 후 수정, 조건부 무료배송 저장");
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
    await host.$eval(ordered + " li:nth-child(2)", row => [...row.querySelectorAll("button")].find(b => b.innerText.trim() === "가격 수정").click());
    await host.waitForSelector('[aria-label="방송 특가"]');
    await host.type('[aria-label="방송 특가"]', "79000");
    await click(host, "가격 저장");
    await host.waitForSelector('[aria-label="방송 특가"]', { hidden: true });
    await host.click('[data-testid="quick-product-manage"]');
    const thirdName = "방송 목록 추가 " + tag;
    await fill(host, thirdName, defaults);
    await chooseShipping(host, "유료배송");
    await setField(host, "shippingFee", "3000");
    await click(host, "목록에만 추가");
    await preview(host, thirdName, ["목록에만 추가", "3,000원"]);
    const thirdId = await submit(host, "등록하고 방송에 추가", 3000);
    assert.match(await host.$eval(ordered + " li:nth-child(2)", el => el.innerText), /79,000원/);
    const saved = () => db.liveStreamProduct.findMany({ where: { liveStreamId: live.id }, orderBy: { sortOrder: "asc" } });
    let rows = await saved();
    assert.deepEqual(rows.map(r => r.productId), [firstId, secondId, thirdId]);
    assert.deepEqual(rows.filter(r => r.isActive).map(r => r.productId), [secondId]);
    assert.equal(Number(rows[0].livePrice), 79000);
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
    await host.click(ordered + ' li:nth-child(3) button[title="지금 소개"]');
    await host.waitForSelector(ordered + ' li:nth-child(3) button[title="소개 종료"]');
    await click(host, "상품 업데이트");
    await host.waitForSelector(ordered, { hidden: true });
    rows = await saved();
    assert.equal(rows[1].isVisible, false);
    assert.deepEqual(rows.filter(r => r.isActive).map(r => r.productId), [thirdId]);
    await host.click(controls + " button:nth-child(2)");
    const fourthName = "시청 화면에서 등록 " + tag;
    await fill(host, fourthName, defaults);
    await chooseShipping(host, "무료배송");
    await preview(host, fourthName, ["바로 소개", "무료배송"]);
    const fourthId = await submit(host, "등록하고 바로 소개", 0);
    rows = await saved();
    assert.deepEqual(rows.map(r => r.sortOrder), [0, 1, 2, 3]);
    assert.deepEqual(rows.filter(r => r.isActive).map(r => r.productId), [fourthId]);
    assert.equal(rows[1].isVisible, false);
    const fifth = await add(host, { feature: false });
    assert.equal(fifth.status, 200);
    await studio.waitForFunction(tag => {
      const items = document.querySelectorAll('[data-testid="broadcast-products"] ol li');
      return items.length === 5 && items[4].innerText.includes("점검 상품 " + tag)
        && items[4].innerText.trim().startsWith("5");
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
    if (live) await db.setting.deleteMany({ where: { key: "live.productHistory." + live.id } });
    if (live) await db.liveStream.deleteMany({ where: { id: live.id, sellerId: seller.id, title: { endsWith: tag } } });
    if (seller) await db.product.deleteMany({ where: { sellerId: seller.id, name: { endsWith: tag } } });
    await db.$disconnect();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
