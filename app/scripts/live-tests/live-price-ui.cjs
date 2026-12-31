// 방송 특가 화면 점검(실제 브라우저) — 방송 화면 → 상품 상세 → 결제 화면까지 같은 값이 보이는지,
// 방송 화면에서 장바구니 담기와, PC 구매창의 수량·바로 구매가 이어지는지 확인한다.
// 별도 로컬 DB + 로컬 Next 서버에서만 실행한다(운영 DB 주소면 바로 멈춤). 실행:
//   KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1/… SIM_BASE=http://localhost:3099 AUTH_SECRET=<서버와 같은 값> \
//   CHROME_PATH=/usr/bin/google-chrome node scripts/live-tests/live-price-ui.cjs
require("../klivebox-sim-guard.cjs");
const { randomUUID } = require("node:crypto");
const puppeteer = require("puppeteer-core");
const { PrismaClient } = require("../../src/generated/prisma");

const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("화면 점검은 로컬 DB에서만 실행합니다.");
const BASE = process.env.SIM_BASE || "http://localhost:3099";
const SECRET = process.env.AUTH_SECRET || "";
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const db = new PrismaClient();
const TAG = "LPUI" + randomUUID().slice(0, 8);

let pass = 0, fail = 0;
const ok = (cond, label, detail) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail === undefined ? "" : String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (target) => target.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
async function waitText(target, word, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await textOf(target)).includes(word)) return true; } catch {}
    await sleep(300);
  }
  return false;
}
// 글자가 정확히 맞는 버튼 누르기(보이는 것만)
async function clickButton(target, label) {
  return target.evaluate((label) => {
    const els = [...document.querySelectorAll("button")].filter((b) => b.innerText.replace(/\s+/g, " ").trim().startsWith(label) && b.offsetParent !== null && !b.disabled);
    if (!els.length) return false;
    els[els.length - 1].click();
    return true;
  }, label);
}
const visibleButtons = (target, label) =>
  target.evaluate((label) => [...document.querySelectorAll("button")].filter((b) => b.offsetParent !== null && b.innerText.replace(/\s+/g, " ").trim() === label).length, label);
const cartAddButtons = (target) =>
  target.evaluate(() => [...document.querySelectorAll('button[title="장바구니 담기"]')].filter((b) => b.offsetParent !== null).length);

async function seed() {
  const mk = (role, label) => db.user.create({ data: { role, name: `${TAG}-${label}`, email: `${TAG}-${label}@sim.invalid` } });
  const uSeller = await mk("SELLER", "seller");
  const uBuyer = await mk("BUYER", "buyer");
  const seller = await db.sellerProfile.create({ data: { userId: uSeller.id, slug: `${TAG}-s`.toLowerCase(), shopName: `${TAG} 샵`, featureLiveCommerce: true, isApproved: true } });
  await db.buyerProfile.create({ data: { userId: uBuyer.id } });
  // 구독(메인 셀러) 기능이 있는 서비스에서는 구매자가 셀러를 고른 상태여야 상품 화면에 들어갈 수 있다
  if (db.sellerSubscription) await db.sellerSubscription.create({ data: { userId: uBuyer.id, sellerId: seller.id } }).catch((e) => console.log("  (구독 시험 데이터 생략)", String(e.message).slice(0, 120)));
  const product = await db.product.create({
    data: { name: `${TAG} 특가상품`, slug: `${TAG}-p1`.toLowerCase(), basePrice: 30000, isActive: true, isApproved: true, totalStock: 100, freeShipping: true, shippingFee: 0, sellerId: seller.id, description: "방송 특가 화면 점검용" },
  });
  const plain = await db.product.create({
    data: { name: `${TAG} 일반상품`, slug: `${TAG}-p2`.toLowerCase(), basePrice: 12000, isActive: true, isApproved: true, totalStock: 100, freeShipping: true, shippingFee: 0, sellerId: seller.id },
  });
  const code = TAG.toLowerCase().slice(-8);
  const live = await db.liveStream.create({
    data: {
      sellerId: seller.id, title: `${TAG} 방송`, status: "LIVE", startedAt: new Date(), shareCode: code, platform: "YOUTUBE",
      externalUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
      products: { create: [{ productId: product.id, sortOrder: 0, isActive: true, livePrice: 25000 }, { productId: plain.id, sortOrder: 1, isActive: false }] },
    },
  });
  return { uBuyer, seller, product, plain, live, code };
}

async function buyerCookie(user) {
  const { encode } = await import("next-auth/jwt");
  return encode({ token: { sub: user.id, role: "BUYER", name: "구매자", email: user.email, mfaVerified: true, sellerSlug: null }, secret: SECRET, salt: "klivebox.session" });
}

async function checkLiveRecovery(browser, s, token) {
  const page = await browser.newPage();
  try {
    await page.setCookie({ name: "klivebox.session", value: token, url: BASE });
    await page.setRequestInterception(true);
    let reads = 0;
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname === "/api/live" && url.searchParams.get("mode") === "detail") {
        reads++;
        if (reads === 1 || reads === 3) return req.abort("failed");
        if (reads === 5) return req.respond({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "종료된 방송" }) });
      }
      return req.url().startsWith(BASE) || ["data:", "blob:"].includes(url.protocol) ? req.continue() : req.abort();
    });
    await page.goto(`${BASE}/live/${s.code}/watch`, { waitUntil: "domcontentloaded", timeout: 120000 });
    ok(await waitText(page, "다시 시도") && await clickButton(page, "다시 시도"), "첫 요청 실패 뒤 다시 시도");
    ok(await waitText(page, s.product.name), "재시도 후 방송과 상품 복구");
    const until = Date.now() + 30000;
    while (reads < 3 && Date.now() < until) await sleep(100);
    await sleep(300);
    ok(reads === 3 && (await textOf(page)).includes(s.product.name), "갱신 실패 중에도 기존 상품 유지");
    await page.waitForResponse(r => r.url().includes("/api/live?mode=detail") && r.ok(), { timeout: 20000 });
    ok((await textOf(page)).includes(s.product.name), "다음 정상 응답 후에도 방송 유지");
    ok(await waitText(page, "종료된 방송", 20000) && !(await textOf(page)).includes(s.product.name), "404 응답 후 이전 방송 표시 해제");
  } finally {
    await page.close();
  }
}

async function openWatch(browser, token, s, viewport, ua, ended = false) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  if (ua) await page.setUserAgent(ua);
  // 외부 주소(유튜브·글꼴 등)는 막는다 — 이 점검은 우리 화면만 본다
  await page.setRequestInterception(true);
  page.on("request", (req) => (req.url().startsWith(BASE) || req.url().startsWith("data:") || req.url().startsWith("blob:") ? req.continue() : req.abort()));
  await page.setCookie({ name: "klivebox.session", value: token, url: BASE, httpOnly: true });
  await page.goto(`${BASE}/live/${s.code}/watch`, { waitUntil: "domcontentloaded", timeout: 120000 });
  // 끝난 방송은 소개 중 상품이 없어 [라이브상품] 목록을 열어야 상품이 보인다
  if (ended && (await waitText(page, "방송 종료", 120000))) await clickButton(page, "라이브상품");
  const loaded = await waitText(page, s.product.name, ended ? 15000 : 120000);
  return { page, loaded };
}
const buyFrame = async (page) => {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    const f = page.frames().find((fr) => fr !== page.mainFrame() && /\/products\/|\/checkout/.test(fr.url()));
    if (f) return f;
    await sleep(300);
  }
  return null;
};
const iframeSrc = (page) => page.evaluate(() => document.querySelector('iframe[title="상품 상세"]')?.getAttribute("src") || "");
// 상품 상세의 구매하기를 눌러 결제 화면으로 넘어갈 때까지 기다린다(화면 준비 전 누른 경우를 대비해 다시 누름)
async function goCheckout(page, frame) {
  const end = Date.now() + 120000;
  let clicked = false;
  while (Date.now() < end) {
    const cf = page.frames().find((fr) => /\/checkout\?/.test(fr.url()));
    if (cf) return { clicked, cf };
    try { if (await clickButton(frame, "구매하기")) clicked = true; } catch {}
    await sleep(2500);
  }
  return { clicked, cf: null };
}

async function main() {
  if (!SECRET) throw new Error("AUTH_SECRET 가 필요합니다(서버와 같은 값).");
  const s = await seed();
  const token = await buyerCookie(s.uBuyer);
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu", "--no-proxy-server", "--disable-dev-shm-usage"] });
  try {
    await checkLiveRecovery(browser, s, token);
    console.log("\n[휴대폰] 방송 화면 → 상품 상세 → 결제 화면");
    {
      const { page, loaded } = await openWatch(browser, token, s, { width: 390, height: 844, isMobile: true, hasTouch: true },
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
      ok(loaded, "방송 화면이 열리고 상품이 보임");
      const t = await textOf(page);
      ok(t.includes("25,000원"), "방송 화면 상품 카드: 특가 25,000원", t.slice(0, 300));
      ok((await cartAddButtons(page)) > 0, "방송 화면에 장바구니 담기 버튼 표시");
      const buyParentKids = await page.evaluate(() => {
        const b = [...document.querySelectorAll("button")].filter((x) => x.offsetParent !== null && x.innerText.trim() === "구매하기");
        return b.map((x) => x.parentElement.querySelectorAll(":scope > button").length);
      });
      ok(buyParentKids.length > 0 && buyParentKids.every((n) => n >= 2), "구매하기 옆에 장바구니 버튼 표시", buyParentKids);
      ok(await clickButton(page, "구매하기"), "구매하기 누름");
      const frame = await buyFrame(page);
      const src = await iframeSrc(page);
      ok(!!frame && src.includes(`live=${s.live.id}`) && src.includes("from=live") && src.includes(`sellerId=${s.seller.id}`) && !src.includes("qty="), "상품 상세 창 주소에 방송 ID 포함", src);
      ok(!!frame && (await waitText(frame, "방송 특가")), "상품 상세: 방송 특가 표시");
      const ft = frame ? await textOf(frame) : "";
      ok(ft.includes("25,000원") && ft.includes("30,000원") && ft.includes("17%"), "상품 상세: 25,000원 · 정가 30,000원 · 17%", ft.slice(0, 300));
      ok((await visibleButtons(frame, "장바구니")) > 0, "방송에서 연 상품 상세: 장바구니 버튼 표시");
      const { clicked, cf } = await goCheckout(page, frame);
      ok(clicked, "상품 상세의 구매하기 누름");
      ok(!!cf && cf.url().includes(`live=${s.live.id}`) && cf.url().includes("quantity=1"), "결제 화면으로 이동(방송 ID·수량 1 포함)", cf?.url());
      ok(!!cf && (await waitText(cf, "방송 특가", 90000)), "결제 화면: 방송 특가 표시");
      const ct = cf ? await textOf(cf) : "";
      ok(ct.includes("25,000원") && ct.includes("30,000원"), "결제 화면: 25,000원 결제, 정가 30,000원은 취소선으로 안내", ct.slice(0, 400));
      await page.close();
    }

    console.log("\n[PC] 방송 화면 → 구매창(수량 2) → 바로 구매 → 결제 화면");
    {
      const { page, loaded } = await openWatch(browser, token, s, { width: 1440, height: 900 }, null);
      ok(loaded, "방송 화면이 열리고 상품이 보임");
      ok((await cartAddButtons(page)) > 0, "방송 화면 상품 목록·소개 바에 장바구니 담기 버튼 표시");
      // 상품 줄(이름이 들어 있는 클릭 가능한 줄) 누르기 → PC 구매창
      const opened = await page.evaluate((name) => {
        const all = [...document.querySelectorAll("button, div")].filter((el) => el.offsetParent !== null && el.innerText && el.innerText.includes(name) && el.innerText.includes("25,000원"));
        const btns = all.filter((el) => el.tagName === "BUTTON" && el.innerText.trim() === "구매하기");
        const buy = [...document.querySelectorAll("button")].filter((b) => b.offsetParent !== null && b.innerText.trim() === "구매하기");
        if (buy.length) { buy[0].click(); return "buy"; }
        const row = all.sort((a, b) => a.innerText.length - b.innerText.length)[0];
        if (row) { row.click(); return "row"; }
        return btns.length ? "x" : "";
      }, s.product.name);
      ok(!!opened && (await waitText(page, "예상 결제액", 30000)), "PC 구매창이 열림", opened);
      let t = await textOf(page);
      ok(t.includes("바로 구매") && (await visibleButtons(page, "장바구니")) > 0, "PC 구매창: 바로 구매와 장바구니 버튼 표시");
      const plus = await page.evaluate((name) => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.offsetParent !== null && !b.disabled && b.getAttribute("aria-label") === `${name} 수량 늘리기`);
        btn?.click();
        return !!btn;
      }, s.product.name);
      // 예상액은 서버 견적을 받아 표시하므로 기다린다
      const estimated = await waitText(page, "예상 결제액 50,000원", 15000);
      t = await textOf(page);
      ok(plus && estimated, "수량 2 → 예상 결제액 50,000원(특가 × 2)", t.slice(t.indexOf("예상 결제액"), t.indexOf("예상 결제액") + 60));
      ok(await clickButton(page, "바로 구매"), "바로 구매 누름");
      const frame = await buyFrame(page);
      const src = await iframeSrc(page);
      ok(!!frame && src.includes(`live=${s.live.id}`) && src.includes("qty=2"), "상품 상세 창이 열리고 방송 ID·수량 2 가 넘어감", src);
      ok(!(await textOf(page)).includes("예상 결제액"), "PC 구매창은 닫힘");
      ok(!!frame && (await waitText(frame, "방송 특가")), "상품 상세: 방송 특가 표시");
      const { clicked, cf } = await goCheckout(page, frame);
      ok(clicked, "상품 상세의 구매하기 누름");
      ok(!!cf && cf.url().includes("quantity=2") && cf.url().includes(`live=${s.live.id}`), "결제 화면으로 이동(수량 2·방송 ID 포함)", cf?.url());
      ok(!!cf && (await waitText(cf, "방송 특가", 90000)), "결제 화면: 방송 특가 표시");
      const ct = cf ? await textOf(cf) : "";
      ok(ct.includes("50,000원"), "결제 화면: 25,000 × 2 = 50,000원", ct.slice(0, 400));
      await page.close();
    }

    console.log("\n[방송 안내·셀러샵] 특가가 보이는 곳의 링크");
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 844, isMobile: true });
      await page.setRequestInterception(true);
      page.on("request", (req) => (req.url().startsWith(BASE) || req.url().startsWith("data:") ? req.continue() : req.abort()));
      await page.setCookie({ name: "klivebox.session", value: token, url: BASE, httpOnly: true });
      await page.goto(`${BASE}/live/${s.code}`, { waitUntil: "domcontentloaded", timeout: 120000 });
      ok(await waitText(page, s.product.name, 120000), "방송 안내 화면이 열림");
      const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href*="/products/"]')].map((a) => a.getAttribute("href")));
      const special = hrefs.filter((h) => h.includes(`/products/`) && h.includes("live="));
      ok(special.length > 0 && special.every((h) => h.includes(`live=${s.live.id}`) && h.includes(`sellerId=${s.seller.id}`)), "방송 안내: 특가 상품 링크에 방송 ID·셀러 ID 포함", hrefs);
      // K 라이브 박스는 방송 중이면 특가 없는 상품 링크에도 방송 출처(from=live·live=)를 붙인다(주문 출처 집계용). 가격은 정가 그대로.
      ok(hrefs.some((h) => h.startsWith(`/products/${s.plain.id}?sellerId=${s.seller.id}`)), "방송 안내: 특가 없는 상품도 셀러 링크로 연결", hrefs);
      await page.goto(`${BASE}/shop/${s.seller.slug}`, { waitUntil: "domcontentloaded", timeout: 120000 });
      const shopLoaded = await waitText(page, s.seller.shopName, 120000);
      await clickButton(page, "현재 라이브 중 상품");
      await sleep(800);
      const shopHrefs = await page.evaluate(() => [...document.querySelectorAll('a[href*="/products/"]')].map((a) => a.getAttribute("href")));
      const withLive = shopHrefs.filter((h) => h.includes("live="));
      // 방송 회차별 장바구니 때문에 특가가 없는 방송 상품도 방송 ID 를 함께 넘긴다
      ok(shopLoaded && withLive.length === shopHrefs.length && withLive.every((h) => h.includes(`live=${s.live.id}`)) && [s.product.id, s.plain.id].every((id) => withLive.some((h) => h.includes(id))), "셀러샵 '현재 라이브 중 상품': 방송 상품 링크마다 방송 ID 포함", shopHrefs);
      await page.close();
    }

    console.log("\n[방송 종료 후] 24시간 특가 유예, 그 뒤 정가");
    {
      // 구매 창을 열어 둔 채 방송이 끝나는 경우 — 열려 있던 창(결제 중일 수 있음)은 그대로여야 한다
      const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
      const open = await openWatch(browser, token, s, { width: 390, height: 844, isMobile: true, hasTouch: true }, MOBILE_UA);
      await clickButton(open.page, "구매하기");
      await buyFrame(open.page);
      const srcBefore = await iframeSrc(open.page);
      await db.liveStream.update({ where: { id: s.live.id }, data: { status: "ENDED", endedAt: new Date() } });
      await sleep(13000); // 시청 화면이 새 상태(방송 종료)를 받아올 때까지
      const srcAfter = await iframeSrc(open.page);
      ok(srcBefore.includes(`live=${s.live.id}`) && srcAfter === srcBefore, "구매 창을 연 뒤 방송이 끝나도 열려 있던 창의 주소는 바뀌지 않음(결제 중 화면 유지)", { srcBefore, srcAfter });
      await open.page.close();
      const { page, loaded } = await openWatch(browser, token, s, { width: 390, height: 844, isMobile: true, hasTouch: true },
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", true);
      const t = loaded ? await textOf(page) : "";
      // 끝난 뒤 24시간은 특가로 살 수 있다(LIVE_PRICE_GRACE_MINUTES) — 방송 화면도 특가를 보여 준다
      ok(loaded && t.includes("25,000원"), "끝난 지 24시간 안: 방송 화면에 특가 25,000원 유지", t.slice(0, 300));
      await page.close();
      await db.liveStream.update({ where: { id: s.live.id }, data: { endedAt: new Date(Date.now() - (24 * 60 + 1) * 60_000) } });
      await sleep(2500); // 방송 정보 짧은 캐시(2초)가 지나도록
      const late = await openWatch(browser, token, s, { width: 390, height: 844, isMobile: true, hasTouch: true }, MOBILE_UA, true);
      const t2 = late.loaded ? await textOf(late.page) : "";
      ok(late.loaded && t2.includes("30,000원") && !t2.includes("25,000원"), "끝난 지 24시간 뒤: 정가 30,000원만 보임", t2.slice(0, 300));
      await late.page.close();
    }
  } finally {
    await browser.close();
  }
}

main()
  .catch((e) => { fail++; console.error("화면 점검 오류:", e); })
  .finally(async () => {
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
    await db.$disconnect();
    process.exit(fail ? 1 : 0);
  });
