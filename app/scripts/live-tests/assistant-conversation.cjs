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
      window.parse = ruleParse; window.wake = findWake;
      createRoot(document.getElementById("app")).render(<ToastProvider><Screen onClose={()=>{}}/></ToastProvider>);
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
    const page = await browser.newPage();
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
      navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] });
      speechSynthesis.speak = (u) => {
        window.spoken.push(u.text);
        setTimeout(() => u.onend?.(), 20);
      };
      speechSynthesis.cancel = () => {};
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
        if (url === "/api/live") return Response.json({ lives: [live] });
        if (url.includes("assistant/command")) {
          if (opts.method === "POST") {
            const body = JSON.parse(opts.body);
            if (body.action === "confirm_draft") return Response.json({ approval: "manual" });
            if (body.action === "set_wake") {
              window.nameWord = body.wakeWord;
              return Response.json({ wakeWord: window.nameWord });
            }
            throw Error("차단한 명령");
          }
          return Response.json({
            live,
            aiReady: true,
            sellerId: "test",
            wakeWord: window.nameWord,
            products: [],
            shippingDefaults: { shippingFee: 3000, freeShippingThreshold: 50000 },
          });
        }
        if (url.endsWith("/quick-product")) {
          window.writes.push(JSON.parse(opts.body));
          return Response.json({ product: { id: "p" } });
        }
        if (!url.endsWith("assistant/hear")) throw Error("외부 요청 차단");
        const f = opts.body;
        const wake = window.wake(window.phrase, window.nameWord);
        const text = wake.found ? wake.rest : window.phrase;
        const heard = wake.found || f.get("awake") === "1" || f.get("mode") === "button";
        const wav = new Int16Array(await f.get("audio").arrayBuffer(), 44);
        window.calls.push({
          text,
          heard,
          field: f.get("asking"),
          ms: wav.length / 16,
          first: wav[0],
          old: wav.some((x) => x < 0),
        });
        if (window.delay) await new Promise((r) => setTimeout(r, window.delay));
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
      assert.ok(clip.first > 0 && !clip.old);
      await click("취소");
      await say(i % 2 ? "루비야" : "헤이 루비");
      await step("상품명");
    }
    console.log("즉시 재시작 20회 · 취소 후 재호출 20회 통과");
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
    await page.evaluate(() => [...document.querySelectorAll("label")].find(el=>el.innerText.includes("연속 등록")).querySelector("input").click());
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
    if (preview) await page.screenshot({ path: "tmp/assistant-options.png" });
    await click("상품 정보 읽어주기");
    await page.waitForFunction(() => window.spoken.at(-1)?.includes("60개"));
    await click("확인하고 등록");
    await page.waitForFunction(() => window.writes.length === 1);
    const saved = await page.evaluate(() => window.writes[0]);
    assert.equal(saved.stock, 60);
    assert.equal(saved.variants.length, 6);
    assert.equal(saved.variants[0].name, "빨강/S");
    assert.equal(saved.freeShippingThreshold, 50000);
    await page.waitForFunction(() => document.querySelector("dialog input[name=name]")?.value==="");
    await click("이전 옵션 복사");
    assert.equal(await value("options"),"색상: 빨강, 파랑\n사이즈: S, M, L");
    await click("없음");
    await click("템플릿 불러오기");
    assert.ok((await value("options")).includes("사이즈: S, M, L"));
    await click("취소");
    assert.deepEqual(errors, []);
    console.log("지연 응답, 일시정지, 모의 등록, 마이크 없이 옵션 등록 통과");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
