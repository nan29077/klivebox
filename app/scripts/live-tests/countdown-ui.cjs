// DB와 외부 통신 없이 실제 채팅 관리 화면과 시청 화면의 효과를 연결한다.
// node scripts/live-tests/countdown-ui.cjs
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const puppeteer = require("puppeteer");

async function run() {
  const bundle = await build({
    stdin: {
      contents: `
        import {createRoot} from "react-dom/client";
        import LiveChatManager from "@/components/seller/LiveChatManager";
        import LiveChatEffect from "@/components/live/LiveChatEffect";
        import {useLiveChatEffects} from "@/lib/live/useLiveChatEffects";
        import {useEffect} from "react";
        function Joined({seconds,elapsed}) {
          const {playing,receive}=useLiveChatEffects("room-"+seconds,25000);
          useEffect(()=>{
            receive([{id:"initial",effect:"countdown",seconds,at:window.start+25000-elapsed,text:"",intensity:"soft"}],"poll");
          },[receive]);
          return <div data-duration={elapsed ? "late" : seconds}><LiveChatEffect play={playing}/></div>
        }
        window.join=()=>{
          const target=document.createElement("div");
          document.body.appendChild(target);
          const seen={};
          new MutationObserver(()=>{
            for(const el of target.children){
              const id=el.dataset.duration;
              const value=el.querySelector("strong")?.textContent;
              const record=seen[id] ??= {values:[]};
              if(value && record.values.at(-1)!==Number(value))record.values.push(Number(value));
              if(!value && record.values.length)record.end??=Date.now()-window.start;
            }
          }).observe(target,{childList:true,subtree:true});
          window.start=Date.now();
          window.seen=seen;
          createRoot(target).render(<>{[3,5,10,20,30].map(s=><Joined key={s} seconds={s} elapsed={0}/>)}<Joined seconds={30} elapsed={27000}/></>);
        };
        function Viewer() {
          const {playing,receive}=useLiveChatEffects("test", 25000);
          window.receive = receive;
          return <LiveChatEffect play={playing} />;
        }
        createRoot(document.querySelector("#host")).render(<LiveChatManager liveId="test" />);
        createRoot(document.querySelector("#watch")).render(<Viewer />);
      `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    outdir: "tmp",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "standalone",
        setup(b) {
          b.onResolve({ filter: /^@\/components\/(ui\/Toast|shared\/AppDialog)$/ }, () => ({
            namespace: "mock",
            path: "mock",
          }));
          b.onLoad({ namespace: "mock", filter: /.*/ }, () => ({
            contents: `
        export const useToast=()=>({success:()=>{}});
        export const useAppDialog=()=>({appConfirm:async()=>true,appAlert:msg=>window.error=msg});
      `,
          }));
        },
      },
    ],
  });
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on("request", (req) => req.respond({ status: 204 }));
    await page.setContent(
      '<meta name="viewport" content="width=device-width"><div id="host"></div><div id="watch" style="position:relative;background:#4b6085;width:100%;height:65vh"></div>',
    );
    const preview = process.argv.includes("--preview");
    if (preview) await page.addStyleTag({ path: "tmp/countdown.css" });
    await page.addStyleTag({ content: bundle.outputFiles.find((f) => f.path.endsWith(".css")).text });
    await page.evaluate(() => {
      window.sent = [];
      window.fetch = async (url, init) => {
        if (!url.startsWith("/api/live/chat-admin")) throw Error("외부 통신 차단");
        const serverTime = Date.now() + 25000;
        if (init?.method === "POST") {
          const body = JSON.parse(init.body);
          const effect =
            body.action === "effect-cancel"
              ? { id: window.sent.at(-1).id + "-cancel", effect: "countdown-cancel", cancels: window.sent.at(-1).id, at: serverTime, text: "", intensity: "normal" }
              : { ...body, id: "effect-" + window.sent.length, at: serverTime };
          window.sent.push(effect);
          window.receive([effect], "live");
          window.receive([effect], "poll");
          return Response.json({ effect, serverTime });
        }
        return Response.json({
          live: { id: "test", status: "LIVE" },
          room: {},
          channel: { quickPhrases: [] },
          messages: [],
          serverTime,
          nextEffectAt: 0,
        });
      };
    });
    await page.addScriptTag({ content: bundle.outputFiles.find((f) => f.path.endsWith(".js")).text });
    const click = (label) =>
      page.evaluate((label) => {
        const b = [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === label && !b.disabled);
        if (!b) throw Error("버튼 없음 " + label);
        b.click();
      }, label);
    const number = "#watch [data-testid=countdown-number]";
    const waitFor = (n) =>
      page.waitForFunction((s, n) => document.querySelector(s)?.textContent === String(n), {}, number, n);
    await page.waitForSelector("[role=tab]");
    await click("효과");
    await page.waitForSelector("[data-testid=effect-clap]");
    await click("카운트다운");
    await page.waitForSelector('[aria-label="카운트다운 시간"]');
    for (const n of [5, 10, 20, 30, 3]) {
      await click(n + "초");
      await page.waitForFunction(
        (n) => document.querySelector("#host [data-testid=countdown-number]")?.textContent === String(n),
        {},
        n,
      );
    }
    await page.type('[aria-label="효과 문구"]', "SALE");
    await click("미리보기");
    assert.equal(await page.evaluate(() => window.sent.length), 0);
    if (preview) await page.screenshot({ path: "tmp/countdown-host.png" });
    await click("3초 카운트다운 시작");
    await waitFor(3);
    assert.ok(await page.$eval(number, (el) => getComputedStyle(el).pointerEvents === "none"));
    assert.equal(await page.evaluate(() => window.sent[0].seconds), 3);
    assert.equal(await page.$("[data-testid=effect-send]"), null);
    assert.ok(await page.$("[data-testid=countdown-stop]"));
    await waitFor(2);
    await waitFor(1);
    await page.waitForSelector(number, { hidden: true });
    await page.evaluate(() => window.receive(window.sent, "poll"));
    assert.equal(await page.$(number), null);
    // 진행 중에 멈추면 시청 화면에서도 바로 사라지고, 늦게 도착한 시작 신호로 되살아나지 않는다.
    await click("30초");
    await page.waitForFunction(() => !document.querySelector("[data-testid=effect-send]")?.disabled, { timeout: 8000 });
    await click("30초 카운트다운 시작");
    await waitFor(30);
    await page.click("[data-testid=countdown-stop]");
    await page.waitForSelector(number, { hidden: true, timeout: 1000 });
    await page.waitForSelector("[data-testid=effect-send]");
    await page.evaluate(() => {
      window.receive(window.sent, "poll");
      const at = Date.now() + 25000;
      window.receive([{ id: "x-cancel", effect: "countdown-cancel", cancels: "x", at, text: "", intensity: "normal" }], "live");
      window.receive([{ id: "x", effect: "countdown", seconds: 30, at, text: "", intensity: "normal" }], "live");
    });
    assert.equal(await page.$(number), null);
    await page.evaluate(() => {
      document.querySelector("#host").style.display = "none";
      window.receive(
        [{ id: "expired", effect: "countdown", at: Date.now() + 25000 - 40000, seconds: 30, text: "" }],
        "poll",
      );
      window.receive(
        [
          {
            id: "late",
            effect: "countdown",
            at: Date.now() + 25000,
            seconds: 30,
            text: "특가 마감까지",
            intensity: "normal",
          },
        ],
        "live",
      );
    });
    await waitFor(30);
    if (preview) await page.screenshot({ path: "tmp/countdown-viewer.png" });
    await page.evaluate(() => {
      const real = Date.now;
      Date.now = () => real() + 26000;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(4);
    await page.setViewport({ width: 1280, height: 720, isMobile: true, hasTouch: true });
    await waitFor(3);
    if (preview) await page.screenshot({ path: "tmp/countdown-wide.png" });
    if (process.argv.includes("--real-time")) {
      await page.evaluate(() => window.join());
      await page.waitForFunction(() => window.seen[30]?.end, { timeout: 33000 });
      const seen = await page.evaluate(() => window.seen);
      for (const seconds of [3, 5, 10, 20, 30]) {
        assert.deepEqual(
          seen[seconds].values,
          Array.from({ length: seconds }, (_, i) => seconds - i),
        );
        assert.ok(Math.abs(seen[seconds].end - seconds * 1000) < 350);
        console.log(seconds + "초 종료", seen[seconds].end + "ms");
      }
      assert.deepEqual(seen.late.values, [3, 2, 1]);
    }
    assert.deepEqual(errors, []);
    console.log("시간 5종·미리보기·진행 중 멈추기·3초 실제 재생·중복 수신·자동 종료·30초 화면 복귀·기기 시차 통과");
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
