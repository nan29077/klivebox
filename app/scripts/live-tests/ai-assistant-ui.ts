// @ts-nocheck — 개발용 화면 점검 스크립트(빌드 타입 검사 제외).
// AI 비서 화면 점검 — 실제 브라우저로 "말로 등록 → 셀러샵 → 상품 상세 → 고치기 → 방송 종료"를 한 번 따라간다.
//  · 마이크 소리와 글로 바꾸는 단계(OpenAI)만 가짜다. 말뜻 풀이·승인·등록은 실제 서버 코드를 쓴다.
//  · 마지막에 점검용 상품과 방송 표시를 치운다.
// 실행(app 폴더, 3099 개발 서버를 켠 뒤): npx tsx --env-file=.env scripts/live-tests/ai-assistant-ui.ts <화면을 저장할 폴더>
import { databaseUrl } from "../klivebox-sim-guard.cjs";
import { isNameCardPath, nameCardDisplaySrc } from "../../src/lib/live/nameCardShared";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const origin = "http://127.0.0.1:3099";
assert.equal(databaseUrl.pathname, "/klivebox_dev");
process.env.NODE_ENV = "development";
process.env.OPENAI_API_KEY = "sk-simulation-only-000000000000";
const out = resolve(process.argv[2] || ".klivebox/ai-assistant-ui");
mkdirSync(out, { recursive: true });

let SESSION: any = null;
let ROOM = "";
let SAID = "";
{
  const Module = require("node:module");
  const load = Module._load;
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === "server-only") return {};
    if (request === "next/headers") return { headers: () => new Headers(ROOM ? { "x-klb-live-room": ROOM } : {}), cookies: () => ({ get: () => undefined }) };
    if (request === "@/lib/auth") return { auth: async () => SESSION };
    return load.call(this, request, ...rest);
  };
  const React = require("react");
  if (typeof React.cache !== "function") React.cache = (fn: unknown) => fn;
}
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init: any) => {
  const u = String(url);
  if (u.endsWith("/audio/transcriptions")) return Response.json({ text: SAID });
  if (u.endsWith("/chat/completions")) return Response.json({ choices: [{ message: { content: '{"intent":"unknown"}' } }] });
  return realFetch(url, init);
}) as any;

const puppeteer = require("puppeteer");
const { NextRequest } = require("next/server");
const { prisma } = require("@/lib/prisma");
const hearRoute = require("@/app/api/seller/live/assistant/hear/route");

let pass = 0;
const ok = (name: string, cond: unknown, detail?: unknown) => { assert.ok(cond, name + (detail === undefined ? "" : " " + JSON.stringify(detail))); pass++; console.log("  ✓ " + name); };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];

async function login(browser: any, account: string, mobile = true) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport(mobile ? { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { width: 1440, height: 900, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(() => {
    (window as any).__voices = [];
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const dest = ctx.createMediaStreamDestination();
      osc.connect(gain).connect(dest);
      osc.start();
      (window as any).__say = (ms: number) => { gain.gain.value = 0.5; setTimeout(() => { gain.gain.value = 0; }, ms); };
      return dest.stream;
    };
    window.speechSynthesis.speak = (u: any) => { (window as any).__voices.push(u.text); setTimeout(() => u.onend?.(new Event("end")), 250); };
    window.speechSynthesis.cancel = () => {};
    // 개발 서버에는 AI 키가 없으므로 "키 있음"으로만 바꿔 보여 준다
    const real = window.fetch;
    window.fetch = async (...args: any[]) => {
      // 가로챈 요청에서는 소리 파일을 읽을 수 없어 글 칸만 넘긴다
      if (String(args[0]).endsWith("/assistant/hear")) args[1] = { ...args[1], body: JSON.stringify(Object.fromEntries([...args[1].body].filter((x: any) => typeof x[1] === "string"))) };
      const res = await (real as any)(...args);
      if (!String(args[0]?.url ?? args[0]).includes("/assistant/command") || !res.ok) return res;
      return Response.json({ ...(await res.json()), aiReady: true }, { status: res.status });
    };
  });
  await page.setRequestInterception(true);
  page.on("request", async (req: any) => {
    const url = new URL(req.url());
    if (url.origin !== origin && !["data:", "blob:"].includes(url.protocol)) return req.abort();
    if (url.pathname !== "/api/seller/live/assistant/hear") return req.continue();
    // 소리는 서버에 보낸 것과 같은 형식으로 다시 만들어 실제 듣기 코드에 넣는다
    const fields = JSON.parse(req.postData());
    const form = new FormData();
    form.append("audio", new Blob([new Uint8Array(20_000)], { type: "audio/wav" }), "voice.wav");
    for (const key of ["mode", "awake", "asking", "draft"]) if (fields[key]) form.append(key, fields[key]);
    const res = await hearRoute.POST(new NextRequest(origin + url.pathname, { method: "POST", body: form }));
    req.respond({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  page.on("pageerror", (e: any) => errors.push(account + ": " + e.message.slice(0, 200)));
  await page.goto(origin + "/api/auth/csrf");
  const id = "klb-dev-" + account;
  const signed = await page.evaluate(async (userId: string) => {
    const { csrfToken } = await (await fetch("/api/auth/csrf")).json();
    await fetch("/api/auth/callback/test-login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" }, body: new URLSearchParams({ userId, csrfToken, callbackUrl: "/" }) });
    return (await (await fetch("/api/auth/session")).json()).user;
  }, id);
  assert.equal(signed?.id, id, "개발 서버의 테스트 계정 로그인을 확인해 주세요.");
  return { page, user: signed };
}
const go = (page: any, path: string) => page.goto(origin + path, { waitUntil: "domcontentloaded" });
const text = (page: any, t: string) => page.waitForFunction((s: string) => document.body.innerText.includes(s), {}, t);
/** 비서가 질문을 끝내고 대답을 기다릴 때까지 */
async function asked(page: any, question: string) {
  await page.waitForFunction((q: string) => (window as any).__voices.at(-1)?.includes(q), {}, question);
  await pause(350);
  await page.waitForFunction(() => /답변을 기다리고 있어요|듣고 있어요/.test((document.querySelector("dialog[open]") as any)?.innerText ?? ""));
}
async function click(page: any, label: string) {
  const h = await page.waitForFunction((t: string) => [...document.querySelectorAll("button,a")].reverse().find((b: any) => b.offsetWidth && !b.disabled && b.innerText.trim().startsWith(t)), {}, label);
  await h.asElement().evaluate((b: any) => b.click());
}
async function say(page: any, words: string) {
  SAID = words;
  await page.evaluate(() => (window as any).__say(900));
  await page.waitForResponse((r: any) => r.url().endsWith("/assistant/hear"));
  await pause(500);
}
/** 듣지 않아야 할 때 나는 소리 */
async function noise(page: any) {
  SAID = "꽃무늬 원피스 2만 9천 원";
  await page.evaluate(() => (window as any).__say(900));
  await pause(3500);
}
async function setAmount(page: any, name: string, value: string) {
  const field = await page.waitForSelector(`[data-testid="live-shipping-editor"] input[name="${name}"]`);
  await field.focus();
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  await page.keyboard.type(value);
}
async function shot(page: any, name: string, full = false) {
  await pause(1500); // 화면이 서서히 나타나는 효과가 끝날 때까지
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(`${name}: 가로 넘침 없음`, wide <= 1, wide);
  await page.screenshot({ path: join(out, name + ".png"), fullPage: full });
}

async function main() {
  await require("@/lib/klivebox/accounts").prepareLocalAccounts();
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  const seller = await prisma.sellerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-live" } });
  const manualKey = "live.manual." + seller.id;
  const defaultsKey = "live.assistant.shipping." + seller.id;
  const original = await prisma.setting.findMany({ where: { key: { in: [manualKey, defaultsKey] } } });
  assert.equal(seller.isManualLive, false, "개발용 셀러가 이미 방송 중입니다.");
  const began = new Date();
  // 종 알림은 "라이브 알림"을 켠 구매자에게만 간다
  const fan = await prisma.buyerProfile.findUniqueOrThrow({ where: { userId: "klb-dev-buyer" }, include: { follows: { where: { sellerId: seller.id } } } });
  if (!fan.follows.length) await prisma.buyerProfile.update({ where: { id: fan.id }, data: { follows: { create: { sellerId: seller.id } } } });
  try {
    const { page, user } = await login(browser, "live");
    SESSION = { user };
    await go(page, "/seller/live?tab=assistant");
    await text(page, "말로 등록 화면 열기");
    const toggle = '[data-testid="assistant-guide-toggle"]';
    await page.waitForSelector(toggle);
    await page.waitForFunction(() => !document.querySelector("#live-only-products")?.innerText.includes("불러오는 중"));
    ok("처음에는 사용법 보기 버튼만 표시", await page.$eval(toggle, (el: HTMLElement) => el.getAttribute("aria-expanded") === "false") && !(await page.$eval('[data-testid="assistant-guide"] ol', (el: HTMLElement) => el.offsetWidth)));
    await shot(page, "m1-접힘", true);
    await page.$eval(toggle, (button: HTMLElement) => button.click());
    await page.waitForSelector('[data-testid="assistant-guide"] ol', { visible: true });
    ok("사용법 6단계 안내", (await page.$$('[data-testid="assistant-guide"] div > ol > li')).length === 6);
    ok("한 번 펼치면 말하기 예시 9개와 방송 방식 3개·배송 안내·질문 8개 표시", await page.$eval('[data-testid="assistant-guide"]', (root: HTMLElement) =>
      root.innerText.includes("배송비 설정과 변경") && ["dd","ul > li","summary"].every((q,i) => [...root.querySelectorAll(q)].filter(e => e.clientWidth).length === [9,3,8][i])));
    await shot(page, "m1-안내", true);
    await page.$eval('[data-testid="assistant-guide-collapse"]', (el: HTMLElement) => el.click());
    await page.waitForFunction(t => document.activeElement === document.querySelector(t) && document.activeElement.getAttribute("aria-expanded") === "false", {}, toggle);
    ok("하단에서 접은 뒤 위쪽 버튼으로 초점 복귀", true);
    await page.click('[data-testid="assistant-shipping-defaults"] button');
    await click(page, "조건부 무료배송");
    await setAmount(page, "shippingFee", "3500");
    await setAmount(page, "freeShippingThreshold", "60000");
    await click(page, "기본 배송비 저장");
    await page.waitForFunction(() => !document.querySelector('[data-testid="live-shipping-editor"]') && document.querySelector('[data-testid="assistant-shipping-defaults"]')?.innerText.includes("60,000원"));
    ok("셀러 기본 배송비와 조건부 무료 기준 저장", true);
    await go(page, "/seller/live/assistant");
    await text(page, "YouTube로만 방송하고 있나요?");
    await shot(page, "m2-시작전", true);
    await click(page, "YouTube만 방송 중");
    await click(page, "듣기 시작");
    await text(page, "라고 불러 주세요");
    await pause(400);
    await say(page, "이 상품 정말 예쁘죠 여러분");
    ok("부르지 않은 말에는 반응하지 않음", !(await page.$("dialog[open]")));
    const dialogText = () => page.$eval("dialog[open]", (d: any) => d.querySelector("input[name=name]").value + " " + d.innerText);
    const step = () => page.$eval('[data-testid="voice-steps"] [aria-current="step"]', (el: any) => el.innerText.trim());
    await say(page, "박스야");
    await asked(page, "상품명을 말해 주세요.");
    ok("부르기만 하면 상품명부터 물음", (await step()) === "상품명");
    await shot(page, "s1-상품명");
    await say(page, "박스야");
    await asked(page, "상품명을 말해 주세요.");
    ok("다시 부르면 같은 질문을 한 번 더 읽음", (await page.evaluate(() => (window as any).__voices.filter((v: string) => v.startsWith("상품명")).length)) === 2);
    await say(page, "꽃무늬 원피스");
    await asked(page, "옵션을 말해 주세요.");
    await say(page, "없음");
    await asked(page, "가격을 말해 주세요.");
    ok("옵션 다음에 가격을 물음", (await step()) === "가격" && (await dialogText()).includes("꽃무늬 원피스"));
    await say(page, "2만 9천 원");
    await asked(page, "재고 수량을 말해 주세요.");
    ok("가격 다음에 재고를 물음", (await step()) === "재고" && (await dialogText()).includes("29,000원"));
    await say(page, "아주 많아요");
    await asked(page, "재고 수량을 말해 주세요.");
    ok("못 알아들으면 같은 질문을 다시 함", (await step()) === "재고");
    await say(page, "열 개");
    await asked(page, "배송비를 말해 주세요.");
    ok("재고 다음에 배송비를 물음", (await step()) === "배송비" && (await dialogText()).includes("10개"));
    await shot(page, "s2-배송비");
    await say(page, "기본 배송비");
    await asked(page, "등록할까요?");
    ok("다 답하면 내용을 보여 주고 확인", (await step()) === "확인" && (await page.evaluate(() => (window as any).__voices.at(-1))).includes("응 등록해 줘, 라고 말해 주세요"));
    const shippingText = () => page.$eval('[data-testid="voice-shipping"]', (el: any) => el.innerText);
    ok("“기본 배송비”라고 답하면 저장한 배송비와 기준액을 확인창에 표시", /3,500원[\s\S]*60,000원 이상 무료배송/.test(await shippingText()));
    await page.focus('dialog[open] input[name="shippingFee"]');
    await click(page, "무료배송");
    await click(page, "음성으로 전환");
    await asked(page, "등록할까요?");
    ok("확인창에서 무료배송으로 바꿔도 등록되지 않음", (await shippingText()).includes("무료배송") && !(await shippingText()).includes("60,000원"));
    await say(page, "4만 원 이상 무료배송");
    await asked(page, "기준 금액 미만의 배송비는 얼마인가요?");
    await page.focus('dialog[open] input[name="shippingFee"]');
    await page.waitForSelector('dialog[open] input[name="freeShippingThreshold"]');
    ok("기준액만 말한 뒤 배송비를 화면에 입력해도 조건부 무료배송 유지",
      await page.$eval('dialog[open] input[name="freeShippingThreshold"]', (el: HTMLInputElement) => el.value === "40000") &&
      await page.$eval('dialog[open] input[name="shippingFee"]', (el: HTMLInputElement) => el.value === ""));
    await page.type('dialog[open] input[name="shippingFee"]', "2500");
    await click(page, "음성으로 전환");
    await asked(page, "등록할까요?");
    ok("입력한 금액과 앞서 말한 기준액을 함께 다시 확인", /2,500원[\s\S]*40,000원 이상 무료배송/.test(await shippingText()));
    await say(page, "배송비 3천 원, 5만 원 이상 무료배송");
    await asked(page, "등록할까요?");
    ok("음성으로 조건을 바꾸면 새 금액과 무료 기준을 다시 확인", /3,000원[\s\S]*50,000원 이상 무료배송/.test(await shippingText()));
    ok("내용을 보여 주고 '등록할까요?'라고 물음", (await page.$eval("dialog[open]", (d: any) => d.innerText)).includes("29,000원"));
    await shot(page, "m3-등록확인");
    await page.setViewport({ width: 768, height: 1024, isMobile: true, hasTouch: true });
    await shot(page, "t1-등록확인");
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    ok("대답 전에는 등록하지 않음", (await prisma.product.count({ where: { sellerId: seller.id, isVoiceRegistered: true, createdAt: { gte: began } } })) === 0);
    await say(page, "응, 등록해 줘");
    await text(page, "1번으로 등록했어요");
    const readItem = () => prisma.product.findFirstOrThrow({ where: { sellerId: seller.id, isVoiceRegistered: true, createdAt: { gte: began } } });
    const saved = await readItem();
    ok("확인한 배송비와 무료 기준을 그대로 저장", !saved.freeShipping && Number(saved.shippingFee) === 3000 && Number(saved.freeShippingThreshold) === 50000);
    const made = () => prisma.product.count({ where: { sellerId: seller.id, isVoiceRegistered: true, createdAt: { gte: began } } });
    await say(page, "오늘만 3만 원에 드려요");
    ok("등록이 끝나면 다시 부를 때까지 방송 말에 반응하지 않음", !(await page.$("dialog[open]")));
    await say(page, "박스야 도자기 머그컵 만 오천 원");
    await asked(page, "옵션을 말해 주세요.");
    await say(page, "패스");
    await asked(page, "재고 수량을 말해 주세요.");
    ok("한 번에 말한 내용은 건너뛰고 빠진 것만 물음", (await dialogText()).includes("15,000원"));
    await say(page, "스무 개");
    await asked(page, "배송비를 말해 주세요.");
    await say(page, "삼천 원");
    await asked(page, "등록할까요?");
    ok("배송비 대답이 가격을 바꾸지 않음", /15,000원[\s\S]*20개[\s\S]*3,000원/.test(await dialogText()));
    await say(page, "다시");
    await asked(page, "상품명을 말해 주세요.");
    ok("'다시'라고 하면 처음부터 다시 물음", (await step()) === "상품명" && !(await dialogText()).includes("머그컵"));
    await say(page, "취소");
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));
    ok("'취소'라고 하면 등록하지 않음", (await made()) === 1);
    await say(page, "박스야");
    await asked(page, "상품명을 말해 주세요.");
    await say(page, "1번 재고 12개로");
    await text(page, "1번 재고를 12개로 맞췄어요");
    ok("부른 뒤 고치기를 말하면 새 상품이 아니라 그 상품을 고침", !(await page.$("dialog[open]")) && (await readItem()).totalStock === 12);
    await say(page, "박스야 1번 재고 10개로");
    await text(page, "1번 재고를 10개로 맞췄어요");

    await click(page, "버튼으로");
    await pause(400);
    await noise(page);
    ok("버튼을 누르기 전에는 듣지 않음", !(await page.$("dialog[open]")));
    await click(page, "말하기");
    await page.waitForSelector('dialog[open] input[name="name"]');
    ok("[말하기]를 누르면 부른 것처럼 상품명부터 물음", (await step()) === "상품명");
    await say(page, "마스크 50개입");
    await asked(page, "옵션을 말해 주세요.");
    await say(page, "단일 상품");
    await asked(page, "가격을 말해 주세요.");
    await say(page, "만 이천 원");
    await asked(page, "재고 수량을 말해 주세요.");
    await say(page, "백오십 개");
    await asked(page, "배송비를 말해 주세요.");
    await shot(page, "s3-버튼방식");
    await pause(8000);
    ok("버튼 방식도 대답을 계속 기다림", (await dialogText()).includes("답변을 기다리고 있어요"));
    await pause(200);
    await say(page, "무료배송");
    await asked(page, "등록할까요?");
    ok("버튼 방식도 같은 순서로 묻고 질문마다 다시 누르지 않아도 됨", /마스크 50개입[\s\S]*12,000원[\s\S]*150개[\s\S]*무료배송/.test(await dialogText()) && (await made()) === 1);
    await say(page, "응, 등록해 줘");
    await text(page, "2번으로 등록했어요");
    const second = await prisma.product.findFirstOrThrow({ where: { sellerId: seller.id, name: "마스크 50개입", createdAt: { gte: began } } });
    ok("버튼 방식으로 확인한 내용을 그대로 저장", Number(second.basePrice) === 12000 && second.totalStock === 150 && second.freeShipping);
    await click(page, "말하기");
    await page.waitForSelector('dialog[open] input[name="name"]');
    await say(page, "방금 거 취소");
    await text(page, "방금 등록한 상품을 내렸어요");
    await prisma.product.delete({ where: { id: second.id } });
    await click(page, "부르는 말로");
    await pause(400);
    await say(page, "박스야 1번 무료배송");
    await text(page, "1번 배송 조건을 변경했어요");
    const free = await readItem();
    ok("등록 후 무료배송으로 바꾸면 기준액 제거", free.freeShipping && Number(free.shippingFee) === 0 && free.freeShippingThreshold === null);
    await say(page, "박스야 1번 배송비 3천 원, 5만 원 이상 무료배송");
    await page.waitForFunction(() => document.querySelector('section[aria-label="음성 입력"]')?.innerText.includes("50,000원 이상 무료배송"));
    await say(page, "박스야 1번 가격 2만 5천 원으로");
    await text(page, "1번 가격을 25,000원으로 바꿨어요");
    const product = await readItem();
    ok("DB에 원래 카드 주소와 디자인 번호 유지", isNameCardPath(product.thumbnail) && product.nameCardDesign >= 1 && product.nameCardDesign <= 20);
    const cardSrc = nameCardDisplaySrc(product.thumbnail);
    const seeCard = (p: any, selector: string) => p.waitForFunction((selector, src) =>
      [...document.querySelectorAll(selector)].some((i: any) => i.getAttribute("src") === src && i.naturalWidth === 800 && i.naturalHeight === 800),
      {}, selector, cardSrc);
    await seeCard(page, "li img");
    ok("새 카드가 AI 비서 상품 목록에 보임", true);
    await shot(page, "m4-등록됨", true);
    ok("상품 가격 변경 후에도 배송 조건 유지", Number(product.shippingFee) === 3000 && Number(product.freeShippingThreshold) === 50000);

    const buyer = (await login(browser, "buyer")).page;
    await buyer.evaluate((slug: string) => sessionStorage.setItem("shop-addr-popup-" + slug, "1"), seller.slug);
    // 셀러샵의 로그인 확인으로 초기 HTML이 교체된 후 실제 상품 링크를 누른다.
    await Promise.all([
      buyer.waitForResponse((r: import("puppeteer").HTTPResponse) => r.url() === origin + "/api/auth/session" && r.ok()),
      go(buyer, `/shop/${seller.slug}`),
    ]);
    await text(buyer, "꽃무늬 원피스");
    const liveCard = `[data-testid="shop-live-product"][data-product-id="${product.id}"]`;
    await buyer.waitForSelector(liveCard + " a", { visible: true });
    ok("말로 등록한 상품 카드에 가격과 자세히 보기 링크 하나만 표시",
      await buyer.$eval(liveCard, (el: HTMLElement) => el.innerText.includes("25,000원") &&
        el.querySelectorAll("a").length === 1 && el.querySelector("a")?.innerText.includes("자세히 보기") &&
        !el.querySelector("button,select,input") && !/장바구니|구매하기|옵션/.test(el.innerText)));
    // 고정된 하단 메뉴 위로 카드를 올려 실제로 링크를 누를 수 있는지 확인한다.
    await buyer.$eval(liveCard, (el: HTMLElement) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await shot(buyer, "m5-셀러샵");
    ok("자세히 보기 버튼이 하단 메뉴에 가리지 않음", await buyer.$eval(liveCard + " a", (el: HTMLElement) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }));
    await buyer.locator(liveCard + " a").click();
    const detail = '[data-testid="voice-product-detail"]';
    await buyer.waitForSelector(detail, { visible: true });
    const body = () => buyer.$eval(detail, (node: HTMLElement) => node.innerText);
    const visibleBuy = async () => buyer.waitForFunction(root => {
      const button = document.querySelector(root + " button[data-strong]:not([disabled])");
      if (!button) return false;
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }, {}, detail);
    const info = await body();
    ok("상품명·재고·배송 조건·셀러·24시간 안내와 빈 설명 숨김", ["꽃무늬 원피스", "10개", "3,000원", "50,000원 이상 무료배송", seller.shopName, "24시간"].every(s => info.includes(s)) && !info.includes("상세정보가 없습니다."), info);
    await visibleBuy();
    ok("자세히 보기로 연 상품 상세에서 장바구니와 구매하기 활성화",
      new URL(buyer.url()).pathname === `/products/${product.id}` && info.includes("25,000원") &&
      await buyer.$$eval(detail + " [data-product-buy-bar] button:enabled", (buttons: HTMLButtonElement[]) =>
        ["장바구니", "구매하기"].every((word) => buttons.some((button) => button.innerText.trim() === word))));
    await seeCard(buyer, detail + " img");
    ok("구매자 상세와 AI 비서에서 동일한 새 카드 사용", true);
    ok("셀러샵 하단 메뉴가 구매 버튼을 가리지 않음", true);
    ok("셀러샵 상품 상세에서 몰 전체 라이브 미리보기 숨김", !(await buyer.$('[data-testid="main-live-fab"]')));
    await shot(buyer, "m6-상품상세", true);
    for (const query of ["embedded=true", "from=live"]) {
      await go(buyer, `/products/${product.id}?${query}`);
      await visibleBuy();
      ok(query + " 판매 셀러·배송비·구매 버튼 표시와 헤더 숨김", (await body()).includes(seller.shopName) && (await body()).includes("3,000원") && !(await buyer.$(detail + ' [aria-label="뒤로 가기"]')));
      ok(query + " 공통 바로가기 버튼이 상품 정보를 가리지 않음", await buyer.evaluate(() =>
        [...document.querySelectorAll('button[aria-label="맨 위로"], button[aria-label="문의하기"], [data-testid="main-live-fab"]')].every(el => !el.getClientRects().length)));
    }
    await shot(buyer, "m6-라이브상세");
    await buyer.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
    await go(buyer, `/products/${product.id}?seller=${seller.slug}`);
    await text(buyer, "꽃무늬 원피스");
    await shot(buyer, "pc3-상품상세", true);
    const bell = await prisma.notification.findFirst({ where: { userId: "klb-dev-buyer", type: "live_start", createdAt: { gte: began } } });
    ok("알림을 켠 구매자에게 종 알림, 링크는 셀러샵", bell?.linkUrl === `/shop/${seller.slug}`, bell);

    await click(page, "방송 종료");
    await text(page, "방송을 종료할까요?");
    await shot(page, "m7-종료확인");
    await click(page, "방송 종료");
    await text(page, "방송이 종료됐어요.");
    await shot(page, "m8-종료됨");
    await go(buyer, `/shop/${seller.slug}`);
    await text(buyer, "꽃무늬 원피스");
    ok("종료 뒤에도 셀러샵에서 24시간 보임", true);
    await shot(buyer, "pc4-셀러샵-종료후");

    const pc = (await login(browser, "live", false)).page;
    await go(pc, "/seller/live?tab=assistant");
    await text(pc, "상품명을 말해 주세요.");
    await pc.waitForSelector("#live-only-products li");
    await pc.$eval(toggle, (button: HTMLElement) => button.click());
    await shot(pc, "pc1-안내", true);
    await go(pc, "/seller/products");
    await pc.waitForSelector("#live-only-products li");
    await shot(pc, "pc2-상품관리", true);
    await click(pc, "배송비 변경");
    await click(pc, "유료배송");
    await setAmount(pc, "shippingFee", "4000");
    await click(pc, "배송비 저장");
    await pc.waitForFunction(() => document.querySelector("#live-only-products li")?.innerText.includes("4,000원"));
    const paid = await readItem();
    ok("관리에서 유료로 변경하고 조건 해제", Number(paid.shippingFee) === 4000 && !paid.freeShipping && paid.freeShippingThreshold === null);
    const history = JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: manualKey } })).value);
    const until = history.past[product.id];
    ok("방송 종료 후 마감 시각이 24시간 뒤로 저장됨", until > Date.now() + 23 * 3600000 && until <= Date.now() + 24 * 3600000);
    // 방금 만든 시험 상품만 사진·상세설명·품절·판매 만료 상태로 전환한다.
    const photo = "/live-thumbnail.png";
    await prisma.product.update({ where: { id: product.id }, data: {
      description: "셀러가 직접 쓴 설명", detailContent: "<p>직접 입력한 상세정보</p>", thumbnail: photo,
      images: { create: { url: photo, sortOrder: 1 } }, totalStock: 0,
    } });
    await buyer.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
    await go(buyer, `/products/${product.id}?embedded=true`);
    await buyer.waitForFunction(() => [...document.images].some(i => i.src.endsWith("/live-thumbnail.png") && i.naturalWidth));
    ok("셀러 사진·설명·상세정보 표시 및 재고 0개 품절", (await body()).includes("셀러가 직접 쓴 설명") && (await body()).includes("직접 입력한 상세정보") && await buyer.$eval('[data-testid="voice-product-detail"] button[disabled]', (b: any) => b.innerText.trim() === "품절"));
    history.past[product.id] = Date.now() - 1000;
    await prisma.setting.update({ where: { key: manualKey }, data: { value: JSON.stringify(history) } });
    await prisma.product.update({ where: { id: product.id }, data: { totalStock: 10 } });
    await go(buyer, `/products/${product.id}?from=live`);
    await text(buyer, "판매 종료");
    ok("시간 만료 시 재고가 있어도 안내 및 구매 차단", (await body()).includes("지금 판매 시간이 아니에요") && !/장바구니|구매하기/.test(await body()) && !!(await buyer.$(detail + " button[disabled]")));
    await shot(buyer, "m9-판매종료", true);
    ok("화면 오류 없음", errors.length === 0, errors);
    console.log(`\n통과 ${pass} · 화면 ${out}`);
  } catch (e) {
    // 어디서 멈췄는지 볼 수 있게 열린 화면을 남긴다
    for (const [i, p] of (await Promise.all(browser.browserContexts().map((c: any) => c.pages()))).flat().entries()) await p.screenshot({ path: join(out, `fail-${i}.png`) }).catch(() => {});
    throw e;
  } finally {
    await browser.close();
    await prisma.product.deleteMany({ where: { sellerId: seller.id, isVoiceRegistered: true, createdAt: { gte: began } } });
    await prisma.sellerProfile.update({ where: { id: seller.id }, data: { isManualLive: seller.isManualLive, manualLiveProductIds: seller.manualLiveProductIds } });
    for (const key of [manualKey, defaultsKey]) {
      const row = original.find((item: any) => item.key === key);
      if (row) await prisma.setting.upsert({ where: { key }, create: row, update: { value: row.value, updatedAt: row.updatedAt } });
      else await prisma.setting.deleteMany({ where: { key } });
    }
    await prisma.notification.deleteMany({ where: { type: "live_start", createdAt: { gte: began }, linkUrl: "/shop/" + seller.slug } });
    if (!fan.follows.length) await prisma.buyerProfile.update({ where: { id: fan.id }, data: { follows: { deleteMany: { sellerId: seller.id } } } });
    await prisma.$disconnect();
  }
}
main().then(() => process.exit(0), (e) => { console.error(e.stack, errors); process.exit(1); });
