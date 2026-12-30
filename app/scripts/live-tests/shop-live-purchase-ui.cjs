const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 로컬 개발 서버에서 실행: node --env-file=.env scripts/live-tests/shop-live-purchase-ui.cjs
// 크롬을 찾지 못하면 CHROME_PATH를 지정한다. 실제 주문이나 결제 요청은 보내지 않는다.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../../src/generated/prisma");

assert.equal(`${databaseUrl.protocol}//${databaseUrl.host}${databaseUrl.pathname}`,
  "mysql://127.0.0.1:43861/klivebox_dev", "K 라이브 박스 전용 로컬 DB만 허용합니다.");
assert(process.env.AUTH_SECRET, "개발 서버와 같은 AUTH_SECRET이 필요합니다.");
const base = "http://127.0.0.1:3099";
const db = new PrismaClient({ datasourceUrl: databaseUrl.href });
const run = "shopui-" + randomUUID().replaceAll("-", "").slice(0, 16);
const won = (price) => price.toLocaleString("ko-KR") + "원";
const card = (p) => `[data-testid="shop-live-product"][data-product-id="${p.id}"]`;

// 생성 도중 실패하면 함께 되돌리고, 완료한 경우에만 아래 정리 단계에 ID를 넘긴다.
async function prepare(tx) {
  const account = (role, name, key) => tx.user.create({ data: { role, name, email: `${run}-${key}@example.invalid` } });
  const buyer = await account("BUYER", "구매 점검", "buyer");
  await tx.address.create({ data: { userId: buyer.id, name: "구매 점검", phone: "01000000000", zipCode: "06236", address1: "서울 시험로 1", address2: "101호", isDefault: true } });
  await tx.buyerProfile.create({ data: { userId: buyer.id } });
  async function shop(key, shopName, shopDirectExpose = false) {
    const { id: userId } = await account("SELLER", shopName, key);
    return tx.sellerProfile.create({ data: {
      userId, shopName, slug: `${run}-${key}`, isApproved: true, featureLiveCommerce: true,
      shopSalesMode: "PRODUCTS", shopDirectExpose,
    } });
  }
  const manual = await shop("manual", "유튜브 단독 점검");
  // 통합 전 일반 상품 스위치만 켜 둔 샵도 간편 상품을 함께 보여야 한다.
  const seller = await shop("live", "연결 방송 점검", true);
  // 첫 로그인 셀러 선택을 마친 구매자여야 담은 뒤에도 같은 화면에 머문다.
  await tx.sellerSubscription.create({ data: { userId: buyer.id, sellerId: seller.id } });
  const products = [];
  async function product(owner, name, basePrice, shippingFee, extra = {}) {
    const row = await tx.product.create({ data: {
      sellerId: owner.id, name, slug: run + "-" + products.length, basePrice, priceModel: "SUPPLY",
      totalStock: 5, isActive: true, isApproved: true, shippingFee, freeShipping: !shippingFee, ...extra,
    } });
    products.push(row.id);
    if (row.isVoiceRegistered) {
      const url = `/name-card/${row.id}/test.png`;
      await tx.product.update({ where: { id: row.id }, data: {
        thumbnail: url, images: { create: { url, alt: name, sortOrder: 0 } },
      } });
    }
    await tx.sellerShopProduct.create({ data: { sellerId: owner.id, productId: row.id, isActive: true, isApproved: true } });
    return row;
  }
  const spoken = { isLiveOnly: true, isVoiceRegistered: true, nameCardDesign: 7 };
  const free = await product(manual, "여름 모자", 18000, 0, spoken);
  await tx.sellerProfile.update({ where: { id: manual.id }, data: {
    isManualLive: true, manualLiveProductIds: JSON.stringify([free.id]),
  } });
  const voice = await product(seller, "면 셔츠", 21000, 3000, spoken);
  const deal = await product(seller, "방송 가방", 32000, 2500, {
    freeShippingThreshold: 30000, thumbnail: "/klivebox/brand/v2-neon-studio/mark.svg",
  });
  const blue = await tx.productVariant.create({ data: { productId: deal.id, name: "블루", price: 32000, stock: 5 } });
  await tx.productVariant.create({ data: { productId: deal.id, name: "화이트", price: 32000, stock: 0 } });
  const empty = await product(seller, "품절 양말", 5000, 0, { totalStock: 0 });
  const closed = await product(seller, "판매 중지 수건", 6000, 0, { isActive: false });
  const regular = await product(seller, "상시 판매 지갑", 12000, 3000);
  await product(seller, "공동구매 전용", 11000, 0, { saleChannel: "GROUP" });
  const pending = await product(seller, "승인 대기", 10000, 0);
  await tx.sellerShopProduct.update({
    where: { sellerId_productId: { sellerId: seller.id, productId: pending.id } }, data: { isApproved: false },
  });
  const simple = await tx.directProduct.create({ data: {
    sellerId: seller.id, name: "간편 상품 머그컵", description: "옵션과 배송비 점검", stock: 4, price: 8000, shippingFee: 2000,
    options: JSON.stringify([{ name: "색상", values: [{ label: "파랑", addPrice: 1000 }, { label: "회색", soldOut: true }] }]),
  } });
  const sold = await tx.directProduct.create({ data: { sellerId: seller.id, name: "간편 상품 접시", stock: 0, price: 9000 } });
  await tx.directProduct.create({ data: { sellerId: seller.id, name: "판매 중지 간편 상품", stock: 1, price: 4000, isActive: false } });
  await tx.directProduct.create({ data: { sellerId: manual.id, name: "다른 샵의 간편 상품", stock: 1, price: 2000 } });
  const live = await tx.liveStream.create({ data: {
    sellerId: seller.id, shareCode: run, title: "셀러샵 구매 점검", platform: "YOUTUBE",
    status: "LIVE", startedAt: new Date(),
    products: { create: [voice, deal, empty, closed].map(({ id }, sortOrder) => ({
      productId: id, sortOrder, isVisible: true, isActive: id === voice.id, livePrice: id === deal.id ? 26000 : null,
    })) },
  } });
  return { buyer, manual, seller, live, products, free, voice, deal, blue, empty, closed, regular, simple, sold };
}

async function cleanup({ buyer, manual, seller, live, products }) {
  const users = [buyer.id, manual.userId, seller.userId];
  await db.$transaction([
    db.cartItem.deleteMany({ where: { userId: buyer.id, productId: { in: products } } }),
    db.sellerSubscription.deleteMany({ where: { userId: buyer.id } }),
    db.liveStream.deleteMany({ where: { id: live.id, sellerId: seller.id, shareCode: run } }),
    db.product.deleteMany({ where: { id: { in: products }, sellerId: { in: [manual.id, seller.id] } } }),
    db.user.deleteMany({ where: { id: { in: users }, email: { startsWith: run + "-" } } }),
  ]);
  assert.equal(await db.user.count({ where: { id: { in: users } } }), 0, "임시 계정 정리 확인");
}

async function check(browser, data) {
  const { buyer, manual, seller, live, free, voice, deal, blue, empty, closed, regular, simple, sold } = data;
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  const { encode } = await import("next-auth/jwt");
  const name = "klivebox.session";
  const value = await encode({ secret: process.env.AUTH_SECRET, salt: name, token: {
    sub: buyer.id, role: buyer.role, name: buyer.name, email: buyer.email, mfaVerified: true,
  } });
  await page.setCookie({ name, value, url: base, httpOnly: true });
  await page.evaluateOnNewDocument((slugs) => {
    for (const slug of slugs) sessionStorage.setItem("shop-addr-popup-" + slug, "1");
  }, [manual.slug, seller.slug]);

  // 외부 통신과 주문·결제를 막고, 쓰기는 점검 상품의 장바구니 담기만 허용한다.
  const forbidden = [];
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (["data:", "blob:", "about:"].includes(url.protocol)) return req.continue();
    if (url.origin !== base) return req.abort();
    // 결제 화면의 배송비 견적(quoteOnly)은 주문을 만들지 않으므로 허용한다.
    if (url.pathname === "/api/orders" && req.method() === "POST" && JSON.parse(req.postData() || "{}").quoteOnly === true) return req.continue();
    if (/^\/api\/(orders?|payments?)(\/|$)/.test(url.pathname)) {
      forbidden.push(url.pathname);
      return req.abort();
    }
    if (["GET", "HEAD"].includes(req.method())) return req.continue();
    if (url.pathname === "/api/cart" && req.method() === "POST") {
      const body = JSON.parse(req.postData() || "{}");
      if ([free, voice, deal, regular].some((p) => p.id === body.productId && p.sellerId === body.sellerId)) return req.continue();
    }
    return req.abort();
  });

  async function press(p, label, selector = "[data-product-buy-bar] button") {
    const button = await page.waitForFunction((query, text) =>
      [...document.querySelectorAll(query)].find((el) => !el.disabled && el.innerText.includes(text)),
      {}, selector, label);
    await button.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    assert(await button.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 && el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), p.name + " " + label + " 버튼 가림 또는 넘침");
    await button.click();
  }

  async function checkTabs(shop, p) {
    const tabs = '[data-testid="shop-product-tabs"] button';
    const labels = ["현재 라이브 중 상품", "지난 방송 상품"];
    if (shop.shopDirectExpose) labels.push("일반상품");
    await page.waitForSelector(tabs, { visible: true });
    await page.waitForSelector("main footer", { visible: true });
    assert.deepEqual(await page.$$eval(tabs, (buttons) => buttons.map((button) =>
      button.innerText.replace(/\d+$/, "").trim())), labels, shop.shopName + " 일반상품 스위치별 탭 구성");
    await page.waitForSelector(card(p), { visible: true });
    await press(p, labels[1], tabs);
    await page.waitForFunction(() => document.body.innerText.includes("지난 방송 상품이 없습니다"));
    await page.waitForSelector(card(p), { hidden: true });
    await press(p, labels[0], tabs);
    await page.waitForSelector(card(p), { visible: true });
    assert(!await page.evaluate(() => document.body.innerText.includes("지난 방송 상품이 없습니다")));
    console.log("통과 · 일반상품 탭", shop.shopDirectExpose ? "켬" : "끔", "·", labels.length, "개 탭, 지난 방송 없음 안내, 현재 방송 복귀");
  }

  async function checkBottom(label) {
    await page.waitForFunction(() => {
      const bar = document.querySelector("[data-product-action-bar]");
      const surface = bar?.closest(".public-app-surface,.hq-legacy");
      return surface && parseFloat(surface.style.getPropertyValue("--product-buy-height")) === bar.offsetHeight;
    });
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const bar = document.querySelector("[data-product-action-bar]").getBoundingClientRect();
      const end = document.querySelector("#product-tabs") ?? document.querySelector("[data-product-detail]");
      return {
        gap: Math.round(bar.top - end.getBoundingClientRect().bottom),
        footer: !!document.querySelector("main ~ footer"),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert(!result.footer && Math.abs(result.gap) <= 2 && result.overflow <= 1, label + " " + JSON.stringify(result));
    return result.gap;
  }

  // 셀러샵 쿠키가 있으면 공통 푸터가 원래 생략되므로, 샵에 들어가기 전에 직접 주소로 비교한다.
  async function checkFooters() {
    for (const [query, width] of [["", 1280], ["?ref=" + seller.slug, 390], ["?embedded=true", 320], ["?from=live", 390]]) {
      await page.setViewport({ width, height: 770 });
      const gaps = [];
      for (const item of [voice, deal]) {
        const url = base + "/products/" + item.id + query;
        const response = await page.goto(url, { waitUntil: "load", timeout: 120000 });
        assert.equal(response.status(), 200);
        await page.waitForSelector(item === voice ? "[data-voice-product]" : ".gallery-strip img", { visible: true });
        gaps.push(await checkBottom(item.name + " " + query));
      }
      console.log("통과 · 음성·일반 상품 푸터 제거", query || "직접 주소", width + "px · 하단 간격", gaps);
    }
  }

  async function openDetail(shop, p, width, dealId = null, reason = null) {
    await page.setViewport({ width, height: 820 });
    // 초기 HTML을 로그인 상태에 맞춰 다시 그린 뒤 카드와 실제 클릭 위치를 확인한다.
    const [response] = await Promise.all([
      page.goto(base + "/shop/" + shop.slug, { waitUntil: "domcontentloaded", timeout: 120000 }),
      page.waitForResponse((r) => r.url() === base + "/api/auth/session" && r.ok(), { timeout: 120000 }),
    ]);
    assert.equal(response.status(), 200);
    await page.waitForFunction((slug) => document.cookie.split("; ").some((cookie) =>
      cookie.startsWith("klb_shop=") && decodeURIComponent(cookie).includes(slug)), {}, shop.slug);
    if (p === free || p === voice) await checkTabs(shop, p);
    if (p === regular) await press(p, "일반상품", '[data-testid="shop-product-tabs"] button');
    const selector = p === regular ? `[data-testid="shop-product"][data-product-id="${p.id}"]` : card(p);
    await page.waitForSelector(selector);
    const snapshot = await page.$eval(selector, (el) => ({
      text: el.innerText,
      actions: [...el.querySelectorAll('a,button,select,input,[role="button"]')].map((control) => control.innerText.trim()),
      href: el.querySelector("a")?.href,
      labels: [...el.querySelectorAll("span")].map((span) => span.innerText.trim()),
    }));
    assert.deepEqual(snapshot.actions, ["자세히 보기"], p.name + " 카드에서 상세 링크만 허용");
    assert.doesNotMatch(snapshot.text, /장바구니|구매하기|옵션/);
    if (reason) assert(snapshot.labels.includes(reason), p.name + " " + reason + " 안내");
    const href = new URL(snapshot.href);
    assert.equal(href.pathname, "/products/" + p.id);
    assert.equal(href.searchParams.get("ref"), shop.slug);
    assert.equal(href.searchParams.get("sellerId"), shop.id);
    assert.equal(href.searchParams.get("live"), dealId);
    if (p.isVoiceRegistered) {
      await page.waitForFunction((selector, path) => {
        const img = document.querySelector(selector + " img");
        return img?.naturalWidth === 800 && new URL(img.src).pathname === path;
      }, {}, card(p), `/name-card/${p.id}/test.png`);
    }
    await press(p, "자세히 보기", selector + " a");
    await page.waitForSelector("[data-product-buy-bar]", { visible: true });
    assert.equal(new URL(page.url()).pathname, href.pathname);
    await checkBottom(p.name + " 셀러샵");
  }

  async function purchase(shop, p, width, price, shipping, dealId = null) {
    await openDetail(shop, p, width, dealId);
    const variantId = p === deal ? blue.id : null;
    if (variantId) {
      assert(await page.$$eval("button:disabled", (buttons) => buttons.some((el) => el.innerText.includes("화이트 (품절)"))));
      await press(p, blue.name, "button");
      await page.waitForFunction(() => document.querySelector("[data-product-buy-bar]")?.innerText.includes("블루"));
      await checkBottom(p.name + " 옵션 선택 후");
      console.log("통과 · 상세에서만 옵션 선택 및 품절 옵션 차단");
    }
    const [added] = await Promise.all([
      page.waitForResponse((r) => r.url() === base + "/api/cart" && r.request().method() === "POST"),
      press(p, "장바구니"),
    ]);
    assert(added.ok(), p.name + " 장바구니 담기 오류 " + added.status());
    const rows = await db.cartItem.findMany({ where: { userId: buyer.id, productId: p.id },
      select: { sellerId: true, liveStreamId: true, variantId: true, quantity: true } });
    assert.deepEqual(rows, [{ sellerId: shop.id, liveStreamId: dealId, variantId, quantity: 1 }]);
    await press(p, "구매하기");
    await page.waitForSelector('[data-testid="checkout-line"]');
    const checkout = new URL(page.url());
    assert.equal(checkout.pathname, "/checkout");
    assert.equal(checkout.searchParams.get("productId"), p.id);
    assert.equal(checkout.searchParams.get("sellerId"), shop.id);
    assert.equal(checkout.searchParams.get("live"), dealId);
    assert.equal(checkout.searchParams.get("variantId"), variantId);
    const line = await page.$eval('[data-testid="checkout-line"]', (el) => el.innerText);
    assert(line.includes(p.name) && line.includes(won(price)));
    assert.equal(line.includes("방송 특가"), p === deal);
    // 배송비는 배송지를 확인한 뒤 서버 견적으로 채워진다.
    await page.waitForFunction(() => [...document.querySelectorAll("span")].some((el) => el.textContent === "총 결제금액"), { timeout: 20000 });
    const summary = await page.evaluate(() => ["상품 금액", "배송비", "총 결제금액"].map((key) =>
      [...document.querySelectorAll("span")].find((el) => el.textContent === key)?.nextElementSibling?.innerText.trim()));
    assert.deepEqual(summary, [won(price), shipping ? won(shipping) : "무료", won(price + shipping)], p.name);
    console.log("통과 ·", p.name, width + "px · 자세히 보기, 상세에서 담기, 구매하기, 주문서", ...summary);
  }
  async function checkGeneralProducts() {
    const tabs = '[data-testid="shop-product-tabs"] button';
    const cards = '[data-testid="shop-product"]';
    const openShop = async (shop, width) => {
      await page.setViewport({ width, height: 820 });
      await Promise.all([
        page.goto(base + "/shop/" + shop.slug, { waitUntil: "domcontentloaded", timeout: 120000 }),
        page.waitForResponse((r) => r.url() === base + "/api/auth/session" && r.ok()),
        // 로그인 상태가 확정된 뒤에 표시되는 프로필의 구독 정보까지 기다린다.
        page.waitForResponse((r) => r.url() === base + "/api/subscription?sellerId=" + shop.id && r.ok()),
      ]);
      await page.waitForSelector(tabs, { visible: true });
      assert(await page.$$eval(tabs, (els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)
        && document.documentElement.scrollWidth <= window.innerWidth), width + "px 탭 넘침");
    };
    const verifyList = async (ids) => {
      await page.waitForSelector(cards, { timeout: 8000 }).catch(async (e) => {
        console.error("일반상품 목록 대기 실패", page.viewport().width, await page.$$eval(tabs, (els) =>
          els.map((el) => [el.innerText, el.getAttribute("aria-pressed")])));
        throw e;
      });
      assert.deepEqual((await page.$$eval(cards, (els) => els.map((e) => e.dataset.productId))).sort(), ids.sort());
      assert(await page.$$eval(cards, (els) => els.every((el) => {
        const actions = el.querySelectorAll("a,button,select,input");
        return actions.length === 1 && actions[0].innerText.trim() === "자세히 보기";
      })));
      assert.equal(await page.$eval(tabs + '[aria-pressed="true"]', (el) => el.textContent), "일반상품" + ids.length);
    };
    for (const width of [320, 390, 768, 1280]) {
      await openShop(seller, width);
      // 느린 개발 서버에서 화면이 준비되기 전에 누르지 않게 한다.
      await new Promise((r) => setTimeout(r, 3000));
      await press(simple, "일반상품", tabs);
      await verifyList([deal.id, empty.id, regular.id, simple.id, sold.id]);
      assert.equal(await page.$$eval("p", (els) => els.find((p) => p.textContent === "상품")?.previousElementSibling?.textContent), "7",
        "프로필에는 방송과 일반상품에 중복된 상품을 한 번만 집계");
      if (process.env.SHOP_CAPTURE) {
        await page.evaluate(() => Promise.all(document.querySelector('section[aria-label="일반상품"]').getAnimations().map((a) => a.finished)));
        await page.screenshot({ path: `.klivebox/shop-general-${width}.png` });
      }
    }
    console.log("통과 · 320·390·768·1280px 일반·간편 상품 통합, 상품 수, 자세히 보기 한 개, 방송 전용·공동구매·승인 대기·판매 중지·타 샵 제외");
    const dialog = '[role="dialog"]';
    const openSimple = async (item) => {
      await press(item, "자세히 보기", cards + `[data-product-id="${item.id}"] button`);
      await page.waitForSelector(dialog, { visible: true });
    };
    await openSimple(sold);
    assert(await page.$eval(dialog, (el) => [...el.querySelectorAll('button:disabled')].some((b) => b.innerText === "품절")));
    await page.keyboard.press("Escape");
    await page.waitForSelector(dialog, { hidden: true });
    await openSimple(simple);
    assert(await page.$eval(dialog, (el) => el.innerText.includes("배송비 2,000원") &&
      [...el.querySelectorAll("button:disabled")].some((b) => b.innerText.includes("회색")) &&
      [...el.querySelectorAll("button:disabled")].some((b) => b.innerText.includes("구매하기"))));
    await press(simple, "파랑", dialog + " button");
    await press(simple, "9,000원 구매하기", dialog + " button");
    await page.waitForSelector('[data-testid="checkout-line"]');
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get("type"), "direct");
    assert.equal(params.get("sellerId"), seller.id);
    assert.equal(params.get("productId"), simple.id);
    assert.deepEqual(JSON.parse(params.get("options")), [{ name: "색상", label: "파랑" }]);
    assert(await page.$eval('[data-testid="checkout-line"]', (el) => el.innerText.includes("9,000원")));
    console.log("통과 · 간편 상품 상세, 품절과 옵션 미선택 차단, 옵션 추가금 반영 후 주문서 이동");

    // 판매자와 구매자를 별도 브라우저 세션으로 분리한다. 점검 계정의 진열 설정만 변경한다.
    const context = await browser.createBrowserContext();
    try {
      const admin = await context.newPage();
      admin.setDefaultTimeout(90000);
      await admin.setViewport({ width: 390, height: 844 });
      const token = await encode({ secret: process.env.AUTH_SECRET, salt: name, token: {
        sub: seller.userId, role: "SELLER", name: seller.shopName, email: run + "-live@example.invalid", mfaVerified: true,
      } });
      await admin.setCookie({ name, value: token, url: base, httpOnly: true });
      await admin.setRequestInterception(true);
      admin.on("request", (req) => {
        const url = new URL(req.url());
        if (["data:", "blob:", "about:"].includes(url.protocol)) return req.continue();
        if (url.origin !== base) return req.abort();
        if (["GET", "HEAD"].includes(req.method()) ||
          ["/api/seller/shop-expose", "/api/seller/shop-exposure"].includes(url.pathname)) return req.continue();
        return req.abort();
      });
      const toggle = '[role="switch"][aria-label="일반상품 탭 노출"]';
      async function switchTab(path, api, method, next) {
        await Promise.all([
          admin.goto(base + path, { waitUntil: "domcontentloaded" }),
          admin.waitForResponse((r) => r.url() === base + "/api/auth/session" && r.ok()),
        ]);
        await admin.waitForSelector(toggle + `[aria-checked="${!next}"]`);
        assert.equal((await admin.$$(toggle)).length, 1, "중복 스위치 없음");
        const [saved] = await Promise.all([
          admin.waitForResponse((r) => new URL(r.url()).pathname === "/api/seller/" + api && r.request().method() === method),
          admin.click(toggle),
        ]);
        assert(saved.ok(), "노출 스위치 저장 " + saved.status());
        await admin.waitForSelector(toggle + `[aria-checked="${next}"]`);
        const row = await db.sellerProfile.findUnique({ where: { id: seller.id }, include: { shopExposure: true } });
        assert.equal(row.shopDirectExpose, next);
        assert.equal(row.shopExposure.isEnabled, next);
      }
      await switchTab("/seller/products?tab=direct", "shop-expose", "POST", false);
      await openShop(seller, 390);
      assert.equal((await page.$$(tabs)).length, 2);
      await page.waitForSelector(card(voice));
      await switchTab("/seller/shop?tab=direct", "shop-exposure", "PUT", true);
      await openShop(seller, 390);
      // 느린 개발 서버에서 화면이 준비되기 전에 누르지 않게 한다.
      await new Promise((r) => setTimeout(r, 3000));
      await press(simple, "일반상품", tabs);
      await verifyList([deal.id, empty.id, regular.id, simple.id, sold.id]);
      console.log("통과 · 상품 관리에서 끄면 두 탭 유지, 샵 관리에서 켜면 두 종류 함께 진열");
      await admin.waitForSelector('button[aria-pressed="false"]');
      const pick = await admin.waitForFunction((label) => [...document.querySelectorAll("button[aria-pressed]")]
        .find((el) => el.innerText.includes(label)), {}, simple.name);
      await pick.click();
      const save = await admin.waitForFunction(() => [...document.querySelectorAll("button")].find((el) => el.innerText.trim() === "저장"));
      const [saved] = await Promise.all([
        admin.waitForResponse((r) => new URL(r.url()).pathname === "/api/seller/shop-exposure" && r.request().method() === "PUT"),
        save.click(),
      ]);
      assert.deepEqual((await saved.json()).productIds, [simple.id]);
    } finally {
      await context.close();
    }
    // 통합 전 간편 상품만 켜 둔 샵의 방송이 없는 경우도 확인한다.
    await db.liveStream.update({ where: { id: live.id }, data: { status: "SCHEDULED", startedAt: null } });
    await db.sellerProfile.update({ where: { id: seller.id }, data: { shopDirectExpose: false } });
    await openShop(seller, 320);
    await verifyList([deal.id, empty.id, regular.id, simple.id]);
    console.log("통과 · 간편 상품만 켜 둔 기존 설정, 선택한 간편 상품과 일반 상품 함께 진열");
  }
  await checkFooters();
  await purchase(manual, free, 320, 18000, 0);
  await purchase(seller, voice, 390, 21000, 3000, live.id);
  // 정가는 무료 기준 이상이지만 실제 방송 특가는 미달이므로 배송비가 붙어야 한다.
  await purchase(seller, deal, 1280, 26000, 2500, live.id);
  await purchase(seller, regular, 390, 12000, 3000);
  for (const [item, reason] of [[empty, "품절"], [closed, "판매 종료"]]) {
    await openDetail(seller, item, 390, live.id, reason);
    assert(await page.$eval("[data-product-buy-bar]", (bar, label) =>
      !/장바구니|구매하기/.test(bar.innerText) && [...bar.querySelectorAll("button:disabled")].some((b) => b.innerText.trim() === label),
    reason), item.name + " 구매 차단");
    console.log("통과 ·", item.name, "상세 열기 및 구매 차단");
  }
  await checkGeneralProducts();
  assert.deepEqual(forbidden, [], "주문·결제 API 요청 감지");
}

async function main() {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  let data;
  try {
    data = await db.$transaction(prepare, { timeout: 20000 });
    await check(browser, data);
  } finally {
    try { await browser.close(); } finally { if (data) await cleanup(data); }
  }
}
main().catch((err) => { console.error(err); process.exitCode = 1; }).finally(() => db.$disconnect());
