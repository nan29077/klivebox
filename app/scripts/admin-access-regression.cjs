// 실행: node scripts/admin-access-regression.cjs [--server-only]
// 합성 계정과 루프백 HTTP 서버만 사용한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const ts = require("typescript");
const bcrypt = require("bcryptjs");

const app = path.join(__dirname, "..");
const admin = { id: "admin", role: "SUPER_ADMIN" };
const member = { id: "member", role: "BUYER", isActive: true, name: "테스트 회원" };
const users = new Map([[admin.id, { ...admin, isActive: true }], [member.id, member]]);
const state = { actor: admin, agency: true, mallMember: true, influencer: false };
process.env.AUTH_SECRET = "admin-access-regression-secret";

function makeModules(CredentialsSignin) {
  let authOptions;
  const auth = async () => state.actor ? { user: state.actor } : null;
  const credentials = (config) => config;
  const mocks = {
    "next-auth": Object.assign((config) => { authOptions = config; return { auth }; }, { CredentialsSignin }),
    "next-auth/providers/credentials": credentials,
    "next-auth/providers/kakao": credentials,
    "next-auth/providers/naver": credentials,
    "next-auth/providers/google": credentials,
    "@auth/prisma-adapter": { PrismaAdapter: () => ({}) },
    "next/headers": {},
    "next/server": require("next/server"),
    bcryptjs: bcrypt,
    "@/lib/prisma": { prisma: {
      user: { findUnique: async ({ where }) => where.id ? users.get(where.id) ?? null : [...users.values()].find((user) => user.email === where.email) ?? null },
      kliveboxAgencyAccount: { findUnique: async ({ where }) => (where.userId === "scope-agency" || (state.agency && where.userId === member.id)) ? { userId: where.userId } : null },
      mallMember: { findUnique: async () => state.mallMember ? { userId: member.id } : null },
    } },
    "@/lib/sessionGuard": { accountState: async (id) => users.get(id) ?? "gone", forgetAccountState() {} },
    "@/lib/defaults": { preferredProfileImage: () => null },
    "@/lib/kliveboxGuard": { isInfluencerOnly: async () => state.influencer },
    "@/lib/loginLock": { loginLockKeys: () => [], loginLocked: () => false, clearLoginFails() {}, recordLoginFail() {} },
    "@/lib/totp": {
      resolveTotpSecret: (_id, secret) => secret,
      verifyEnrolledTotp: async (_id, _secret, otp) => ({ ok: otp === "123456" }),
    },
    "@/lib/hq/readonly": { isReadonlyPreview: () => false },
    "@/lib/testLogin": { canTestLogin: async (id) => id.startsWith("scope-") },
    // 2026-12 테스트 로그인은 로컬 시험 모드에서만 열린다. 여기선 시험 모드로 두고 예시 계정 대조는 하지 않는다.
    "@/lib/klivebox/accounts": { demoAccounts: [], demoId: (key) => "klb-dev-" + key, localTestMode: () => true },
    "@/lib/referral": {},
    "@/lib/socialPhone": {},
  };
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const source = fs.readFileSync(path.join(app, "src", name + ".ts"), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const mod = { exports: {} };
    new Function("module", "exports", "require", outputText)(mod, mod.exports, (id) => {
      if (Object.hasOwn(mocks, id)) return mocks[id];
      if (id.startsWith("@/lib/")) return load(id.slice(2));
      assert.equal(id, "crypto", `모의 처리되지 않은 의존성 ${id}`);
      return require(id);
    });
    modules.set(name, mod.exports);
    return mod.exports;
  }
  const issue = load("app/api/admin/impersonate/route").POST;
  const legacy = load("app/api/auth/impersonate/route").GET;
  const provider = authOptions.providers.find(({ id }) => id === "impersonate");
  return { issue, legacy, provider, authOptions, ...load("lib/impersonation") };
}

function tokenRequest(id) {
  return new Request("http://127.0.0.1/api/admin/impersonate", {
    method: "POST",
    body: JSON.stringify({ userId: id }),
  });
}

async function verifyServer({ issue, legacy, provider, authOptions, signImpersonationToken, verifyImpersonationToken, signChannelToken }) {
  assert.equal((await issue(tokenRequest(admin.id))).status, 403);
  assert.equal((await issue(tokenRequest("missing"))).status, 404);
  const issuedResponse = await issue(tokenRequest(member.id));
  assert.equal(issuedResponse.headers.get("cache-control"), "no-store");
  const issued = await issuedResponse.json();
  assert.equal(issued.destination, "/agency");
  assert.deepEqual(verifyImpersonationToken(issued.token), { userId: member.id, adminId: admin.id });
  assert.equal((await provider.authorize({ token: issued.token })).id, member.id);
  assert.equal(await provider.authorize({ token: signImpersonationToken(member.id, admin.id, -1) }), null);
  assert.equal(await provider.authorize({ token: signChannelToken(member.id, null) }), null);
  const redirect = await legacy({ nextUrl: new URL(`http://127.0.0.1/api/auth/impersonate?token=${issued.token}`) });
  assert.equal(redirect.status, 303);
  assert.match(redirect.headers.get("location"), /^\/impersonate#token=/);

  for (const actor of [null, member, { ...admin, id: "other-admin" }]) {
    state.actor = actor;
    assert.equal(await provider.authorize({ token: issued.token }), null);
  }
  state.actor = member;
  assert.equal((await issue(tokenRequest(admin.id))).status, 403);
  state.actor = admin;
  for (const changed of [{ ...member, isActive: false }, { ...member, role: "SUPER_ADMIN" }]) {
    users.set(member.id, changed);
    assert.equal(await provider.authorize({ token: issued.token }), null);
  }
  assert.equal(await authOptions.callbacks.jwt({ token: { role: "BUYER", sub: member.id, impersonating: true } }), null);
  users.set(member.id, member);
  state.agency = false;
  assert.equal((await (await issue(tokenRequest(member.id))).json()).destination, "/mall/my");
  state.mallMember = false;
  assert.equal((await (await issue(tokenRequest(member.id))).json()).destination, "/");
  users.set(member.id, { ...member, role: "SELLER" });
  state.influencer = true;
  assert.equal((await (await issue(tokenRequest(member.id))).json()).destination, "/seller/mall");
  state.influencer = false;
  assert.equal((await (await issue(tokenRequest(member.id))).json()).destination, "/seller");
  users.set(member.id, member);
  state.agency = true;
  console.log("임시 로그인 발급·대상 유형·발급 관리자 확인·만료/정지/관리자 권한 차단 통과");
}

async function verifyLoginScopes({ authOptions }) {
  const credentials = authOptions.providers.find(({ name }) => name === "credentials");
  const testLogin = authOptions.providers.find(({ id }) => id === "test-login");
  const password = "synthetic-login-password";
  const hash = await bcrypt.hash(password, 4);
  const scopeError = { type: "CredentialsSignin", code: "account_scope" };
  const cases = [
    ["buyer", "BUYER", "buyer"],
    ["agency", "BUYER", "business"],
    ["seller", "SELLER", "business"],
    ["partner", "MIDDLE_ADMIN", "business"],
    ["distributor", "NODE", "business"],
    ["admin", "SUPER_ADMIN", "business"],
  ];
  for (const [name, role, expectedScope] of cases) {
    const user = { id: `scope-${name}`, email: `${name}@example.invalid`, role, name, isActive: true, password: hash, totpSecret: "fixture" };
    users.set(user.id, user);
    const wrongScope = expectedScope === "buyer" ? "business" : "buyer";
    const login = (scope, otp) => credentials.authorize({ email: user.email, password, scope, otp });
    await assert.rejects(() => login(wrongScope, "123456"), scopeError);
    await assert.rejects(() => login("invalid", "123456"), scopeError);
    assert.equal(await credentials.authorize({ email: user.email, password: "wrong", scope: wrongScope }), null);
    if (role === "SUPER_ADMIN") {
      assert.equal(await login(expectedScope), null);
      assert.equal(await login(expectedScope, "000000"), null);
      assert.equal((await login(expectedScope, "123456")).mfaVerified, true);
      assert.equal(await testLogin.authorize({ userId: user.id, scope: expectedScope }), null);
    } else {
      assert.equal((await login(expectedScope)).id, user.id);
      await assert.rejects(() => testLogin.authorize({ userId: user.id, scope: wrongScope }), scopeError);
      assert.equal((await testLogin.authorize({ userId: user.id, scope: expectedScope })).id, user.id);
    }
    user.accounts = [{ provider: "google", providerAccountId: user.id }];
    assert.equal(
      await authOptions.callbacks.signIn({ user, account: user.accounts[0], profile: {} }),
      expectedScope === "buyer" ? true : "/auth/login?tab=buyer&error=AccountScope",
    );
  }
  assert.equal((await credentials.authorize({ email: "seller@example.invalid", password })).role, "SELLER");
  console.log("역할별 구매자·사업자 로그인, 에이전시 계정, 관리자 OTP, 테스트 로그인 및 소셜 로그인 분리 통과");
}

async function verifyBrowser({ issue, provider }) {
  const esbuild = require("esbuild");
  const puppeteer = require("puppeteer");
  const postcss = require("postcss");
  const tailwindcss = require("tailwindcss");
  const fixture = `
    import { createRoot } from "react-dom/client";
    import { SessionProvider, useSession } from "next-auth/react";
    import { useAdminImpersonation } from "./src/components/admin/useAdminImpersonation";
    import { AppDialogProvider } from "./src/components/shared/AppDialog";
    import Sidebar from "./src/components/shared/SidebarNavLinks";
    import Impersonate from "./src/app/impersonate/page";
    const items = [
      { href: "/admin", iconName: "Home", label: "대시보드", group: "현황" },
      { href: "/admin/users", iconName: "Users", label: "회원 관리", group: "회원·소속" },
      { href: "/admin/sellers", iconName: "Store", label: "셀러 관리", group: "회원·소속" },
      { href: "/admin/mall?tab=orders", iconName: "Store", label: "몰 주문 관리", group: "상품·주문·배송", badge: 2 },
    ];
    function MemberScreen() {
      const { start, pendingUserId } = useAdminImpersonation();
      return <><Sidebar items={items} mobile={window.innerWidth < 600} />
        <button disabled={!!pendingUserId} aria-label="테스트 회원 로그인" onClick={() => start("member", "테스트 회원")}>임시 로그인</button></>;
    }
    function Destination() {
      return <output id="authenticated">{useSession().data?.user?.id}</output>;
    }
    const Screen = location.pathname === "/impersonate" ? Impersonate : location.pathname === "/agency" ? Destination : MemberScreen;
    createRoot(document.getElementById("root")).render(
      <SessionProvider><AppDialogProvider><Screen /></AppDialogProvider></SessionProvider>,
    );
  `;
  const fakeModules = {
    "next/navigation": "export const usePathname = () => location.pathname; export const useSearchParams = () => new URLSearchParams(location.search);",
    "next/link": "export default function Link(props) { return <a {...props} />; }",
    "@/components/shared/Icon": "export function Icon() { return <span />; }",
  };
  const scripts = await esbuild.build({
    stdin: { contents: fixture, resolveDir: app, loader: "tsx" },
    tsconfig: path.join(app, "tsconfig.json"), bundle: true, write: false, jsx: "automatic",
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXTAUTH_URL": "undefined",
      "process.env.NEXTAUTH_URL_INTERNAL": "undefined",
      "process.env.VERCEL_URL": "undefined",
    },
    plugins: [{
      name: "fixture",
      setup(build) {
        build.onResolve({ filter: /^(next\/link|next\/navigation|@\/components\/shared\/Icon)$/ },
          ({ path: id }) => ({ path: id, namespace: "fixture" }));
        build.onLoad({ filter: /.*/, namespace: "fixture" },
          ({ path: id }) => ({ contents: fakeModules[id], loader: "jsx", resolveDir: app }));
      },
    }],
  });
  const classes = ["components/shared/SidebarNavLinks.tsx", "components/shared/AppDialog.tsx"].map((name) => ({
    raw: fs.readFileSync(path.join(app, "src", name), "utf8"),
  }));
  const css = await postcss([tailwindcss({ content: classes })]).process("@tailwind utilities;", { from: undefined });
  let issued = 0;
  let receiveIssue;
  let releaseIssue;
  const issueReceived = new Promise((resolve) => { receiveIssue = resolve; });
  const issueDelay = new Promise((resolve) => { releaseIssue = resolve; });

  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    const loggedIn = req.headers.cookie?.includes("fixture-user=member") ? member : admin;
    state.actor = loggedIn;
    const send = (payload) => res.setHeader("Content-Type", "application/json").end(JSON.stringify(payload));
    if (pathname === "/bundle.js") return res.writeHead(200, { "Content-Type": "application/javascript" }).end(scripts.outputFiles[0].contents);
    if (pathname === "/styles.css") return res.writeHead(200, { "Content-Type": "text/css" }).end(css.css);
    if (pathname === "/api/admin/impersonate") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      issued++;
      const result = await issue(tokenRequest(JSON.parse(Buffer.concat(chunks)).userId));
      receiveIssue();
      await issueDelay;
      res.statusCode = result.status;
      return send(await result.json());
    }
    if (pathname === "/api/auth/providers") return send({ impersonate: { type: "credentials" } });
    if (pathname === "/api/auth/csrf") return send({ csrfToken: "fixture-csrf" });
    if (pathname === "/api/auth/session") return send({ user: loggedIn });
    if (pathname === "/api/auth/callback/impersonate") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      assert.equal(form.get("csrfToken"), "fixture-csrf");
      const user = await provider.authorize({ token: form.get("token") });
      assert.equal(user?.id, member.id);
      res.setHeader("Set-Cookie", "fixture-user=member; Path=/; HttpOnly; SameSite=Lax");
      return send({ url: `http://127.0.0.1:${server.address().port}/` });
    }
    res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" }).end('<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script src="/bundle.js"></script>');
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH });
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (error) => console.error("브라우저 실행 오류:", error.message));
    const home = `http://127.0.0.1:${server.address().port}/admin/mall?tab=orders`;
    for (const width of [1280, 390]) {
      await page.setViewport({ width, height: 720, isMobile: width < 600, hasTouch: width < 600 });
      await page.goto(home);
      await page.waitForSelector('nav [aria-current="page"]');
      const menu = await page.$eval("nav", (nav) => ({
        groups: [...nav.querySelectorAll("h2")].map((item) => [item.textContent, getComputedStyle(item).fontSize]),
        links: [...nav.querySelectorAll("a")].map((item) => [item.getBoundingClientRect().height > 0, getComputedStyle(item).fontSize]),
        active: nav.querySelector('[aria-current="page"]').textContent,
      }));
      assert.deepEqual(menu.groups, [["현황", "11px"], ["회원·소속", "11px"], ["상품·주문·배송", "11px"]]);
      assert.deepEqual(menu.links, Array.from({ length: 4 }, () => [true, "14px"]));
      assert.match(menu.active, /몰 주문 관리/);
    }

    await page.click('button[aria-label="테스트 회원 로그인"]');
    await page.click('[role="alertdialog"] button:first-child');
    await page.waitForSelector('[role="alertdialog"]', { hidden: true });
    assert.equal(issued, 0);

    await page.evaluate(() => { window.fixtureOpen = window.open; window.open = () => null; });
    await page.click('button[aria-label="테스트 회원 로그인"]');
    await page.waitForSelector('[role="alertdialog"]');
    await page.click('[role="alertdialog"] button:last-child');
    await page.waitForFunction(() => document.querySelector('[role="alertdialog"]')?.textContent.includes("새 창이 차단됐어요"));
    await page.click('[role="alertdialog"] button');
    await page.waitForSelector('[role="alertdialog"]', { hidden: true });
    await page.evaluate(() => { window.open = window.fixtureOpen; });
    assert.equal(issued, 0);

    await page.click('button[aria-label="테스트 회원 로그인"]');
    await page.waitForSelector('[role="alertdialog"]');
    const popupTarget = browser.waitForTarget((target) => target.type() === "page" && target.opener() === page.target(), { timeout: 8000 });
    await page.click('[role="alertdialog"] button:last-child');
    const [target] = await Promise.all([popupTarget, issueReceived]);
    const popup = await target.page();
    assert.equal(popup.url(), "about:blank");
    releaseIssue();
    await popup.waitForFunction(() => location.pathname === "/agency" && document.querySelector("#authenticated")?.textContent === "member");
    assert.equal(await popup.evaluate(() => window.opener === null), true);
    assert.equal(page.url(), home);
    assert.equal(issued, 1);
    console.log("관리 메뉴 11px·14px와 전체 표시, 취소·팝업 차단, 응답 전 새 창 생성, 회원 세션 전환 통과");
  } finally {
    releaseIssue();
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  const { CredentialsSignin } = await import("@auth/core/errors");
  const modules = makeModules(CredentialsSignin);
  await verifyServer(modules);
  await verifyLoginScopes(modules);
  if (!process.argv.includes("--server-only")) await verifyBrowser(modules);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
