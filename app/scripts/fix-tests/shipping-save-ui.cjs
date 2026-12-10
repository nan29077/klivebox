// 주문서에서 쓰는 배송 입력 폼을 Chrome에서 실행한다. 주소 API는 루프백 서버로 대체한다.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const esbuild = require("esbuild");
const puppeteer = require("puppeteer");

async function main() {
  const app = path.resolve(__dirname, "../..");
  const bundle = await esbuild.build({
    stdin: { resolveDir: app, loader: "tsx", contents: `
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { AppDialogProvider } from "./src/components/shared/AppDialog";
      import ShippingForm from "./src/components/shared/ShippingForm";
      const value = {name:"시험",phone:"010-1234-0000",address:"시험로",addressDetail:"201호",zipCode:"12345",memo:""};
      createRoot(document.getElementById("root")).render(<AppDialogProvider>
        <ShippingForm value={value} onChange={()=>{}} isGuest={location.pathname==="/guest"} />
      </AppDialogProvider>);
    ` },
    tsconfig: path.join(app, "tsconfig.json"), bundle: true, write: false, jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  let mode = "503", posts = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/bundle.js") return res.writeHead(200, { "Content-Type": "application/javascript" }).end(bundle.outputFiles[0].contents);
    if (req.url !== "/api/addresses") return res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" }).end('<div id="root"></div><script src="/bundle.js"></script>');
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET") return res.end('{"addresses":[]}');
    posts++;
    if (mode === "offline") return req.socket.destroy();
    if (mode === "503") return res.writeHead(503).end("{}");
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => res.end(JSON.stringify({address: {...JSON.parse(body), id:"saved", isDefault:true}})));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await puppeteer.launch({ headless:true, executablePath:process.env.CHROME_PATH });
    const page = await browser.newPage();
    const base = "http://127.0.0.1:" + server.address().port;
    const open = async pathname => {
      await page.goto(base + pathname, { waitUntil:"networkidle0" });
      await page.waitForFunction(() => typeof window.__saveShippingAddress === "function");
    };
    const save = () => page.evaluate(() => window.__saveShippingAddress());
    await open("/");
    for (mode of ["503", "offline"]) {
      const pending = save();
      await page.waitForSelector('[role="alertdialog"]');
      const message = await page.$eval('[role="alertdialog"]', el => el.innerText);
      assert.match(message, /입력한 주소로 주문을 계속/);
      assert(!await page.evaluate(() => document.body.innerText.includes("배송지가 저장되었습니다")));
      await page.click('[role="alertdialog"] button:last-child');
      await pending;
    }
    mode = "ok";
    await save();
    await page.waitForFunction(() => document.body.innerText.includes("배송지가 저장되었습니다"));
    const before = posts;
    await save();
    await open("/guest");
    await save();
    assert.equal(posts, before);
    console.log("배송지 저장 실패·연결 끊김 안내, 주문 계속, 정상 저장·중복 방지·비회원 통과");
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
