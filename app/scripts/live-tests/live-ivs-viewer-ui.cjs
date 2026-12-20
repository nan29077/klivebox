const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 자체 송출 시청 화면 점검(2026-12-20): 다른 창 갔다 오면 [지금 방송 이어보기]·소리 자동 차단 안내·돌려보기·장바구니
// 준비: 개발 서버(3099) .env 에 IVS_RECORDING_PUBLIC_URL=https://rec.example.test, public/uploads/kbtest-live.webm·kbtest-rec.webm(ffmpeg로 생성)
// 실행: node --env-file=.env scripts/live-tests/live-ivs-viewer-ui.cjs
// IVS 재생 SDK 는 가짜(아래 MOCK)로 바꿔 끼우고, 방송·녹화 주소는 로컬 영상으로 재생한다. 실제 AWS 송출은 확인하지 않는다.
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../../src/generated/prisma");
const { randomUUID } = require("node:crypto");
const origin = "http://127.0.0.1:3099";
assert.equal(databaseUrl.pathname, "/klivebox_dev");
require("node:fs").mkdirSync("tmp", { recursive: true });
const db = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const LIVE_URL = "https://fake-ivs.test/live.m3u8";
const PREFIX = "ivs/v1/111/chan/2026/12/20/1/" + tag;
const REC_URL = "https://rec.example.test/" + PREFIX + "/media/hls/master.m3u8";

const MOCK = `
(function(){
  window.__loads = [];
  var PlayerState = { IDLE: "Idle", READY: "Ready", BUFFERING: "Buffering", PLAYING: "Playing", ENDED: "Ended" };
  var PlayerEventType = { ERROR: "PlayerError", TIME_UPDATE: "TimeUpdate" };
  function create(){
    var v = null, h = {}, state = PlayerState.IDLE;
    function emit(n, a){ (h[n]||[]).forEach(function(f){ try{ f(a); }catch(e){} }); }
    var p = {
      attachHTMLVideoElement: function(el){ v = el;
        el.addEventListener("playing", function(){ state = PlayerState.PLAYING; emit(PlayerState.PLAYING); });
        el.addEventListener("pause", function(){ state = PlayerState.IDLE; emit(PlayerState.IDLE); });
        el.addEventListener("ended", function(){ state = PlayerState.ENDED; emit(PlayerState.ENDED); });
      },
      setAutoplay: function(){}, setLiveLowLatencyEnabled: function(){},
      setMuted: function(m){ if (v) v.muted = !!m; }, isMuted: function(){ return v ? v.muted : false; },
      load: function(url){ window.__loads.push(url); if (v) { v.autoplay = false; v.src = url.indexOf("rec.example.test") >= 0 ? "/uploads/kbtest-rec.webm" : "/uploads/kbtest-live.webm"; } },
      play: function(){ if (!v) return; var r = v.play(); if (r && r.catch) r.catch(function(e){ emit(PlayerEventType.ERROR, { type: e.name, message: e.message }); }); },
      pause: function(){ v && v.pause(); },
      getState: function(){ return state; },
      getPosition: function(){ return v ? v.currentTime : 0; },
      getDuration: function(){ return v ? v.duration : 0; },
      seekTo: function(t){ if (v) v.currentTime = t; },
      getLiveLatency: function(){ return window.__latency || 0; },
      getQualities: function(){ return []; },
      addEventListener: function(n, f){ (h[n] = h[n] || []).push(f); },
      delete: function(){},
    };
    return p;
  }
  window.IVSPlayer = { isPlayerSupported: true, create: create, PlayerState: PlayerState, PlayerEventType: PlayerEventType };
})();`;

async function run() {
  let browser, live, product, variantProduct, sellerBefore;
  const errors = [];
  const results = [];
  const ok = (name) => { results.push(name); console.log("✓", name); };
  try {
    const seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
    sellerBefore = seller.ivsPlaybackUrl;
    await db.sellerProfile.update({ where: { id: seller.id }, data: { ivsPlaybackUrl: LIVE_URL } });
    product = await db.product.create({ data: { sellerId: seller.id, slug: "ivs-" + tag, name: "자체 송출 시험 상품", basePrice: 39000, totalStock: 50, isApproved: true } });
    variantProduct = await db.product.create({ data: { sellerId: seller.id, slug: "ivsv-" + tag, name: "옵션 있는 시험 상품", basePrice: 29000, totalStock: 50, isApproved: true,
      variants: { create: [{ name: "빨강", price: 29000, stock: 10, sku: "r-" + tag }, { name: "파랑", price: 29000, stock: 10, sku: "b-" + tag }] } } });
    live = await db.liveStream.create({ data: {
      sellerId: seller.id, shareCode: tag, title: "자체 송출 시청 점검", status: "LIVE", startedAt: new Date(), platform: "IVS", ivsRecordPrefix: PREFIX,
      products: { create: [
        { productId: product.id, sortOrder: 0, isVisible: true, isActive: true, livePrice: 29000 },
        { productId: variantProduct.id, sortOrder: 1, isVisible: true, isActive: false },
      ] },
    } });
    await db.cartItem.deleteMany({ where: { userId: "klb-dev-buyer" } });

    browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
      args: ["--no-sandbox", "--autoplay-policy=user-gesture-required", "--disable-background-networking", "--no-first-run", "--mute-audio"] });
    const page = await browser.newPage();
    page.setDefaultTimeout(Number(process.env.WAIT_MS || 90000));
    // 실제 휴대폰·PC 브라우저처럼 "화면을 한 번도 누르지 않은 페이지는 소리 있는 자동 재생 금지"를 흉내 낸다
    await page.evaluateOnNewDocument(() => {
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (!this.muted && !window.__gesture) {
          this.pause();
          return Promise.reject(new DOMException("play() failed because the user didn't interact with the document first.", "NotAllowedError"));
        }
        return play.call(this);
      };
      for (const t of ["pointerdown", "keydown", "click", "touchend"]) addEventListener(t, e => { if (e.isTrusted) window.__gesture = true; }, true);
      document.addEventListener("loadstart", e => { if (e.target instanceof HTMLVideoElement) e.target.autoplay = false; }, true);
    });
    await page.setRequestInterception(true);
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => {
      const url = new URL(req.url());
      if (url.hostname === "player.live-video.net") return req.respond({ status: 200, contentType: "application/javascript", body: MOCK });
      if (url.origin === origin && /youtube-chat|youtube-sync|chatbot|active-game/.test(url.pathname)) return req.respond({ status: 200, contentType: "application/json", body: "{}" });
      if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) return req.continue();
      return req.abort();
    });
    await page.goto(origin + "/api/auth/csrf", { waitUntil: "domcontentloaded" });
    const signedIn = await page.evaluate(async userId => {
      const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
      await fetch("/api/auth/callback/test-login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
        body: new URLSearchParams({ userId, csrfToken, callbackUrl: "/" }) });
      return (await (await fetch("/api/auth/session")).json())?.user?.id;
    }, "klb-dev-buyer");
    assert.equal(signedIn, "klb-dev-buyer");

    const detail = await page.evaluate(async code => (await (await fetch("/api/live?mode=detail&code=" + code)).json()).live, tag);
    assert.equal(detail.playbackUrl, LIVE_URL);
    assert.equal(detail.rewindUrl, REC_URL);
    assert.equal(detail.ivsRecordPrefix, undefined, "녹화 경로 원문은 내려보내지 않는다");
    ok("상세 API: 방송 중 돌려보기 주소(rewindUrl) 제공, 녹화 경로 원문은 숨김");

    const snap = name => page.screenshot({ path: "tmp/ivs-" + name + ".png" });
    const video = () => page.evaluate(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v ? { paused: v.paused, muted: v.muted, src: v.currentSrc } : null; });
    const muteBtn = async () => page.evaluate(() => [...document.querySelectorAll('[aria-label="영상 재생 조작"] button')].filter(b => b.offsetWidth).map(b => b.getAttribute("aria-label")));
    const visible = sel => page.waitForFunction(s => [...document.querySelectorAll(s)].some(el => el.offsetWidth), {}, sel);
    const gone = sel => page.waitForFunction(s => ![...document.querySelectorAll(s)].some(el => el.offsetWidth), {}, sel);
    // 사람이 누른 것과 같은 실제 마우스 클릭(브라우저가 "사용자가 눌렀다"고 인정해야 소리가 난다)
    const clickVisible = async sel => { const h = await page.evaluateHandle(s => [...document.querySelectorAll(s)].find(x => x.offsetWidth), sel); await h.asElement().click(); };

    for (const vp of [{ name: "m", width: 390, height: 844, isMobile: true, hasTouch: true }, { name: "pc", width: 1366, height: 860 }]) {
      await page.setViewport(vp);
      await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
      // 1) 새로고침 직후: 브라우저가 소리 자동 재생을 막음 → 음소거로 재생 + "눌러서 소리 켜기" + 소리 버튼은 "소리 켜기"
      await visible('[data-testid="ivs-unmute"]');
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && !v.paused; });
      await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="영상 재생 조작"] button')].some(b => b.offsetWidth && b.getAttribute("aria-label") === "소리 켜기"));
      await snap(vp.name + "-1-autoplay-muted");
      ok(`[${vp.name}] 새로고침 직후 소리 막힘 → 음소거 재생·소리 켜기 안내·소리 버튼 표시 일치`);
      // 소리 버튼 한 번만 눌러도 소리가 난다
      await clickVisible('[aria-label="영상 재생 조작"] button[aria-label="소리 켜기"]');
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && !v.muted && !v.paused; });
      await gone('[data-testid="ivs-unmute"]');
      assert.ok((await muteBtn()).includes("소리 끄기"));
      ok(`[${vp.name}] 소리 버튼 한 번으로 소리 켜짐`);

      // 2) 다른 창에 갔다 옴: 숨김 중 브라우저가 영상을 멈춤 → 돌아오면 [지금 방송 이어보기]
      const loadsBefore = await page.evaluate(() => window.__loads.length);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
        [...document.querySelectorAll("video")].find(x => x.offsetWidth).pause();
      });
      await pause(300);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
        Object.defineProperty(document, "hidden", { value: false, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await visible('[data-testid="ivs-resume-live"]');
      await snap(vp.name + "-2-resume-button");
      await page.click('[data-testid="ivs-resume-live"]');
      await gone('[data-testid="ivs-resume-live"]');
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && !v.paused && !v.muted; });
      const loads = await page.evaluate(() => window.__loads);
      assert.ok(loads.length > loadsBefore && loads[loads.length - 1] === LIVE_URL, "지금 방송 주소를 다시 불러와야 함");
      assert.ok((await muteBtn()).includes("소리 끄기"));
      ok(`[${vp.name}] 다른 창 복귀 → 이어보기 버튼 → 지금 방송 주소 다시 연결 + 소리 켜짐`);

      // 3) 시청자가 직접 일시정지 → 재생 누르면 지금 방송으로(멈춘 장면 아님) + 소리
      await clickVisible('[aria-label="일시정지"]');
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && v.paused; });
      await pause(300);
      assert.equal(await page.$$eval('[data-testid="ivs-resume-live"]', els => els.filter(e => e.offsetWidth).length), 0, "직접 멈춘 경우엔 이어보기 덮개를 띄우지 않음");
      const l2 = await page.evaluate(() => window.__loads.length);
      await clickVisible('[aria-label="재생"]');
      await page.waitForFunction(n => window.__loads.length > n, {}, l2);
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && !v.paused && !v.muted; });
      ok(`[${vp.name}] 일시정지 후 재생 → 지금 방송으로 다시 연결 + 소리`);

      // 4) 돌려보기 → 녹화 재생 + 막대 → [실시간 보기]로 복귀
      await clickVisible('[data-testid="live-rewind"]');
      await visible('[data-testid="ivs-timeshift-bar"]');
      await page.waitForFunction(rec => window.__loads[window.__loads.length - 1] === rec, {}, REC_URL);
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && v.currentSrc.includes("kbtest-rec") && v.currentTime > 150; });
      await pause(800);
      await snap(vp.name + "-3-rewind");
      // 막대로 1분 지점으로
      await page.evaluate(() => {
        const r = document.querySelector('[data-testid="ivs-timeshift-bar"] input[type=range]');
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        set.call(r, "60"); r.dispatchEvent(new Event("input", { bubbles: true }));
        r.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      });
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && v.currentTime >= 59 && v.currentTime < 70; });
      ok(`[${vp.name}] 돌려보기: 녹화 주소 재생·처음엔 30초 전부터·막대로 원하는 지점 이동`);
      await clickVisible('[data-testid="ivs-go-live"]');
      await gone('[data-testid="ivs-timeshift-bar"]');
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && v.currentSrc.includes("kbtest-live"); });
      await visible('[data-testid="live-rewind"]');
      ok(`[${vp.name}] [실시간 보기] → 지금 방송으로 복귀`);
    }

    // 5) 장바구니
    await db.cartItem.deleteMany({ where: { userId: "klb-dev-buyer" } });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await visible('[title="장바구니 담기"]');
    await clickVisible('[title="장바구니 담기"]');
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="장바구니"] span')].some(s => s.offsetWidth && s.textContent.trim() === "1"));
    await snap("m-4-cart-badge");
    ok("[m] 방송 상품 바 장바구니 담기 → 위쪽 장바구니 숫자 바로 1");
    // 상품 목록에서 상품을 누르면 구매 창 → 장바구니 버튼이 있어야 함
    await page.evaluate(() => [...document.querySelectorAll("p")].find(p => p.offsetWidth && p.textContent.includes("자체 송출 시험 상품")).click());
    await page.waitForFunction(() => [...document.querySelectorAll('[role="button"]')].some(b => b.offsetWidth && b.textContent.includes("자체 송출 시험 상품")));
    await snap("m-5-product-list");
    // 목록에서 바로 [담기]
    await clickVisible('[data-testid="live-list-cart"]');
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="장바구니"] span')].some(s => s.offsetWidth && s.textContent.trim() === "2"));
    ok("[m] 라이브 상품 목록의 [담기] → 숫자 바로 2");
    await page.evaluate(() => [...document.querySelectorAll('[role="button"]')].find(b => b.offsetWidth && b.textContent.includes("옵션 있는 시험 상품")).click());
    const frameHandle = await page.waitForSelector('iframe[title="상품 상세"]');
    const frame = await frameHandle.contentFrame();
    await frame.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.offsetWidth && b.textContent.trim() === "장바구니"), { timeout: 120000 });
    await snap("m-6-buy-sheet");
    // 화면이 다 준비(하이드레이션)될 때까지 옵션을 눌러 본다
    for (let i = 0; i < 40; i++) {
      await frame.evaluate(() => [...document.querySelectorAll("button")].find(b => b.offsetWidth && b.textContent.trim() === "빨강").click());
      if (await frame.evaluate(() => [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "빨강" && b.className.includes("bg-black")))) break;
      await pause(500);
    }
    // 로그인 상태를 읽는 동안은 버튼이 잠겨 있다 → 풀린 뒤 누른다
    await frame.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.offsetWidth && b.textContent.trim() === "장바구니" && !b.disabled));
    await frame.evaluate(() => [...document.querySelectorAll("button")].find(b => b.offsetWidth && b.textContent.trim() === "장바구니" && !b.disabled).click());
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="장바구니"] span')].some(s => s.offsetWidth && s.textContent.trim() === "3"));
    ok("[m] 상품 목록 → 구매 창에 장바구니 버튼 있음 → 옵션 고르고 담으면 방송 화면 숫자 바로 3");
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.offsetWidth && b.querySelector("svg") && b.parentElement?.textContent?.includes("옵션 있는 시험 상품") && b.className.includes("rounded-full bg-gray-100"))?.click());
    await page.keyboard.press("Escape");
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="장바구니"] span')].some(s => s.offsetWidth && s.textContent.trim() === "3"));
    ok("[m] 다시 들어와도 장바구니 숫자 3 (들어오자마자 읽음)");
    await clickVisible('[aria-label="장바구니"]');
    await visible('[data-testid="live-cart-checkout"]');
    // 휴대폰은 아래에서 올라오는 시트: 화면 맨 아래에 붙고, 위쪽엔 방송이 보인다
    await pause(400);
    const sheet = await page.$eval('[data-testid="live-cart-sheet"]', el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width }; });
    assert.ok(Math.abs(sheet.bottom - 844) < 2 && sheet.top > 150 && sheet.w === 390, "장바구니 아래 시트 위치 " + JSON.stringify(sheet));
    ok("[m] 장바구니 버튼 → 아래에서 올라오는 시트(위쪽에 방송 보임)");
    await snap("m-7-cart-panel");
    await clickVisible('[data-testid="live-cart-checkout"]');
    const ch = await (await page.waitForSelector('[data-testid="live-cart-checkout-frame"]')).contentFrame();
    await ch.waitForFunction(() => document.body && /결제|주문/.test(document.body.innerText) && location.pathname === "/checkout", { timeout: 120000 });
    const checkoutText = await ch.evaluate(() => document.body.innerText);
    assert.ok(checkoutText.includes("자체 송출 시험 상품") && checkoutText.includes("옵션 있는 시험 상품"), "두 상품이 결제 화면에");
    assert.ok(checkoutText.includes("29,000"), "방송 특가 29,000원 유지");
    assert.ok(await page.evaluate(() => location.pathname.endsWith("/watch")), "방송 화면 그대로");
    await snap("m-8-cart-checkout");
    ok("[m] 장바구니 [이 방송 상품 주문하기] → 방송 화면 위 결제 창(특가 29,000원 유지), 방송 화면 유지");

    // PC: 상품 누르면 뜨는 창에 장바구니
    await page.setViewport({ width: 1366, height: 860 });
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => [...document.querySelectorAll("*")].some(el => el.offsetWidth && el.children.length === 0 && el.textContent === "자체 송출 시험 상품"));
    await page.evaluate(() => { const el = [...document.querySelectorAll("div[class*='cursor-pointer']")].find(d => d.offsetWidth && d.textContent.includes("자체 송출 시험 상품")); el.click(); });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.offsetWidth && b.textContent.trim() === "장바구니"));
    await snap("pc-4-product-modal");
    ok("[pc] 상품 누르면 뜨는 창에 장바구니 버튼");

    assert.deepEqual(errors, [], "화면 오류 없음: " + errors.join(" | "));
    ok("화면 오류(pageerror) 0건");
    console.log(`\n통과 ${results.length}개`);
  } catch (e) {
    // 실패하면 그 순간 화면과 재생 상태를 남긴다
    const pages = browser ? await browser.pages().catch(() => []) : [];
    const pg = pages[pages.length - 1];
    if (pg) {
      await pg.screenshot({ path: "tmp/ivs-fail.png" }).catch(() => {});
      console.error("상태:", JSON.stringify(await pg.evaluate(() => ({ loads: window.__loads, sdk: !!window.IVSPlayer,
        videos: [...document.querySelectorAll("video")].map(v => ({ w: v.offsetWidth, paused: v.paused, muted: v.muted, src: v.currentSrc, t: v.currentTime })),
        url: location.href })).catch(err => String(err))));
    }
    console.error("화면 오류:", errors);
    throw e;
  } finally {
    await browser?.close().catch(() => {});
    if (live) {
      await db.cartItem.deleteMany({ where: { userId: "klb-dev-buyer" } }).catch(() => {});
      await db.liveStreamProduct.deleteMany({ where: { liveStreamId: live.id } }).catch(() => {});
      await db.liveStream.delete({ where: { id: live.id } }).catch(() => {});
    }
    for (const p of [product, variantProduct]) if (p) {
      await db.productVariant.deleteMany({ where: { productId: p.id } }).catch(() => {});
      await db.product.delete({ where: { id: p.id } }).catch(() => {});
    }
    const seller = await db.sellerProfile.findUnique({ where: { userId: "klb-dev-live" } }).catch(() => null);
    if (seller) await db.sellerProfile.update({ where: { id: seller.id }, data: { ivsPlaybackUrl: sellerBefore ?? null } }).catch(() => {});
    await db.$disconnect();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
