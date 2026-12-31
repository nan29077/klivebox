const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 방송 미니 플레이어 점검(2026-12-20): 시청 화면을 떠나 사이트 안 다른 화면으로 가면 작은 창으로 방송 유지, [전체 보기]로 복귀
// 같은 가짜 IVS SDK·로컬 영상을 쓴다(live-ivs-viewer-ui.cjs 참고)
// 준비: 개발 서버(3099) .env 에 IVS_RECORDING_PUBLIC_URL=https://rec.example.test, public/uploads/kbtest-live.webm·kbtest-rec.webm(ffmpeg로 생성)
// 실행: node --env-file=.env scripts/live-tests/live-mini-player-ui.cjs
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
  assert.ok(require("node:fs").existsSync(require("node:path").join(__dirname, "../../public/uploads/kbtest-live.webm")), "시험용 영상 public/uploads/kbtest-live.webm 필요(맨 위 준비 참고)");
  let browser, live, product, sellerBefore;
  const errors = [];
  const results = [];
  const ok = (name) => { results.push(name); console.log("✓", name); };
  try {
    const seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
    sellerBefore = seller.ivsPlaybackUrl;
    await db.sellerProfile.update({ where: { id: seller.id }, data: { ivsPlaybackUrl: LIVE_URL } });
    product = await db.product.create({ data: { sellerId: seller.id, slug: "mini-" + tag, name: "미니 플레이어 시험 상품", basePrice: 19000, totalStock: 50, isApproved: true } });
    live = await db.liveStream.create({ data: {
      sellerId: seller.id, shareCode: tag, title: "미니 플레이어 점검 방송", status: "LIVE", startedAt: new Date(), platform: "IVS",
      products: { create: [{ productId: product.id, sortOrder: 0, isVisible: true, isActive: true }] },
    } });
    browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined,
      args: ["--no-sandbox", "--disable-background-networking", "--no-first-run", "--mute-audio"] });
    const page = await browser.newPage();
    page.setDefaultTimeout(Number(process.env.WAIT_MS || 90000));
    await page.evaluateOnNewDocument(() => {
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (!this.muted && !window.__gesture) { this.pause(); return Promise.reject(new DOMException("play() failed because the user didn't interact with the document first.", "NotAllowedError")); }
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
    const snap = name => page.screenshot({ path: "tmp/mini-" + name + ".png" });
    const visible = sel => page.waitForFunction(s => [...document.querySelectorAll(s)].some(el => el.offsetWidth), {}, sel);
    const gone = sel => page.waitForFunction(s => ![...document.querySelectorAll(s)].some(el => el.offsetWidth), {}, sel);
    const clickVisible = async sel => { const h = await page.evaluateHandle(s => [...document.querySelectorAll(s)].find(x => x.offsetWidth), sel); await h.asElement().click(); };
    const miniVideo = () => page.evaluate(() => { const v = document.querySelector('[data-testid="mini-live"] video'); return v ? { paused: v.paused, muted: v.muted, src: v.currentSrc } : null; });

    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await visible('[data-testid="ivs-unmute"]');
    await clickVisible('[data-testid="ivs-unmute"]');
    await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && !v.paused && !v.muted; });
    assert.equal(await page.$('[data-testid="mini-live"]'), null, "시청 화면에서는 작은 창 없음");

    // 1) 사이트 안 다른 화면(셀러 샵)으로 이동 → 작은 창으로 방송 유지, 소리도 그대로
    await clickVisible('header a[href^="/shop/"]');
    await page.waitForFunction(() => location.pathname.startsWith("/shop/"));
    await visible('[data-testid="mini-live"]');
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid="mini-live"] video'); return v && !v.paused; });
    const mv = await miniVideo();
    assert.equal(mv.muted, false, "소리 켠 채로 이어짐");
    await pause(800);
    await snap("1-shop");
    ok("[m] 방송 중 셀러 샵으로 이동 → 오른쪽 아래 작은 창에서 방송·소리 계속");

    // 2) 끌어서 옮기기
    const before = await page.$eval('[data-testid="mini-live"]', el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await page.mouse.move(before.x + before.w / 2, before.y + before.h / 2);
    await page.mouse.down();
    await page.mouse.move(before.x - 120, before.y - 200, { steps: 8 });
    await page.mouse.up();
    const after = await page.$eval('[data-testid="mini-live"]', el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top }; });
    assert.ok(after.x < before.x - 60 && after.y < before.y - 100, "옮겨짐");
    assert.ok(await page.evaluate(() => location.pathname.startsWith("/shop/")), "끄는 동안 방송 화면으로 넘어가지 않음");
    ok("[m] 작은 창 끌어서 옮기기");

    // 3) 새로고침(다른 화면 직접 열기)해도 같은 탭이면 다시 뜸 — 브라우저가 소리를 막으면 음소거로, 소리 버튼 한 번에 소리
    await page.goto(origin + "/cart", { waitUntil: "domcontentloaded" });
    await visible('[data-testid="mini-live"]');
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid="mini-live"] video'); return v && !v.paused; });
    await page.waitForFunction(() => document.querySelector('[data-testid="mini-live-mute"]')?.getAttribute("aria-label") === "소리 켜기");
    await clickVisible('[data-testid="mini-live-mute"]');
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid="mini-live"] video'); return v && !v.muted && !v.paused; });
    await snap("2-cart");
    ok("[m] 새로고침 뒤 다른 화면에서도 작은 창 유지, 소리 막힘이면 소리 버튼 한 번으로 소리");

    // 4) 끼워 넣은 화면(iframe) 안에서는 작은 창을 띄우지 않음
    await page.evaluate(o => { const f = document.createElement("iframe"); f.id = "kbframe"; f.src = o + "/cart?embedded=true"; f.style.cssText = "width:300px;height:400px"; document.body.appendChild(f); }, origin);
    const fr = await (await page.waitForSelector("#kbframe")).contentFrame();
    await fr.waitForFunction(() => document.readyState === "complete" && document.body.innerText.length > 0);
    await pause(1500);
    assert.equal(await fr.$('[data-testid="mini-live"]'), null, "iframe 안에는 작은 창 없음");
    await page.evaluate(() => document.getElementById("kbframe").remove());
    ok("[m] 구매 창 같은 끼워 넣은 화면에는 작은 창 안 뜸");

    // 5) [전체 보기] → 원래 방송 화면, 작은 창 닫힘
    await clickVisible('[data-testid="mini-live-full"]');
    await page.waitForFunction(t => location.pathname === "/live/" + t + "/watch", {}, tag);
    await gone('[data-testid="mini-live"]');
    await page.waitForFunction(() => [...document.querySelectorAll("video")].some(v => v.offsetWidth && !v.paused));
    ok("[m] [전체 보기] → 원래 방송 화면으로 돌아오고 작은 창은 닫힘");

    // 6) 시청 화면 안에서 화면 속 작은 창 버튼(지원 브라우저만)
    await pause(1500);
    console.log("  · 재생 조작 버튼:", JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[aria-label="영상 재생 조작"] button')].map(b => b.getAttribute("aria-label") + (b.offsetWidth ? "" : "(숨김)")))));
    const pipBtn = await page.$('[data-testid="live-system-pip"]');
    const pipEnabled = await page.evaluate(() => !!document.pictureInPictureEnabled);
    if (pipEnabled) {
      assert.ok(pipBtn, "화면 속 작은 창 버튼");
      await clickVisible('[data-testid="live-system-pip"]');
      const entered = await page.waitForFunction(() => !!document.pictureInPictureElement, { timeout: 8000 }).then(() => true).catch(() => false);
      console.log(entered ? "  · 화면 속 작은 창 열림" : "  · (헤드리스 브라우저는 실제 작은 창을 열지 못함 — 버튼·요청까지만 확인)");
      if (entered) await page.evaluate(() => document.exitPictureInPicture());
      ok("[m] 시청 화면에 [작은 창으로 보기] 버튼(화면 속 화면 지원 브라우저)");
    } else {
      assert.equal(pipBtn, null, "지원 안 하는 브라우저는 버튼 숨김");
      ok("[m] 화면 속 화면을 지원하지 않는 브라우저는 버튼 숨김");
    }
    await snap("3-watch-controls");

    // 7) 다른 화면으로 → [X] 닫기 → 다른 화면에서도 안 뜸
    await clickVisible('header a[href^="/shop/"]');
    await visible('[data-testid="mini-live"]');
    await clickVisible('[data-testid="mini-live-close"]');
    await gone('[data-testid="mini-live"]');
    await page.goto(origin + "/cart", { waitUntil: "domcontentloaded" });
    await pause(2500);
    assert.equal(await page.$('[data-testid="mini-live"]'), null);
    ok("[m] [X] 닫으면 다른 화면에서도 다시 안 뜸");

    // 8) PC에서도 같은 동작
    await page.setViewport({ width: 1366, height: 860 });
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => [...document.querySelectorAll("video")].some(v => v.offsetWidth && !v.paused));
    await clickVisible('a[href^="/shop/"]');
    await page.waitForFunction(() => location.pathname.startsWith("/shop/"));
    await visible('[data-testid="mini-live"]');
    await pause(800);
    await snap("4-pc-shop");
    ok("[pc] 다른 화면 이동 → 오른쪽 아래 작은 창");

    // 9) 방송이 끝나면 알리고 닫힘
    await db.liveStream.update({ where: { id: live.id }, data: { status: "ENDED", endedAt: new Date() } });
    await page.waitForFunction(() => document.querySelector('[data-testid="mini-live"]')?.textContent?.includes("방송이 끝났어요"), { timeout: 40000 });
    await snap("5-ended");
    await gone('[data-testid="mini-live"]');
    ok("[pc] 방송이 끝나면 '방송이 끝났어요' 알리고 작은 창 닫힘");

    assert.deepEqual(errors, [], "화면 오류 없음: " + errors.join(" | "));
    ok("화면 오류(pageerror) 0건");
    console.log(`\n통과 ${results.length}개`);
  } catch (e) {
    const pages = browser ? await browser.pages().catch(() => []) : [];
    const pg = pages[pages.length - 1];
    if (pg) {
      await pg.screenshot({ path: "tmp/mini-fail.png" }).catch(() => {});
      console.error("상태:", JSON.stringify(await pg.evaluate(() => ({ url: location.href, mini: !!document.querySelector('[data-testid="mini-live"]'), store: sessionStorage.getItem("klb.miniLive") })).catch(err => String(err))));
    }
    console.error("화면 오류:", errors);
    throw e;
  } finally {
    await browser?.close().catch(() => {});
    if (live) {
      await db.liveStreamProduct.deleteMany({ where: { liveStreamId: live.id } }).catch(() => {});
      await db.liveStream.delete({ where: { id: live.id } }).catch(() => {});
    }
    if (product) await db.product.delete({ where: { id: product.id } }).catch(() => {});
    const seller = await db.sellerProfile.findUnique({ where: { userId: "klb-dev-live" } }).catch(() => null);
    if (seller) await db.sellerProfile.update({ where: { id: seller.id }, data: { ivsPlaybackUrl: sellerBefore ?? null } }).catch(() => {});
    await db.$disconnect();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
