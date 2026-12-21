const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// 자체 송출 시청 화면 점검(2026-12-20): 다른 창 갔다 오면 [지금 방송 이어보기]·소리 자동 차단 안내·돌려보기·장바구니
// 준비: 전용 개발 서버(3099), 로그인 점검 계정, ffmpeg 실행 파일(FFMPEG_PATH 또는 PATH)
// 실행: node --env-file=.env scripts/live-tests/live-ivs-viewer-ui.cjs
// 실시간 SDK만 모의 구현으로 교체한다. 돌려보기는 종료 태그가 없는 실제 HLS 목록으로 확인한다.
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
const REC_PATH = "/" + PREFIX + "/media/hls/master.m3u8";

const fs = require("node:fs");
const hlsFolder = fs.mkdtempSync("tmp/klb-rewind-");
function prepareVideos() {
  const ffmpeg = args => require("node:child_process").execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-loglevel", "error", ...args], { windowsHide: true });
  ffmpeg([
    "-f", "lavfi", "-i", "testsrc2=size=256x144:rate=10",
    "-t", "66", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-g", "20",
    "-threads", "1", "-movflags", "+faststart", hlsFolder + "/kbtest-live.mp4",
  ]);
  ffmpeg([
    "-i", hlsFolder + "/kbtest-live.mp4", "-c", "copy", "-f", "hls",
    "-hls_time", "2", "-hls_playlist_type", "event", "-hls_list_size", "0",
    "-hls_flags", "omit_endlist", hlsFolder + "/test.m3u8",
  ]);
}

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
      setAutoplay: function(){}, setLiveLowLatencyEnabled: function(on){ window.__low = on; },
      setRebufferToLive: function(on){ window.__rebufferLive = on; },
      setPlaybackRate: function(rate){ window.__rate = rate; },
      getBufferDuration: function(){ return window.__buffer ?? 3; },
      setMuted: function(m){ if (v) v.muted = !!m; }, isMuted: function(){ return v ? v.muted : false; },
      load: function(url){ window.__loads.push(url); if (v) { v.autoplay = false; v.src = "/__rewind/kbtest-live.mp4"; } },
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
    prepareVideos();
    const seller = await db.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
    assert.equal(await db.liveStream.count({ where: { sellerId: seller.id, status: "LIVE" } }), 0, "진행 중인 방송은 변경할 수 없습니다.");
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
    assert.equal(await db.cartItem.count({ where: { userId: "klb-dev-buyer" } }), 0, "테스트 전용 구매자의 기존 장바구니를 확인하세요.");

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
      if (url.origin === origin && /^[/]__rewind[/]test(?:[0-9]+[.]ts|[.]m3u8)$/.test(url.pathname)) {
        return req.respond({ status: 200, body: fs.readFileSync(hlsFolder + "/" + url.pathname.split("/").pop()),
          contentType: url.pathname.endsWith(".ts") ? "video/mp2t" : "application/vnd.apple.mpegurl" });
      }
      if (url.origin === origin && url.pathname === "/__rewind/kbtest-live.mp4") {
        return req.respond({ status: 200, contentType: "video/mp4", body: fs.readFileSync(hlsFolder + "/kbtest-live.mp4") });
      }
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
    if (detail.rewindUrl) assert.ok(new URL(detail.rewindUrl, origin).pathname.endsWith(REC_PATH));
    // 인증과 상품은 로컬 서버의 실제 응답을 쓰고 녹화만 전용 로컬 목록으로 연결한다.
    await page.evaluateOnNewDocument(() => {
      const request = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await request(...args);
        if (!String(args[0]).startsWith("/api/live?mode=detail&") || !response.ok) return response;
        const data = await response.json();
        if (data.live) data.live.rewindUrl = window.__missingRecording ? null : "/__rewind/test.m3u8";
        return Response.json(data);
      };
    });
    assert.equal(detail.ivsRecordPrefix, undefined, "녹화 경로 원문은 내려보내지 않는다");
    ok("상세 API: 시청용 재생 주소 제공, 녹화 경로 원문은 숨김");

    const snap = name => page.screenshot({ path: "tmp/ivs-" + name + ".png" });
    const video = () => page.evaluate(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v ? { paused: v.paused, muted: v.muted, src: v.currentSrc } : null; });
    const muteBtn = async () => page.evaluate(() => [...document.querySelectorAll('[aria-label="영상 재생 조작"] button')].filter(b => b.offsetWidth).map(b => b.getAttribute("aria-label")));
    const visible = sel => page.waitForFunction(s => [...document.querySelectorAll(s)].some(el => el.offsetWidth), {}, sel);
    const gone = sel => page.waitForFunction(s => ![...document.querySelectorAll(s)].some(el => el.offsetWidth), {}, sel);
    // 사람이 누른 것과 같은 실제 마우스 클릭(브라우저가 "사용자가 눌렀다"고 인정해야 소리가 난다)
    const clickVisible = async sel => { const h = await page.evaluateHandle(s => [...document.querySelectorAll(s)].find(x => x.offsetWidth), sel); await h.asElement().click(); };

    for (const vp of [{ name: "m", width: 390, height: 844, isMobile: true, hasTouch: true }, { name: "pc", width: 1366, height: 860 }]) {
      await page.setViewport(vp);
      const entryPath = vp.isMobile ? "/live-room/" + seller.id : "/live/" + tag;
      await page.goto(origin + entryPath, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => {
        const v = document.querySelector('[data-testid="live-entrance-preview"] video');
        return v && v.currentTime > 0.4 && !v.paused;
      });
      await page.evaluate(() => {
        [...document.querySelectorAll("button")].find(b => b.innerText.includes("나중에 입력"))?.click();
        window.__preview = document.querySelector('[data-testid="live-entrance-preview"] video');
        window.__previewTime = window.__preview.currentTime;
      });
      const enter = await page.evaluateHandle(() => [...document.querySelectorAll("button")].find(b => b.innerText.includes("지금 시청하기")));
      await enter.asElement().click();
      await visible('[data-testid="live-video-stage"] video');
      await page.waitForFunction(() => {
        const v = document.querySelector('[data-testid="live-video-stage"] video');
        return v && v.currentTime > window.__previewTime && !v.paused;
      });
      assert.ok(await page.evaluate(() => window.__low && window.__rebufferLive && window.__loads.length === 1 &&
        window.__preview === document.querySelector('[data-testid="live-video-stage"] video')), "입장 중 같은 저지연 영상 한 번만 연결");
      ok(`[${vp.name}] 대문에서 시청 입장 시 영상 이어보기`);
      if (vp.isMobile) {
        await page.evaluate(() => { window.__latency = 7; });
        await page.waitForFunction(() => window.__rate === 1.05, { timeout: 25000 });
        await page.evaluate(() => { window.__buffer = 1; });
        await page.waitForFunction(() => window.__rate === 1, { timeout: 6000 });
        assert.equal(await page.evaluate(() => window.__loads.length), 1);
        ok("[m] 재접속 없이 지연 보정 후 버퍼 부족 시 정상 속도 복귀");
        await page.evaluate(() => { window.__latency = 10; window.__buffer = 4; });
        await page.waitForFunction(() => window.__rate === 1.08, { timeout: 25000 });
        await page.evaluate(() => document.querySelector("video").dispatchEvent(new Event("waiting")));
        await pause(2500);
        assert.equal(await page.evaluate(() => window.__rate), 1);
        ok("[m] 대기 신호를 받으면 따라잡기를 즉시 멈추고 정상 속도로 회복");
      }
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
      await page.waitForFunction(() => {
        const v = document.querySelector("video");
        return v && v.currentTime > 30 && v.readyState >= 2;
      });
      await page.waitForFunction(() => document.querySelector("video").currentTime > 54);
      const beforeBack = await page.evaluate(() => document.querySelector("video").currentTime);
      const back = '[data-testid="ivs-back-ten"]';
      assert.equal(await page.$eval(back, b => b.innerText.trim()), "10초");
      assert.equal(await page.$(back + ' svg'), null);
      await clickVisible('[data-testid="live-rewind"]');
      await clickVisible(back);
      await clickVisible(back);
      await page.waitForFunction(before => {
        const v = document.querySelector("video");
        return !v.seeking && !v.paused && Math.abs(v.currentTime - (before - 30)) < 3;
      }, { timeout: 8000 }, beforeBack);
      ok(`[${vp.name}] 상단과 막대의 10초 되감기 세 번 누적`);
      await snap(vp.name + "-3-rewind");
      const slider = await page.$('[data-testid="ivs-timeshift-bar"] input[type=range]');
      const track = await slider.boundingBox();
      const productBar = await (await page.$('[data-testid="live-featured-product"]')).boundingBox();
      const playbackBar = await (await page.$('[data-testid="ivs-timeshift-bar"]')).boundingBox();
      assert.ok(productBar.y >= playbackBar.y + playbackBar.height + 7, "상품과 구간 이동 바 터치 영역 분리");
      for (const ratio of [0.8, 0.15, 0.9, 0.5]) {
        const x = Math.round(track.x + track.width * ratio), y = Math.round(track.y + track.height / 2);
        assert.equal(await page.evaluate((x, y) => document.elementFromPoint(x, y)?.type, x, y), "range");
        if (vp.isMobile) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await page.waitForFunction(target => {
          const v = document.querySelector("video");
          return !v.seeking && !v.paused && Math.abs(v.currentTime - target) < 3;
        }, { timeout: 8000 }, ratio * 66);
      }
      ok(`[${vp.name}] 앞뒤 네 구간 연속 이동`);
      await page.waitForFunction(() => Math.abs(document.querySelector("video").currentTime - 33) < 2);
      const loadsAtSeek = await page.evaluate(() => {
        window.__missingRecording = true;
        document.dispatchEvent(new Event("visibilitychange"));
        return window.__loads.length;
      });
      await pause(10500);
      const continued = await page.evaluate(() => {
        window.__missingRecording = false;
        return { position: document.querySelector("video").currentTime, loads: window.__loads.length };
      });
      assert.equal(continued.loads, loadsAtSeek, "녹화 주소가 잠시 누락돼도 실시간으로 바뀌지 않음");
      assert.ok(continued.position > 39 && continued.position < 50, "중간부터 이어서 재생");
      ok(`[${vp.name}] 녹화 중간 탐색과 연속 재생, 장바구니 영역 분리`);
      await clickVisible('[data-testid="ivs-go-live"]');
      await gone('[data-testid="ivs-timeshift-bar"]');
      await page.waitForFunction(() => { const v = [...document.querySelectorAll("video")].find(x => x.offsetWidth); return v && v.currentSrc.includes("kbtest-live"); });
      await visible('[data-testid="live-rewind"]');
      ok(`[${vp.name}] [실시간 보기] → 지금 방송으로 복귀`);
    }

    // 다른 탭의 대문에서도 시청 화면에서 담은 수량이 즉시 보이는지 확인한다.
    const lobby = await browser.newPage();
    await lobby.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await lobby.setRequestInterception(true);
    lobby.on("request", req => {
      const url = new URL(req.url());
      if (url.hostname === "player.live-video.net") return req.respond({ status: 200, contentType: "application/javascript", body: MOCK });
      if (url.origin === origin && url.pathname === "/__rewind/kbtest-live.mp4") return req.respond({ status: 200, contentType: "video/mp4", body: fs.readFileSync(hlsFolder + "/kbtest-live.mp4") });
      return url.origin === origin || ["data:", "blob:"].includes(url.protocol) ? req.continue() : req.abort();
    });
    const countInLobby = count => lobby.waitForFunction(n => [...document.querySelectorAll('[data-testid="channel-cart"]')]
      .some(b => b.offsetWidth && [...b.querySelectorAll("span")].some(s => s.textContent.trim() === String(n))), { polling: 250, timeout: 25000 }, count);
    await lobby.goto(origin + "/live-room/" + seller.id, { waitUntil: "domcontentloaded" });
    await lobby.waitForSelector('[data-testid="channel-cart"]', { visible: true });
    await page.bringToFront();

    // 5) 장바구니
    const cartAnswer = async (context, confirm, productName) => {
      const prompt = await context.waitForSelector('[role="alertdialog"][aria-label="장바구니에 담을까요?"]', { visible: true });
      assert.ok((await prompt.evaluate(el => el.innerText)).includes(productName));
      const buttons = await prompt.$$("button");
      const choice = confirm ? "확인" : "취소";
      const button = (await Promise.all(buttons.map(async b => (await b.evaluate(el => el.textContent.trim())) === choice ? b : null))).find(Boolean);
      assert.ok(button);
      await button.click();
      await context.waitForSelector('[role="alertdialog"]', { hidden: true });
    };
    const cartNotice = name => page.waitForFunction(productName =>
      [...document.querySelectorAll('[role="status"]')].some(el =>
        el.offsetWidth && el.textContent.includes("장바구니에 담았어요.") && el.textContent.includes(productName)),
      { timeout: 8000 }, name);
    assert.equal(await db.cartItem.count({ where: { userId: "klb-dev-buyer" } }), 0, "테스트 전용 구매자의 기존 장바구니를 확인하세요.");
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await visible('[title="장바구니 담기"]');
    await clickVisible('[title="장바구니 담기"]');
    await cartAnswer(page, false, "자체 송출 시험 상품");
    assert.equal(await db.cartItem.count({ where: { userId: "klb-dev-buyer" } }), 0);
    ok("[m] 장바구니 취소 시 상품 미추가");
    await clickVisible('[title="장바구니 담기"]');
    await cartAnswer(page, true, "자체 송출 시험 상품");
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="장바구니"] span')].some(s => s.offsetWidth && s.textContent.trim() === "1"));
    await cartNotice("자체 송출 시험 상품");
    await countInLobby(1);
    await snap("m-4-cart-badge");
    ok("[m] 방송 상품 바 장바구니 담기 → 위쪽 장바구니 숫자 바로 1");
    // 상품 목록에서 상품을 누르면 구매 창 → 장바구니 버튼이 있어야 함
    await page.evaluate(() => [...document.querySelectorAll("p")].find(p => p.offsetWidth && p.textContent.includes("자체 송출 시험 상품")).click());
    await page.waitForFunction(() => [...document.querySelectorAll('[role="button"]')].some(b => b.offsetWidth && b.textContent.includes("자체 송출 시험 상품")));
    await snap("m-5-product-list");
    // 목록에서 바로 [담기]
    await clickVisible('[data-testid="live-list-cart"]');
    await cartAnswer(page, true, "자체 송출 시험 상품");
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
    await cartAnswer(frame, true, "빨강");
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="장바구니"] span')].some(s => s.offsetWidth && s.textContent.trim() === "3"));
    await cartNotice("옵션 있는 시험 상품");
    await countInLobby(3);
    await lobby.setViewport({ width: 1366, height: 850 });
    await lobby.goto(origin + "/live/" + tag, { waitUntil: "domcontentloaded" });
    await countInLobby(3);
    await lobby.close();
    ok("상품 두 종류 총 세 개, 모바일 대문 실시간 반영과 PC 대문 재입장 수량 일치");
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
    assert.equal(await page.$('[data-testid="live-cart-sheet"] a[href="/cart"]'), null);
    const sheet = await page.$eval('[data-testid="live-cart-sheet"]', el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width }; });
    assert.ok(Math.abs(sheet.bottom - 844) < 2 && sheet.top > 150 && sheet.w === 390, "장바구니 아래 시트 위치 " + JSON.stringify(sheet));
    ok("[m] 장바구니 버튼 → 아래에서 올라오는 시트(위쪽에 방송 보임)");
    await snap("m-7-cart-panel");
    await clickVisible('[data-testid="live-cart-checkout"]');
    const ch = await (await page.waitForSelector('[data-testid="live-cart-checkout-frame"]')).contentFrame();
    await ch.waitForFunction(() => document.body && /결제|주문/.test(document.body.innerText) && location.pathname === "/checkout", { timeout: 120000 });
    const checkoutText = await ch.evaluate(() => document.body.innerText);
    assert.ok(checkoutText.includes("자체 송출 시험 상품") && checkoutText.includes("옵션 있는 시험 상품"), "두 상품이 결제 화면에");
    assert.ok(!checkoutText.includes("SNS 계정"), "방송 주문에 SNS 계정 입력이 없어야 함");
    assert.ok(checkoutText.includes("29,000"), "방송 특가 29,000원 유지");
    assert.ok(await page.evaluate(() => location.pathname.endsWith("/watch")), "방송 화면 그대로");
    await snap("m-8-cart-checkout");
    ok("[m] 장바구니 [이 방송 상품 주문하기] → 방송 화면 위 결제 창(특가 29,000원 유지), 방송 화면 유지");

    // 바로 구매도 장바구니 주문과 같은 결제 화면을 사용하되, 방송과 수량은 그대로 넘긴다.
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await visible('[data-testid="live-featured-product"]');
    await page.evaluate(() => [...document.querySelectorAll('[data-testid="live-featured-product"] button')].find(b => b.innerText.includes("구매하기")).click());
    const buy = await (await page.waitForSelector('iframe[title="상품 상세"]')).contentFrame();
    await buy.waitForFunction(() => document.querySelector("button[data-strong]:not([disabled])") &&
      document.body.innerText.includes("29,000"));
    // 로그인 상태가 반영된 이후 구매하기를 누른다.
    await buy.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.innerText.trim() === "장바구니" && !b.disabled));
    await buy.evaluate(() => [...document.querySelectorAll("button[data-strong]")].find(b => b.innerText.includes("구매하기")).click());
    await buy.waitForFunction(() => location.pathname === "/checkout" && document.body.innerText.includes("29,000"), { timeout: 90000 });
    assert.equal(new URL(buy.url()).searchParams.get("live"), live.id);
    assert.ok(!(await buy.evaluate(() => document.body.innerText)).includes("SNS 계정"));
    ok("[m] 바로 구매 → 방송 특가 유지, SNS 계정 입력 없음");

    // PC: 상품 누르면 뜨는 창에 장바구니
    await page.setViewport({ width: 1366, height: 860 });
    await page.goto(origin + "/live/" + tag + "/watch", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => [...document.querySelectorAll("*")].some(el => el.offsetWidth && el.children.length === 0 && el.textContent === "자체 송출 시험 상품"));
    await page.evaluate(() => { const el = [...document.querySelectorAll("div[class*='cursor-pointer']")].find(d => d.offsetWidth && d.textContent.includes("자체 송출 시험 상품")); el.click(); });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.offsetWidth && b.textContent.trim() === "장바구니"));
    await snap("pc-4-product-modal");
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.offsetWidth && b.textContent.trim() === "장바구니").click());
    await cartAnswer(page, false, "자체 송출 시험 상품");
    ok("[pc] 상품 구매 창에서도 장바구니에 추가하기 전에 확인");

    assert.deepEqual(errors, [], "화면 오류 없음: " + errors.join(" | "));
    ok("화면 오류(pageerror) 0건");
    console.log(`\n통과 ${results.length}개`);
  } catch (e) {
    // 실패하면 그 순간 화면과 재생 상태를 남긴다
    const pages = browser ? await browser.pages().catch(() => []) : [];
    const pg = pages.find(tab => tab.url().includes("/watch")) ?? pages[pages.length - 1];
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
    for (const file of fs.readdirSync(hlsFolder)) {
      if (file === "kbtest-live.mp4" || /^test(?:[0-9]+[.]ts|[.]m3u8)$/.test(file)) fs.unlinkSync(hlsFolder + "/" + file);
    }
    fs.rmdirSync(hlsFolder);
    if (live) {
      await db.cartItem.deleteMany({ where: { userId: "klb-dev-buyer", productId: { in: [product.id, variantProduct.id] } } }).catch(() => {});
      await db.liveStreamProduct.deleteMany({ where: { liveStreamId: live.id } }).catch(() => {});
      await db.liveStream.delete({ where: { id: live.id } }).catch(() => {});
    }
    for (const p of [product, variantProduct]) if (p) {
      await db.productVariant.deleteMany({ where: { productId: p.id } }).catch(() => {});
      await db.product.delete({ where: { id: p.id } }).catch(() => {});
    }
    if (sellerBefore !== undefined) await db.sellerProfile.updateMany({
      where: { userId: "klb-dev-live", ivsPlaybackUrl: LIVE_URL }, data: { ivsPlaybackUrl: sellerBefore },
    });
    await db.$disconnect();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
