require("./klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../src/generated/prisma");
const db = new PrismaClient();
const origin = "http://127.0.0.1:3099",
  key = "klivebox.mainConcept";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const quick = process.argv.includes("--quick");
const applyOnly = process.argv.includes("--apply-only");
const errors = [];
const screenshots = process.argv.includes("--screenshots");
if (screenshots) require("node:fs").mkdirSync("tmp", { recursive: true });
const shot = async (p, name) => {
  if (screenshots) {
    await pause(650);
    await p.screenshot({ path: "tmp/regular-" + name + ".jpg", quality: 82 });
  }
};
const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844, isMobile: true, hasTouch: true },
];
const check = async (p, id, home) => {
  await p.waitForSelector('[data-regular="' + id + '"]', { timeout: 12000 });
  const info = await p.evaluate(async () => {
    const root = document.querySelector("[data-regular]");
    const imgs = Array.from(root.querySelectorAll("picture img,section>img"));
    await Promise.all(imgs.map((img) => img.decode()));
    const inquiry = root.querySelector("[data-landing-inquiry]>button").getBoundingClientRect();
    const dock = root.querySelector('nav[aria-label="주요 메뉴"]').getBoundingClientRect();
    return {
      wide: document.documentElement.scrollWidth > innerWidth + 1,
      nav: root.querySelectorAll("header>nav a").length,
      dock: root.querySelectorAll('nav[aria-label="주요 메뉴"] a').length,
      button:
        (dock.height === 0 || inquiry.bottom < dock.top) &&
        inquiry.right < innerWidth &&
        (innerWidth > 760 || Math.round(inquiry.width) === Math.round(inquiry.height)),
      faq: root.querySelectorAll("section:has(>h2) > div > details").length,
      images: imgs.length,
    };
  });
  assert(!info.wide, JSON.stringify(info) + p.url());
  assert.equal(info.nav, 8);
  assert.equal(info.dock, 5);
  assert(info.images > 0);
  assert(info.button);
  if (!home) assert.equal(info.faq, 2);
};
const active = (p) => p.$eval("[aria-current=step]", (b) => b.getAttribute("aria-label"));
async function swipe(p, up) {
  const start = up ? 525 : 210,
    end = up ? 210 : 525;
  await p.touchscreen.touchStart(165, start);
  for (let j = 1; j <= 6; j++) await p.touchscreen.touchMove(165, start + ((end - start) * j) / 6);
  await p.touchscreen.touchEnd();
}
async function run() {
  assert.match(process.env.KLIVEBOX_DATABASE_URL, /@127\.0\.0\.1:43861\/klivebox_dev$/);
  const prior = await db.setting.findUnique({ where: { key } });
  console.log("기존 설정", prior?.value);
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  });
  const create = async (context = browser) => {
    const p = await context.newPage();
    p.setDefaultTimeout(60000);
    await p.setRequestInterception(true);
    p.on("request", (r) =>
      r.url().startsWith(origin + "/") || r.url().startsWith("data:") || r.url().startsWith("blob:")
        ? r.continue()
        : r.abort(),
    );
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("response", (r) => {
      if (r.status() >= 500) errors.push(r.status() + " " + r.url());
    });
    return p;
  };
  const visit = async (p, path, status = 200) => {
    const r = await p.goto(origin + path, { waitUntil: "domcontentloaded", timeout: 100000 });
    assert.equal(r.status(), status, path + " " + (await p.title()));
  };
  let applied;
  try {
    const p = await create();
    await p.setViewport(viewports[0]);
    await visit(p, "/auth/login");
    await pause(1200);
    assert.equal(
      await p.evaluate(async () => {
        const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
        const login = await fetch("/api/auth/callback/test-login", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
          body: new URLSearchParams({ csrfToken, userId: "klb-dev-admin", callbackUrl: "/" }),
        });
        return (
          (await (await fetch("/api/auth/session")).json())?.user?.role ?? (await login.text()).slice(0, 150)
        );
      }),
      "SUPER_ADMIN",
    );
    console.log("관리자 로그인");
    await visit(p, "/admin/banners");
    await p.waitForSelector('input[value="regular"]');
    await pause(1600);
    await p.click('input[value="regular"]');
    await p.waitForSelector('input[name="regular-design"]');
    const ids = await p.$$eval('input[name="regular-design"]', (nodes) => nodes.map((n) => n.value));
    assert.equal(ids.length, 10);
    const frame = async () => {
      const f = await (await p.waitForSelector('iframe[title="일반형 미리보기"]')).contentFrame();
      await f.waitForSelector("[data-regular]");
      return f;
    };
    const pc = await frame();
    assert(await pc.evaluate(() => innerWidth >= 1200));
    await shot(p, "admin");
    await p.evaluate(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "모바일")
        .click(),
    );
    await p.waitForFunction(
      () => document.querySelector('iframe[title="일반형 미리보기"]').contentWindow.innerWidth === 390,
    );
    await frame();
    console.log("관리자 미리보기", ids.join(","));
    const test = await create();
    for (const [i, id] of (applyOnly ? [] : quick ? ids.slice(0, 1) : ids).entries()) {
      for (const viewport of viewports) {
        const mobile = !!viewport.isMobile,
          prefix = id + (mobile ? "-m" : "-pc");
        console.log(prefix);
        await test.setViewport(viewport);
        await visit(test, "/main-preview?layout=regular&regular=" + id);
        await check(test, id, true);
        // 개발 서버의 상시 연결과 무관하게 화면 전환과 이벤트 등록이 끝난 뒤 조작한다.
        // 개발 서버가 화면을 처음 만들 때는 연결이 늦어, 화면이 조작을 받을 준비가 된 뒤 시작한다.
        await test.waitForFunction(() => {
          const el = document.querySelector('[aria-label="서비스 슬라이드"]');
          return el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
        });
        await pause(700);
        const links = await test.$$eval("header>nav a", (nodes) =>
          nodes.map((n) => [n.getAttribute("href"), n.textContent]),
        );
        assert.equal(links.length, 8);
        assert.equal(await test.$$eval('[aria-label="슬라이드 선택"] button', (a) => a.length), 8);
        await shot(test, prefix);
        if (i === 0) {
          if (mobile) await swipe(test, true);
          else {
            await test.mouse.move(450, 460);
            await test.mouse.wheel({ deltaY: 600 });
          }
          await pause(560);
          assert.equal(await active(test), links[1][1]);
          await shot(test, prefix + "-second");
          if (mobile) await swipe(test, false);
          else await test.mouse.wheel({ deltaY: -600 });
          await pause(520);
          assert.equal(await active(test), links[0][1]);
          await test.click('button[aria-label="전체 메뉴 열기"]');
          await test.waitForSelector("dialog[open]");
          await test.click('button[aria-label="전체 메뉴 닫기"]');
        }
        for (const [j, [href, label]] of links.entries()) {
          assert(href.endsWith("?preview=" + id));
          await test.click('[aria-label="슬라이드 선택"] button:nth-child(' + (j + 1) + ")");
          await test.waitForSelector('[aria-current=step][aria-label="' + label + '"]', { timeout: 5000 });
          const fit = await test.evaluate(() => {
            const stage = document.querySelector('[aria-label="서비스 슬라이드"]');
            const c = stage.querySelector("a")?.getBoundingClientRect(),
              b = stage.querySelector('[aria-label="이전 화면"]').getBoundingClientRect();
            return c && c.bottom <= b.top + 1 && c.top > 0;
          });
          assert(fit, prefix + " " + label + " 버튼 겹침");
        }
        for (const [j, [href, label]] of links.entries()) {
          await visit(test, href);
          await check(test, id, false);
          assert.equal(await test.$eval("header>nav [aria-current]", (a) => a.textContent), label);
          if (j === 1 || j === 2) {
            await test.waitForSelector("#seller-finder");
            assert(await test.evaluate(() =>
              document.querySelector("#seller-finder form button").getBoundingClientRect().right <
              document.querySelector("[data-landing-inquiry]>button").getBoundingClientRect().left
            ), prefix + " 검색과 문의 버튼 겹침");
          }
          if (i === 0 && j === 1) {
            await pause(900);
            await shot(test, prefix + "-sub");
            await test.click("[data-landing-inquiry]>button");
            await test.waitForSelector('[role="dialog"]:not([hidden])');
            await test.click('[aria-label="문의 창 닫기"]');
            await test.type("#seller-finder input[type=search]", "테스트");
            await Promise.all([
              test.waitForNavigation({ waitUntil: "domcontentloaded" }),
              test.click("#seller-finder form button"),
            ]);
            assert(test.url().includes("preview=" + id));
            assert.equal(await test.$eval("#seller-finder input[type=search]", (e) => e.value), "테스트");
          }
        }
        console.log(prefix, "슬라이드·서브 8개 통과");
      }
    }
    assert.deepEqual(await db.setting.findUnique({ where: { key } }), prior);
    if (!quick) {
      await test.close();
      await p.bringToFront();
      console.log("일반형 적용 검사");
      await p.$eval('input[name="regular-design"][value="neon"]', (input) => input.click());
      await p.waitForFunction(() =>
        document.querySelector('iframe[title="일반형 미리보기"]').src.endsWith("regular=neon"),
      );
      await frame();
      const result = p.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().includes("/admin/banners"),
        { timeout: 20000 },
      );
      await p.evaluate(() =>
        [...document.querySelectorAll("button")].find((b) => b.textContent === "메인 콘셉트 적용").click(),
      );
      const response = await result;
      const value = (await db.setting.findUnique({ where: { key } }))?.value;
      if (value && JSON.parse(value).regular === "neon" && JSON.parse(value).layout === "regular")
        applied = value;
      assert.equal(response.status(), 200);
      assert(applied);
      await p.waitForFunction(() => document.body.innerText.includes("메인 콘셉트를 저장했습니다."), {
        timeout: 10000,
      });
      console.log("저장 성공, 비로그인 화면 확인");
      const context = await browser.createBrowserContext();
      const guest = await create(context);
      await guest.setViewport(viewports[1]);
      await visit(guest, "/main-preview?layout=regular&regular=spring", 404);
      await visit(guest, "/building-tour/about?preview=spring", 404);
      await visit(guest, "/");
      await check(guest, "neon", true);
      await visit(guest, "/building-tour/group-sellers");
      await check(guest, "neon", false);
      await visit(guest, "/building-tour/about?design=seongsu");
      assert.equal(await guest.$$eval("[data-regular]", (nodes) => nodes.length), 0);
      console.log("권한·실제 적용·건물형 링크 통과");
    }
    assert.deepEqual([...new Set(errors)], []);
  } finally {
    try {
      if (applied) {
        const where = { key, value: applied };
        if (prior) await db.setting.updateMany({ where, data: { value: prior.value } });
        else await db.setting.deleteMany({ where });
        assert.equal((await db.setting.findUnique({ where: { key } }))?.value, prior?.value);
        console.log("설정 복원 완료");
      }
    } finally {
      await browser.close();
    }
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
