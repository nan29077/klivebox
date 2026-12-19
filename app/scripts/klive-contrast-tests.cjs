const { databaseUrl } = require("./klivebox-sim-guard.cjs");
// npm run dev 실행 후 node --env-file=.env scripts/klive-contrast-tests.cjs
// 로그인한 실제 화면의 단색 배경만 검사한다. 영상·그라데이션·투명한 장식과 비활성 버튼은 별도로 확인한다.
const pp = require("puppeteer"),
  assert = require("node:assert/strict"),
  root = "http://127.0.0.1:3099";
assert.equal(databaseUrl.pathname, "/klivebox_dev");
function measure() {
  const color = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const blend = (a, b, alpha = a[3] ?? 1) =>
    [0, 1, 2].map((i) => a[i] * alpha + b[i] * (1 - alpha));
  const lum = (c) =>
    c
      .slice(0, 3)
      .map((x) => x / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
      .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0.05);
  let seen = 0,
    fails = [],
    accents = [],
    skipped = 0;
  for (const el of document.querySelectorAll("body *")) {
    if (
      el.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
      !el.getClientRects().length ||
      ![...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim(),
      ) ||
      el.closest("button:disabled,[aria-hidden=true],.sr-only")
    )
      continue;
    const style = getComputedStyle(el);
    if (style.visibility !== "visible") continue;
    let fg = color(style.color),
      bg = [255, 255, 255],
      tainted = false,
      alpha = 1,
      stack = [];
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      alpha *= +s.opacity;
      if (s.backgroundImage !== "none") {
        tainted = true;
        break;
      }
      const a = color(s.backgroundColor);
      stack.push(a);
      if ((a[3] ?? 1) === 1) break;
    }
    if (tainted || !alpha || fg.length < 3 || stack.some((a) => a.length < 3)) {
      skipped++;
      continue;
    }
    for (const a of stack.reverse()) bg = blend(a, bg);
    fg = blend(fg, bg, alpha * (fg[3] ?? 1));
    let a = lum(fg),
      b = lum(bg),
      c = +Math.max(a / b, b / a).toFixed(2);
    seen++;
    if (el.closest(".summary-accent")) accents.push(c);
    if (c < 4.5)
      fails.push([
        c,
        style.color,
        bg.map(Math.round).join(","),
        el.tagName +
          " " +
          el.className.slice(0, 74) +
          " " +
          el.parentElement.className.slice(0, 52),
      ]);
  }
  return {
    seen,
    skipped,
    summary: accents.length,
    min: accents.length ? Math.min(...accents) : null,
    low: fails.length,
    fails: [...new Set(fails.map((f) => f.join(" ")))].slice(0, 20),
    overflow: document.documentElement.scrollWidth - innerWidth,
  };
}
(async () => {
  const b = await pp.launch({
    headless: true,
    ...(process.env.PUPPETEER_EXECUTABLE_PATH
      ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH }
      : { channel: "chrome" }),
    args: ["--disable-gpu"],
  });
  const results = [],
    errors = [];
  try {
    for (const [key, paths] of Object.entries({
      live: [
        "/seller",
        "/seller/mentees",
        "/seller/settlements",
        "/seller/live",
      ],
      admin: [
        "/admin",
        "/admin/seller-approvals",
        "/admin/middle-settlements",
        "/admin/brand-settlements",
        "/admin/sellers",
        "/admin/accounts",
        "/admin/users",
      ],
      partner: ["/middle", "/middle/settlements", "/middle/seller-approvals"],
      agency: ["/agency", "/agency?tab=approvals"],
      buyer: ["/my", "/my/game-coupons", "/shop/klb-live/my", "/seller-apply"],
    })) {
      const p = await b.newPage();
      p.setDefaultTimeout(150000);
      p.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
      await p.setRequestInterception(true);
      p.on("request", (r) => {
        const u = new URL(r.url());
        if (["data:", "about:", "blob:"].includes(u.protocol))
          return r.continue();
        if (
          u.origin !== root ||
          (!["GET", "HEAD"].includes(r.method()) &&
            u.pathname !== "/api/auth/callback/test-login")
        )
          return r.abort();
        return r.continue();
      });
      await p.goto(root + "/api/auth/csrf");
      await p.evaluate(async (userId) => {
        const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
        await fetch("/api/auth/callback/test-login", {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "x-auth-return-redirect": "1",
          },
          body: new URLSearchParams({
            userId,
            csrfToken,
            callbackUrl: location.origin,
          }),
        });
      }, "klb-dev-" + key);
      for (const path of paths) {
        await p.setViewport({ width: 390, height: 980 });
        const res = await p.goto(root + path, {
          waitUntil: "domcontentloaded",
        });
        await p.waitForFunction(() => document.readyState === "complete");
        await p.evaluate(() => document.fonts.ready);
        await new Promise((r) => setTimeout(r, 900));
        await p.waitForFunction(
          () => document.body.innerText.trim().length > 40,
          { timeout: 60000 },
        );
        if (path.includes("approvals"))
          await p.waitForFunction(
            () =>
              !!document.querySelector(
                '[data-testid="seller-review-desk"] [aria-busy="false"]',
              ) &&
              !document.querySelector(
                '[data-testid="seller-review-desk"] [role="alert"]',
              ),
          );
        if (path === "/agency")
          await p.waitForFunction(() =>
            document.body.innerText.includes("활동 셀러"),
          );
        if (path === "/seller")
          await p.waitForFunction(() =>
            document.body.innerText.includes("앱 로그인 QR"),
          );
        await p.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter(
                (a) =>
                  a.effect?.getTiming().iterations === 1 &&
                  a.effect?.getComputedTiming().endTime < 1800,
              )
              .map((a) => a.finished.catch(() => {})),
          ),
        );
        await new Promise((r) => setTimeout(r, 600));
        for (const width of [390, 1280]) {
          await p.setViewport({ width, height: 980 });
          await new Promise((r) => setTimeout(r, 360));
          const result = await p.evaluate(measure);
          results.push({
            path,
            width,
            status: res.status(),
            actual: p.url().slice(root.length),
            ...result,
          });
          console.log(
            path,
            width,
            res.status(),
            result.seen,
            result.low,
            result.summary,
            result.min,
            result.overflow,
          );
        }
      }
      await p.close();
    }
    console.log(
      "완료",
      results.length,
      results.reduce((a, r) => a + r.seen, 0),
      "오류",
      errors.length,
    );
    const failures = results.filter(
      (r) =>
        r.status !== 200 ||
        r.path !== r.actual ||
        r.overflow > 0 ||
        r.low > 0 ||
        r.seen < 5 ||
        (["/seller", "/admin"].includes(r.path) && r.summary === 0),
    );
    for (const bad of failures)
      console.error(bad.path, bad.width, bad.status, bad.overflow, bad.fails);
    assert.equal(failures.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 200));
  process.exitCode = 1;
});
