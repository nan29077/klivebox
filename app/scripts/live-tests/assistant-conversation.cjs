// DB와 외부 통신 없이 실제 React 화면과 오디오 훅을 Chromium에서 검사한다.
// node scripts/live-tests/assistant-conversation.cjs [--real-time]
const { build } = require("esbuild");
const puppeteer = require("puppeteer");
const assert = require("node:assert/strict");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  const bundle = await build({
    stdin: {
      contents: `
      import {createRoot} from "react-dom/client";
      import {ToastProvider} from "@/components/ui/Toast";
      import Screen from "@/components/seller/live/LiveAssistantScreen";
      import {ruleParse,findWake} from "@/lib/live/voiceCommand";
      import ProductBuySection,{ChoicePrice,ChoiceStock} from "@/components/shared/ProductBuySection";
      const root = createRoot(document.getElementById("app"));
      window.buyer = (mode="mobile") => {
        const p = window.writes[0];
        const variants=p.variants.map((v,i)=>({...v,id:"v"+i,...(mode==="deal" && {price:p.basePrice,stock:i===1?0:3})}));
        const single=mode==="single";
        root.render(<ProductBuySection key={mode} productId="p0" liveStreamId={p.liveId} fromLive isVoice defaultSellerId="test"
          intro={<div id="summary"><ChoicePrice>기본가</ChoicePrice><ChoiceStock stock={p.stock}/></div>}
          quantity={single ? 4 : 1} livePrice={mode==="deal"?20000:null} productName={p.name} variants={single?[]:variants}
          optionGroups={single?[]:p.optionGroups} stock={single?3:p.stock} basePrice={p.basePrice} />);
      };
      window.parse = ruleParse; window.wake = findWake;
      if(!window.desktop) root.render(<ToastProvider><Screen onClose={()=>{}}/></ToastProvider>);
    `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "standalone",
        setup(b) {
          b.onResolve(
            {
              filter:
                /^(next\/navigation|next-auth\/react|@\/components\/shared\/(AppDialog|Icon|GuestPurchaseModal|WishlistButton))$/,
            },
            (a) => ({ path: a.path, namespace: "buyer" }),
          );
          b.onLoad({ filter: /.*/, namespace: "buyer" }, () => ({
            contents: `
            export const useRouter=()=>({refresh(){},push(url){window.checkout=url}});
            export const useSession=()=>({data:{user:{}},status:"authenticated"});
            export const useAppDialog=()=>({appConfirm:async()=>true,appAlert:msg=>window.alerted=msg});
            export const Icon=()=>null;
            export default function Stub(){return null}
          `,
          }));
          b.onResolve({ filter: /^(next\/link|@\/components\/live\/IvsPlayer)$/ }, (a) => ({
            path: a.path,
            namespace: "skip",
          }));
          b.onLoad({ filter: /.*/, namespace: "skip" }, () => ({
            contents: "export default function Stub(){return null}",
          }));
        },
      },
    ],
  });
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  try {
    let page = await browser.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") console.warn(msg.text());
    });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(String(e));
      console.error(e.message);
    });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on("request", (req) =>
      req.isNavigationRequest()
        ? req.respond({
            contentType: "text/html",
            body: '<meta name="viewport" content="width=device-width"><div id="app"></div>',
          })
        : req.resourceType() === "image" || req.url() === "https://localhost/favicon.ico"
          ? req.respond({ status: 204 })
          : req.abort(),
    );
    await page.goto("https://localhost/");
    await page.evaluate(() => {
      sessionStorage.setItem("klb.assistant.open", String(Date.now()));
      window.calls = [];
      window.writes = [];
      window.spoken = [];
      window.nameWord = "루비";
      window.AudioContext = class {
        sampleRate = 48000;
        createMediaStreamSource() {
          return { connect() {} };
        }
        createScriptProcessor() {
          return (window.processor = { connect() {}, disconnect() {} });
        }
        close() {
          return Promise.resolve();
        }
      };
      window.broadcast = {
        enabled: true,
        device: "송출",
        stop() {
          this.stopped = true;
        },
      };
      window.same = true;
      window.opens = 0;
      window.devices = [];
      navigator.mediaDevices.getUserMedia = async () => {
        if (window.denied) throw new DOMException("테스트 권한 거부", "NotAllowedError");
        window.opens++;
        const track = (window.track = {
          device: window.same ? "송출" : "비서",
          muted: false,
          readyState: "live",
          stop() {
            this.readyState = "ended";
          },
        });
        window.devices.push(track.device);
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      };
      setInterval(() => {
        if (!window.stall && window.processor?.onaudioprocess) window.frame(window.zero ? 0 : 0.00001, 1);
      }, 60);
      speechSynthesis.speak = (u) => {
        window.spoken.push(u.text);
        if (window.blockReceipt && u.text.startsWith("상품 등록이 완료되었습니다.")) {
          window.blockReceipt = false;
          u.onerror();
          return;
        }
        if (window.dropEnd) {
          window.dropEnd = false;
          return;
        }
        if (window.overlap) {
          window.overlap = false;
          window.frame(-0.18, 2);
          u.onend();
          window.say("원피스");
          return;
        }
        setTimeout(() => u.onend?.(), 20);
      };
      window.cancellations = 0;
      speechSynthesis.cancel = () => {
        window.cancellations++;
      };
      window.frame = (level, n) => {
        for (let i = 0; i < n; i++)
          window.processor.onaudioprocess({
            inputBuffer: { getChannelData: () => new Float32Array(4096).fill(level) },
          });
      };
      window.say = (s, delay = 0) => {
        window.phrase = s;
        window.delay = delay;
        window.frame(0.33, 4);
        window.frame(0, 12);
      };
      window.fetch = async (url, opts = {}) => {
        const live = { id: "test", title: "모의 방송", status: "LIVE", platform: "YOUTUBE" };
        if (url.startsWith("/api/products/stock?")) {
          const p = window.writes[0];
          return Response.json([
            {
              id: "p0",
              stock: 50,
              basePrice: p.basePrice,
              variants: p.variants.map((v, i) => ({ ...v, id: "v" + i, stock: i ? v.stock : 0 })),
            },
          ]);
        }
        if (url === "/api/cart") {
          window.cart = JSON.parse(opts.body);
          return Response.json({}, { status: 201 });
        }
        if (url === "/api/live") return Response.json({ lives: [live] });
        if (url.includes("assistant/command")) {
          if (opts.method === "POST") {
            const body = JSON.parse(opts.body);
            if (body.action === "set_stock_default")
              return Response.json({ savedStock: (window.stockDefault = body.stock) });
            if (body.action === "confirm_draft") return Response.json({ approval: "manual" });
            if (body.action === "set_wake") {
              window.nameWord = body.wakeWord;
              return Response.json({ wakeWord: window.nameWord });
            }
            throw Error("차단한 명령");
          }
          const lookup = new URL(url, location.href).searchParams.get("registration");
          const index = window.writes.findIndex(p => p.requestId === lookup);
          if (lookup && window.loseLookup) {
            window.loseLookup = false;
            throw new Error("목록 응답 유실");
          }
          return Response.json({
            live,
            verifiedProductId: index >= 0 ? "p" + index : null,
            aiReady: true,
            sellerId: "test",
            savedStock: window.stockDefault,
            shippingSaved: !!window.stockDefault,
            wakeWord: window.nameWord,
            products: window.omitProducts
              ? []
              : window.writes.map((p, i) => ({
                  ...p,
                  productId: "p" + i,
                  no: i + 1,
                  price: p.basePrice,
                  stock: window.wrongStock ? 1 : p.stock,
                })),
            shippingDefaults: { shippingFee: 3000, freeShippingThreshold: 50000 },
          });
        }
        if (url.endsWith("/quick-product")) {
          if (window.rejectProduct) return Response.json({ error: "상품 저장 실패" }, { status: 400 });
          window.writes.push(JSON.parse(opts.body));
          if (window.loseSave) {
            window.loseSave = false;
            throw new Error("저장 응답 유실");
          }
          return Response.json({
            product: { id: "p" + (window.writes.length - 1) },
          });
        }
        if (!url.endsWith("assistant/hear")) throw Error("외부 요청 차단");
        const f = opts.body;
        const wake = window.wake(window.phrase, window.nameWord);
        const text = wake.found ? wake.rest : window.phrase;
        const heard = wake.found || f.get("awake") === "1" || f.get("mode") === "button";
        const delay = window.delay;
        const wav = new Int16Array(await f.get("audio").arrayBuffer(), 44);
        window.calls.push({
          text,
          heard,
          field: f.get("asking"),
          ms: (wav.length - wav.findIndex((x) => x !== 0)) / 16,
          first: wav.find((x) => x !== 0),
          old: wav.some((x) => x < 0),
        });
        if (delay) await new Promise((r) => setTimeout(r, delay));
        return Response.json({
          heard,
          woke: wake.found,
          text,
          command: window.parse(text),
          approval: f.get("draft") ? "voice" : null,
        });
      };
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const preview = process.argv.includes("--preview");
    if (preview) await page.addStyleTag({ path: "tmp/assistant.css" });
    const click = async (label) =>
      page.evaluate((label) => {
        const el = [...(document.querySelector("dialog[open]") || document).querySelectorAll("button")].find(
          (b) => b.innerText.trim() === label && !b.disabled,
        );
        if (!el) throw Error("버튼 없음 " + label + " " + document.body.innerText.slice(-350));
        el.click();
      }, label);
    const say = (s, d = 0) => page.evaluate((s, d) => window.say(s, d), s, d);
    const step = async (label) =>
      page.waitForFunction(
        (label) => {
          const root = document.querySelector("dialog[open]");
          return (
            root?.querySelector('[aria-current="step"]')?.innerText === label &&
            root.innerText.includes("답변을 기다리고 있어요")
          );
        },
        {},
        label,
      );
    const value = (key) => page.$eval("dialog [name=" + key + "]", (el) => el.value);
    const fill = (key, text) =>
      page.evaluate(
        (key, text) => {
          const el = document.querySelector("dialog [name=" + key + "]");
          el.focus();
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, text);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        },
        key,
        text,
      );
    await page.waitForFunction(() => document.body.innerText.includes("루비"));
    await page.evaluate(() =>
      [...document.querySelectorAll("label")]
        .find((el) => el.innerText.includes("방송용 빠른 등록"))
        .querySelector("input")
        .click(),
    );

    await page.waitForFunction(() => window.processor?.onaudioprocess);
    await page.evaluate(() => {
      window.startWake = performance.now();
      window.say("헤이 루비");
    });
    await page.waitForSelector("dialog[open]");
    const renderMs = await page.evaluate(() => performance.now() - window.startWake);
    console.log("가상 음성 전달부터 팝업 표시 확인", Math.round(renderMs), "ms");
    await step("상품명");
    if (preview) await page.screenshot({ path: "tmp/assistant-name.png" });
    const wakeMs = await page.evaluate(() => window.calls.at(-1).ms - (4 * 4096) / 48);
    assert.ok(wakeMs < 350);
    console.log("호출 후 무음 구간", wakeMs.toFixed(0), "ms");
    for (let i = 0; i < 20; i++) {
      await page.evaluate(() => window.frame(-0.5, 3));
      await click("처음부터 다시");
      await say("꽃무늬 원피스" + i);
      await step("옵션");
      assert.equal(await value("name"), "꽃무늬 원피스" + i);
      const clip = await page.evaluate(() => window.calls.at(-1));
      const silence = clip.ms - (4 * 4096) / 48;
      assert.ok(silence >= 249 && silence <= 350);
      if (!i) console.log("빠른 상품명 종료 무음", silence.toFixed(0), "ms");
      assert.ok(clip.first > 0 && !clip.old);
      await click("취소");
      await say(i % 2 ? "루비야" : "헤이 루비");
      await step("상품명");
    }
    console.log("즉시 재시작 20회 · 취소 후 재호출 20회 통과");
    await page.evaluate(() => (window.dropEnd = true));
    await click("이 항목 다시 듣기");
    await step("상품명");
    await page.evaluate(() => (window.overlap = true));
    await click("이 항목 다시 듣기");
    await step("옵션");
    assert.ok(await page.evaluate(() => window.calls.at(-1).old));
    await click("처음부터 다시");
    await step("상품명");
    console.log("안내 종료 누락 후 복구와 안내 끝부분에 겹친 답변 시작 보존 통과");

    // 새 질문 직후 PCM 프레임을 주지 않으면 준비 완료로 표시하지 않는다.
    await page.evaluate(() => {
      window.stall = true;
      window.say("원피스", 250);
      window.say("빨간 파랑 노랑");
    });
    await page.waitForFunction(
      () =>
        document.querySelector("dialog")?.innerText.includes("마이크 입력 확인 중") &&
        document.querySelector('[aria-current="step"]')?.innerText === "가격",
    );
    await page.evaluate(() => (window.stall = false));
    await step("가격");
    assert.equal(await value("name"), "원피스");
    await say("2만 3천 원");
    await step("재고");
    await say("각각 10개");
    await step("배송비");
    assert.equal(await value("stock"), "30");
    await page.evaluate(() => {
      window.track.muted = true;
      window.track.onmute();
    });
    await page.waitForFunction(() => document.querySelector("dialog").innerText.includes("마이크 복구 중"));
    await page.evaluate(() => {
      window.track.muted = false;
      window.track.onunmute();
    });
    await step("배송비");
    await page.evaluate(() => {
      window.dispatchEvent(new Event("pagehide"));
      window.dispatchEvent(new Event("pageshow"));
    });
    await step("배송비");
    await page.evaluate(() => (window.zero = true));
    await page.waitForFunction(() => document.querySelector("dialog").innerText.includes("입력 신호가 없어요"), {
      timeout: 6000,
    });
    await page.evaluate(() => (window.zero = false));
    await step("배송비");
    const opens = await page.evaluate(() => {
      window.stall = true;
      return window.opens;
    });
    await page.waitForFunction((n) => window.opens > n, { timeout: 6000 }, opens);
    await page.evaluate(() => (window.stall = false));
    await step("배송비");
    assert.equal(await value("stock"), "30");
    await page.evaluate(() => {
      window.denied = true;
      window.track.onended();
    });
    await page.waitForFunction(() => document.querySelector("dialog").innerText.includes("마이크 다시 연결"));
    assert.equal(await value("price"), "23000");
    await page.evaluate(() => {
      window.denied = false;
      window.same = false;
    });
    await click("마이크 다시 연결");
    await step("배송비");
    assert.ok(
      await page.evaluate(
        () =>
          window.broadcast.enabled &&
          !window.broadcast.stopped &&
          window.devices.includes("송출") &&
          window.devices.includes("비서"),
      ),
    );
    console.log(
      "분석 중 연속 답변, 프레임 중단·복구, 화면 복귀, 권한 실패 후 재연결, 같은 장치·다른 장치 송출 트랙 유지",
    );
    await page.evaluate(() => {
      window.say("배송비 3천 원에 5만 원 이상 무료", 250);
      window.say("등록해 줘");
    });
    await step("확인");
    await wait(150);
    assert.equal(await page.evaluate(() => window.writes.length), 0);
    await say("네");
    await wait(100);
    await say("응");
    await wait(100);
    assert.equal(await page.evaluate(() => window.writes.length), 0);
    await say("아니야");
    await step("배송비");
    await say("이전 단계");
    await step("재고");
    await say("각각 10개");
    await step("확인");
    await say("옵션 지워 줘");
    await page.waitForFunction(() => document.querySelector("dialog").innerText.includes("단일 상품"));
    await step("확인");
    await click("처음부터 다시");

    await say("이전 상품", 350);
    await click("처음부터 다시");
    await say("지연과 무관한 상품");
    await step("옵션");
    await wait(400);
    assert.equal(await value("name"), "지연과 무관한 상품");
    await click("처음부터 다시");
    await say("뒤늦은 상품", 350);
    await click("직접 입력");
    await fill("name", "새 원피스");
    await wait(450);
    assert.equal(await value("name"), "새 원피스");
    await click("음성으로 전환");
    await step("옵션");
    await say("없음");
    await step("가격");
    await say("23000원");
    await step("재고");
    await say("10개");
    await step("배송비");
    await say("5만 원 이상 무료배송");
    await page.waitForFunction(() => document.querySelector("dialog [name=freeShippingThreshold]")?.value === "50000");
    await step("배송비");
    if (preview) await page.screenshot({ path: "tmp/assistant-ship.png" });
    await say("삼천 원 사천 원");
    await page.waitForSelector("dialog [role=alert]");
    await step("배송비");
    assert.equal(await value("price"), "23000");
    assert.equal(await value("freeShippingThreshold"), "50000");
    await click("이 항목 다시 듣기");
    await step("배송비");
    await click("일시정지");
    await click("이어서 등록");
    await step("배송비");
    for (const seconds of [2, 19, 21, 30]) {
      if (process.argv.includes("--real-time")) await wait(seconds * 1000);
      else
        await page.evaluate((ms) => {
          const now = Date.now;
          Date.now = () => now() + ms;
        }, seconds * 1000);
      await say(seconds === 21 ? "삼천 원 삼천 원" : "3천 원", seconds === 30 ? 500 : 0);
      await step("확인");
      for (const [key, val] of Object.entries({
        price: "23000",
        stock: "10",
        shippingFee: "3000",
        freeShippingThreshold: "50000",
      }))
        assert.equal(await value(key), val);
      if (seconds === 21) {
        await say("3천 원");
        await step("확인");
        assert.equal(await value("price"), "23000");
      }
      console.log(seconds + "초 응답 배송비·기준 유지");
      await fill("shippingFee", "");
      await click("음성으로 전환");
      await step("배송비");
    }
    await click("취소");
    await click("듣기 멈춤");
    await click("모의 등록");
    await fill("name", "직접 상품");
    await click("없음");
    await fill("price", "23000");
    await fill("stock", "10");
    await click("3,000원");
    await click("모의 등록 완료");
    assert.equal(await page.evaluate(() => window.writes.length), 0);
    const success = '[data-registration="success"]';
    const failure = '[data-registration="error"]';
    assert.equal(await page.$(success), null);
    await page.evaluate(() =>
      [...document.querySelectorAll("label")]
        .find((el) => el.innerText.includes("연속 등록"))
        .querySelector("input")
        .click(),
    );
    await click("직접 입력으로 등록");
    await fill("name", "수동 상품");
    await fill("options", "색상: 빨강, 파랑\n사이즈: S, M, L");
    await click("옵션 적용");
    await click("템플릿 저장");
    await fill("price", "23000");
    await fill("stock", "10");
    await click("각각 10개");
    await click("3,000원");
    await fill("freeShippingThreshold", "50000");
    await page.evaluate(() => {
      const el = document.querySelector('dialog input[aria-label="빨강/S 추가금"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "1500");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    if (preview) await page.screenshot({ path: "tmp/assistant-options.png" });
    await click("상품 정보 읽어주기");
    await page.waitForFunction(() => window.spoken.at(-1)?.includes("60개"));
    await click("상품 등록하기");
    await page.waitForFunction(() => window.writes.length === 1);
    const saved = await page.evaluate(() => window.writes[0]);
    assert.equal(saved.stock, 60);
    assert.equal(saved.variants.length, 6);
    assert.equal(saved.variants[0].name, "빨강/S");
    assert.equal(saved.variants[0].price, 24500);
    assert.equal(saved.freeShippingThreshold, 50000);
    assert.equal(saved.shippingFee, 3000);
    assert.ok(saved.variants.every(v => v.stock === 10));
    await page.waitForFunction(() => document.querySelector("dialog input[name=name]")?.value === "");
    const receipt = await page.$eval("dialog[open] " + success, (el) => el.innerText);
    for (const detail of [
      "상품 등록이 완료되었습니다.",
      "수동 상품",
      "23,000원",
      "24,500원",
      "1번",
      "60개",
    ]) {
      assert.ok(receipt.includes(detail), detail);
    }
    await click("확인");
    await click("이전 옵션 복사");
    assert.equal(await value("options"), "색상: 빨강, 파랑\n사이즈: S, M, L");
    await click("없음");
    await click("템플릿 불러오기");
    assert.ok((await value("options")).includes("사이즈: S, M, L"));
    await click("취소");

    await page.waitForFunction(() => !document.querySelector("dialog[open]"));
    await click("버튼으로");
    await click("기본 재고 저장");
    await page.waitForFunction(() => document.body.innerText.includes("단일 상품 재고 10개 자동 적용"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForFunction(() => document.body.innerText.includes("저장한 배송 조건 자동 적용"));
    await click("듣기 시작");
    await page.waitForFunction(() => window.processor?.onaudioprocess);
    await wait(120);
    for (let i = 0; i < 5; i++) {
      await click("말하기");
      await step("상품명");
      await click("이 항목 다시 듣기");
      await step("상품명");
      await click("취소");
      await wait(120);
    }
    await click("말하기");
    await step("상품명");
    const before = await page.evaluate(() => window.writes.length);
    for (let i = 0; i < 20; i++) {
      if (i === 10) {
        await click("음성 켜짐");
        await step("상품명");
      }
      await say("꽃무늬 원피스" + i + " 옵션 없이 2만 3천 원");
      await step("확인");
      assert.equal(await value("stock"), "10");
      assert.equal(await value("shippingFee"), "3000");
      await say(i % 2 ? "등록해 줘" : "이대로 등록");
      await step("상품명");
      assert.ok(await page.$eval("dialog[open] " + success, (el, i) => el.innerText.includes("꽃무늬 원피스" + i), i));
    }
    const orders = await page.evaluate((n) => window.writes.slice(n), before);
    console.log(await page.$eval('[data-testid="voice-timing"]', (el) => el.textContent));
    assert.equal(orders.length, 20);
    assert.equal(new Set(orders.map((p) => p.requestId)).size, 20);
    assert.ok(
      orders.every((p, i) => p.name === "꽃무늬 원피스" + i && p.basePrice === 23000 && p.variants.length === 0),
    );
    console.log("버튼 방식, 음성 안내 켜기·끄기, 기본값, 목록 재조회, 연속 20회 통과");
    await click("취소");
    await click("부르는 말로");
    await wait(150);
    const longStart = await page.evaluate(() => {
      const start = window.calls.length;
      window.phrase =
        "헤이 루비 원피스 빨간 파랑 노랑 세 가지, 2만 3천 원, 각각 10개, 배송비 3천 원에 5만 원 이상 무료";
      for (let i = 0; i < 18; i++) {
        window.frame(0.35, 3);
        window.frame(0.04, 2);
      }
      window.frame(0, 12);
      return start;
    });
    await step("확인");
    assert.equal(await value("name"), "원피스");
    assert.equal(await value("stock"), "30");
    assert.ok(await page.evaluate((n) => window.calls.length === n + 1 && window.calls[n].ms > 7500, longStart));
    await page.evaluate(() => {
      window.omitProducts = true;
    });
    await say("등록해 줘");
    await page.waitForFunction(
      () =>
        !document.querySelector("dialog[open]") &&
        document.body.innerText.includes("목록에서 상품을 확인하지 못했어요"),
    );
    await page.click('[aria-label="등록 오류 닫기"]');

    await page.evaluate(() => {
      window.omitProducts = false;
      window.wrongStock = true;
    });
    await say("루비야 원피스 옵션 없이 2만 3천 원");
    await step("확인");
    await say("등록해 줘");
    await page.waitForFunction(
      () =>
        !document.querySelector("dialog[open]") &&
        document.body.innerText.includes("목록에서 상품을 확인하지 못했어요"),
    );
    assert.ok(await page.$eval('[data-testid="voice-timing"]', (el) => el.textContent.includes("저장 확인 21건")));
    assert.ok(await page.$(failure));
    assert.equal(await page.$(success), null);
    await page.evaluate(() => {
      window.wrongStock = false;
      window.rejectProduct = true;
    });
    await say("루비야 원피스 옵션 없이 2만 3천 원");
    await step("확인");
    await say("등록해 줘");
    await page.waitForSelector("dialog[open] " + failure);
    assert.equal(await page.$(success), null);
    assert.equal(await value("name"), "원피스");
    await click("취소");
    await page.evaluate(() => {
      window.rejectProduct = false;
      for (const [name, value] of [
        ["연속 등록", false],
        ["방송용 빠른 등록", false],
        ["음성 안내", true],
      ]) {
        const input = [...document.querySelectorAll("label")]
          .find((el) => el.innerText.includes(name))
          .querySelector("input");
        if (input.checked !== value) input.click();
      }
    });
    const complete = async () => {
      await say("헤이 루비 꽃무늬 원피스 옵션 없이 2만 3천 원");
      await step("확인");
      await say("등록해 줘");
      await page.waitForSelector(success, { visible: true });
    };
    await complete();
    assert.equal(await page.$("dialog[open]"), null);
    assert.ok(await page.$eval(success, (el) => el.innerText.includes("꽃무늬 원피스")));
    const shownAt = Date.now();
    const checkPopup = async (name) => {
      if (!preview) return;
      assert.ok(await page.$eval(success, (el) => el.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2))));
      await page.screenshot({ path: "tmp/assistant-" + name + ".png" });
    };
    await checkPopup("success");
    await page.waitForSelector(success, { hidden: true, timeout: 6500 });
    const normalDuration = Date.now() - shownAt;
    assert.ok(normalDuration >= 4750 && normalDuration < 5800);
    assert.match(await page.evaluate(() => window.spoken.at(-1)), /상품 등록이 완료되었습니다. 꽃무늬 원피스입니다/);
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b=>b.innerText.includes("최근 등록 보기")).click());
    await page.waitForSelector(success);
    await click("다음 상품 등록");
    await step("상품명");
    await click("취소");
    const startCount = await page.evaluate(() => window.writes.length);
    for (let i = 1; i < 20; i++) {
      if (i === 1) await page.evaluate(() => { window.dropEnd = true; });
      await say("루비야 여름 모자" + i + " 옵션 없이 2만 3천 원");
      if (i === 1) {
        await page.waitForFunction(() => window.spoken.at(-1)?.includes("여름 모자1") && document.querySelector("dialog").innerText.includes("음성 안내 중"));
        await page.evaluate(() => {
          const button = [...document.querySelectorAll("dialog button")].find(b => b.innerText === "상품 등록하기");
          for (let n = 0; n < 10; n++) button.click();
        });
      } else {
        await step("확인");
        if (i === 2) await click("일시정지");
        if (i === 3) {
          await say("판매가 9만원", 400);
          await page.waitForFunction(() => document.querySelector("dialog").innerText.includes("답변을 확인하고 있어요"));
        }
        if (i === 4) await page.evaluate(() => { window.loseSave = window.loseLookup = true; });
        if (i === 5) await page.evaluate(() => { window.blockReceipt = true; });
        if (i === 6) {
          await say("시청자 여러분 안녕하세요");
          await step("확인");
          assert.ok(!await page.$eval("dialog", el=>el.innerText.includes("시청자 여러분")));
        }
        await click("상품 등록하기");
      }
      await page.waitForSelector(success, {visible: true});
      assert.ok(await page.$eval(success, (el,i) => el.innerText.includes("여름 모자" + i), i));
      if (i === 5) {
        await page.waitForFunction(() => document.body.innerText.includes("완료 안내 다시 듣기"));
        const before = await page.evaluate(() => window.spoken.length);
        await click("완료 안내 다시 듣기");
        assert.equal(await page.evaluate(() => window.spoken.length), before+1);
      }
      await click("확인");
      await page.waitForSelector(success, { hidden: true });
    }
    const normal = await page.evaluate(n => window.writes.slice(n), startCount);
    assert.equal(normal.length,19);
    assert.equal(new Set(normal.map(p=>p.requestId)).size,19);
    assert.ok(normal.every((p,i)=>p.name === "여름 모자"+(i+1) && p.basePrice===23000 && p.shippingFee===3000 && p.freeShippingThreshold===50000));
    console.log("일반 20회, 안내 중 10회 연타, 일시정지·분석 중 등록, 응답 유실 복구, 다시 듣기 통과", normalDuration, "ms");
    await page.evaluate(() => {
      [...document.querySelectorAll("label")]
        .find((el) => el.innerText.includes("연속 등록"))
        .querySelector("input")
        .click();
    });
    await say("헤이 루비 원피스 빨간 파랑 노랑 세 가지, 2만 3천 원, 각각 10개, 배송비 3천 원에 5만 원 이상 무료");
    await step("확인");
    await page.evaluate(() => {
      window.dropEnd = true;
    });
    await say("등록해 줘");
    await page.waitForFunction(() => window.spoken.at(-1) === "상품 등록이 완료되었습니다. 원피스입니다.");
    const continuousAt = Date.now();
    await step("상품명");
    assert.ok(
      await page.$eval(
        "dialog[open] " + success,
        (el) => el.innerText.includes("원피스") && el.innerText.includes("30개"),
      ),
    );
    await checkPopup("next");
    await page.evaluate(() => {
      const n = window.cancellations;
      window.say("여름 모자");
      if (window.cancellations <= n) throw Error("다음 발화 중 완료 안내가 계속됨");
    });
    await step("옵션");
    assert.equal(await value("name"), "여름 모자");
    await page.waitForSelector(success, { hidden: true });
    assert.equal(await value("name"), "여름 모자");
    const continuousDuration = Date.now() - continuousAt;
    assert.ok(continuousDuration >= 2700 && continuousDuration < 3800);
    console.log("연속 등록 완료 안내 중 다음 상품 발화, 저장 오류·검증 실패·모의 등록 구분 통과",continuousDuration,"ms");
    await say("옵션 없이 2만 3천 원");
    await step("확인");
    await page.evaluate(() => { window.denied = true; window.track.onended(); });
    await page.waitForFunction(() => document.querySelector("dialog").innerText.includes("마이크 다시 연결"));
    await click("상품 등록하기");
    await page.waitForSelector(success);
    assert.ok(await page.$eval(success, el=>el.innerText.includes("여름 모자")));
    console.log("마이크 연결 실패 중 등록 통과");
    await click("확인");
    await click("취소");
    await page.evaluate(() => window.buyer());
    await page.waitForFunction(() => document.body.innerText.includes("옵션 선택"));
    await click("장바구니");
    assert.ok(await page.evaluate(() => window.alerted && !window.cart));
    await click("빨강");
    await click("S");
    await page.waitForFunction(() => document.body.innerText.includes("빨강/S"));
    assert.ok(
      await page.evaluate(
        () => document.body.innerText.includes("24,500원") && document.body.innerText.includes("남은 수량 10개"),
      ),
    );
    await click("장바구니");
    await page.waitForFunction(() => !!window.cart);
    assert.deepEqual(await page.evaluate(() => window.cart), {
      productId: "p0",
      sellerId: "test",
      variantId: "v0",
      quantity: 1,
      liveStreamId: "test",
    });
    await click("구매하기");
    const checkout = new URL(await page.evaluate(() => window.checkout), "https://localhost");
    assert.equal(checkout.pathname, "/checkout");
    assert.equal(checkout.searchParams.get("variantId"), "v0");
    assert.equal(checkout.searchParams.get("live"), "test");
    console.log("구매 화면 옵션 미선택 차단, 색상·사이즈 선택, 장바구니 및 결제 화면에 조합 전달 통과");
    await page.evaluate(() => window.dispatchEvent(new Event("klb:stock")));
    await page.waitForFunction(
      () => document.body.innerText.includes("재고가 변경됐어요") && document.body.innerText.includes("다른 옵션 선택"),
    );
    await click("다른 옵션 선택");
    await click("파랑");
    await click("M");
    await page.waitForFunction(
      () => document.body.innerText.includes("파랑/M") && document.body.innerText.includes("23,000원"),
    );
    const savedForDesktop = await page.evaluate(() => window.writes[0]);
    page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    page.setDefaultTimeout(5000);
    await page.setViewport({
      width: 1440,
      height: 900,
      isMobile: false,
      hasTouch: false,
    });
    await page.setContent('<div id="app"></div>');
    await page.evaluate((p) => {
      window.desktop = true;
      window.writes = [p];
      window.fetch = async () => Response.json([]);
    }, savedForDesktop);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(() => window.buyer("deal"));
    await page.waitForFunction(() => document.querySelector("#summary")?.innerText.includes("기본가"));
    await click("빨강");
    assert.ok(
      await page.evaluate(() =>
        [...document.querySelectorAll("button")].some((b) => b.disabled && b.innerText.includes("M (품절)")),
      ),
    );
    await click("S");
    await page.waitForFunction(
      () =>
        document.querySelector("#summary").innerText.includes("20,000원") &&
        document.body.innerText.includes("남은 수량 3개"),
    );
    await page.evaluate(() => window.buyer("single"));
    await page.waitForFunction(() => document.body.innerText.includes("재고 부족"));
    await click("3개로 변경");
    await click("구매하기");
    assert.equal(
      new URL(await page.evaluate(() => window.checkout), "https://localhost").searchParams.get("quantity"),
      "3",
    );
    console.log("PC 품절 비활성화·선택 특가와 단일 상품 수량 조정 통과");
    assert.deepEqual(errors, []);
    console.log("지연 응답, 일시정지, 모의 등록, 마이크 없이 옵션 등록 통과");
  } catch (err) {
    console.error(
      await (await browser.pages())
        .at(-1)
        .evaluate(() => document.querySelector("dialog")?.innerText || document.body.innerText.slice(0, 400)),
    );
    throw err;
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
