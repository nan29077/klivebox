// CHROME_PATH에 Chrome 또는 Edge 경로를 지정해 실행할 수 있다.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const esbuild = require("esbuild");
const puppeteer = require("puppeteer");

async function main() {
  const app = path.join(__dirname, "..");
  const mocks = {
    "next-auth/react": 'export const useSession = () => ({ data: { user: { id: "test-user" } } });',
    "next/navigation": 'export const usePathname = () => location.pathname; export const useRouter = () => ({ push: () => {}, back: () => {} });',
    "next/link": 'export default function Link(props) { return <a {...props} />; }',
    "@/components/shared/Icon": 'export function Icon() { return <span />; }',
  };
  const bundle = await esbuild.build({
    stdin: { resolveDir: app, loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import Bell from "./src/components/shared/NotificationBell";
      import Inbox from "./src/components/shared/NotificationInbox";
      const nativeInterval = window.setInterval.bind(window);
      window.setInterval = (fn, delay, ...args) => {
        if (delay === 20_000) window.notificationPolling = true;
        return nativeInterval(fn, delay === 20_000 ? 50 : delay, ...args);
      };
      createRoot(document.getElementById("root")).render(location.pathname === "/inbox"
        ? <Inbox backHref="/" /> : <Bell allHref="/inbox" />);
    ` },
    tsconfig: path.join(app, "tsconfig.json"), bundle: true, write: false, jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "mock-next",
      setup(build) {
        build.onResolve({ filter: /^(next\/link|next\/navigation|next-auth\/react|@\/components\/shared\/Icon)$/ },
          ({ path: id }) => ({ path: id, namespace: "mock-next" }));
        build.onLoad({ filter: /.*/, namespace: "mock-next" }, ({ path: id }) => ({ contents: mocks[id], loader: "jsx", resolveDir: app }));
      },
    }],
  });

  const notices = [];
  const readRequests = [];
  let failingDelete = true;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/bundle.js") return res.writeHead(200, { "Content-Type": "application/javascript" }).end(bundle.outputFiles[0].contents);
    if (!url.pathname.startsWith("/api/notifications")) return res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" }).end('<div id="root"></div><script src="/bundle.js"></script>');
    res.setHeader("Content-Type", "application/json");
    if (url.pathname.endsWith("/read")) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { ids } = JSON.parse(Buffer.concat(chunks).toString());
      readRequests.push(ids);
      for (const notice of notices) if (ids.includes(notice.id)) notice.isRead = true;
      return res.end("{}");
    }
    if (req.method === "DELETE") {
      if (failingDelete) return res.writeHead(503).end("{}");
      const index = notices.findIndex((n) => url.pathname.endsWith("/" + n.id));
      if (index >= 0) notices.splice(index, 1);
      return res.end("{}");
    }
    const unreadCount = notices.filter((n) => !n.isRead).length;
    if (url.searchParams.get("count") === "1") return res.end(JSON.stringify({ unreadCount }));
    const before = url.searchParams.get("before");
    const start = before ? notices.findIndex((n) => n.id === before) + 1 : 0;
    const items = notices.slice(start, start + 30);
    const nextCursor = notices.length > start + 30 ? items.at(-1).id : null;
    return res.end(JSON.stringify({ items, unreadCount, nextCursor }));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ["--no-first-run"] });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 750, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(8_000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err));
    const base = `http://127.0.0.1:${server.address().port}`;
    const bell = 'button[aria-label="알림"]';
    const badge = (value) => page.waitForFunction((selector, expected) => document.querySelector(selector)?.textContent === expected, {}, bell, value);
    await page.goto(base);
    await page.waitForFunction(() => window.notificationPolling);
    await badge("");
    for (let i = 0; i < 32; i++) notices.push({
      id: `n${i}`, title: `모의 알림 ${i}`, message: "테스트 주문 결과", type: "cancel_request", isRead: false,
      linkUrl: "/order", createdAt: new Date().toISOString(),
    });
    await badge("32");
    await page.click(bell);
    await badge("2");
    assert.deepEqual(readRequests[0], notices.slice(0, 30).map((item) => item.id));
    assert.ok(notices.slice(30).every((item) => !item.isRead));
    await page.click('button[aria-label="알림 삭제"]');
    await page.waitForSelector('[role="alert"]');
    assert.equal(await page.$$eval("li", (items) => items.length), 30);
    failingDelete = false;
    await page.click('button[aria-label="알림 삭제"]');
    await page.waitForFunction(() => document.querySelectorAll("li").length === 29);
    await page.goto(base + "/inbox");
    await page.waitForFunction(() => document.querySelectorAll("li").length === 30);
    await page.click('button[aria-label="이전 알림 더 보기"]');
    await page.waitForFunction(() => document.querySelectorAll("li").length === 31);
    await page.waitForFunction(() => !document.querySelector('button[aria-label="이전 알림 더 보기"]'));
    await page.waitForFunction(() => !document.querySelector('[role="status"]'));
    assert.equal(errors.length, 0);
    assert.equal(notices.filter((item) => !item.isRead).length, 0);
    console.log("모바일 브라우저 알림 갱신·읽음 범위·삭제 복구·이전 목록 통과");
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
