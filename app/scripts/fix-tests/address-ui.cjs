// SIM_BASE와 KLIVEBOX_DATABASE_URL이 같은 일회용 로컬 앱을 가리킬 때 실행한다.
require("../klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const puppeteer = require("puppeteer-core");
const { PrismaClient } = require("../../src/generated/prisma");
const base = process.env.SIM_BASE;
const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL);
if (![dbUrl, new URL(base)].every(u => ["localhost", "127.0.0.1"].includes(u.hostname)) || dbUrl.port !== "43861" || !["/klivebox_dev", "/klivebox_sim"].includes(dbUrl.pathname))
  throw Error("로컬 K 라이브 박스 시험 서버와 DB가 필요합니다.");
const db = new PrismaClient();
async function main() {
  const { encode } = await import("next-auth/jwt");
  const member = await db.user.create({ data: { email: randomUUID() + "@address.invalid", name: "배송지 구매자", role: "BUYER" } });
  const seller = await db.user.create({
    data: { email: randomUUID() + "@address.invalid", name: "시험 셀러", role: "SELLER", sellerProfile: { create: { slug: randomUUID(), shopName: "시험 샵", isApproved: true } } },
    include: { sellerProfile: true },
  });
  await db.buyerProfile.create({ data: { userId: member.id } });
  await db.sellerSubscription.create({ data: { userId: member.id, sellerId: seller.sellerProfile.id } });
  const common = { userId: member.id, name: "시험 구매자", phone: "01000000000", address1: "시험로 1" };
  await db.address.createMany({ data: [{ ...common, address2: "101호", isDefault: true }, { ...common, address2: "202호" }] });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ["--no-sandbox","--no-proxy-server"] });
  try {
    const token = await encode({ token: { sub: member.id, role: member.role, mfaVerified: true, name: member.name, email: member.email }, secret: process.env.AUTH_SECRET, salt: "klivebox.session" });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    await page.setCookie({ name: "klivebox.session", value: token, url: base });
    let fail = true;
    await page.setRequestInterception(true);
    page.on("request", req => {
      if (fail && req.url() === base + "/api/addresses" && ["PATCH","DELETE"].includes(req.method()))
        return req.respond({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "시험 서버 응답 실패" }) });
      return req.url().startsWith(base + "/") || req.url().startsWith("data:") ? req.continue() : req.abort();
    });
    await page.goto(base + "/my/addresses", { waitUntil: "networkidle2" });
    const selector = 'button[title="기본 배송지로 설정"]';
    const dialog = '[role="alertdialog"]';
    const accept = () => page.click(dialog + " button:last-child");
    await page.waitForSelector(selector, { timeout: 15000 }).catch(async error => {
      const content = await page.evaluate(() => document.body.innerText.slice(0, 450));
      throw new Error(`배송지 화면 로드 실패 (${new URL(page.url()).pathname}): ${content}`, { cause: error });
    });
    await page.click(selector);
    await page.waitForFunction(() => document.querySelector('[role="alertdialog"]')?.textContent.includes("시험 서버 응답 실패"));
    await accept();
    assert.equal(await page.$eval(selector, b => b.closest(".border.p-4").textContent.includes("202호")), true);
    await page.click('button[title="삭제"]');
    await page.waitForSelector(dialog);
    await accept();
    await page.waitForFunction(() => document.querySelector('[role="alertdialog"]')?.textContent.includes("시험 서버 응답 실패"));
    await accept();
    assert.equal(await page.$$eval('button[title="삭제"]', list => list.length), 2);
    fail = false;
    await page.click(selector);
    await page.waitForFunction(() => document.querySelector('button[title="기본 배송지로 설정"]')?.closest(".border.p-4")?.textContent.includes("101호"));
    await page.reload({ waitUntil: "networkidle2" });
    assert.equal(await page.$eval(selector, b => b.closest(".border.p-4").textContent.includes("101호")), true);
    await page.setViewport({ width: 1366, height: 900 });
    assert.equal(await page.$$eval('button[title="삭제"]', list => list.length), 2);
    console.log("모바일 배송지 변경·삭제 오류 안내, 목록 보존, 정상 기본 배송지 저장·새로고침, PC 목록 통과");
  } finally {
    await browser.close();
    await db.sellerSubscription.deleteMany({ where: { userId: member.id } });
    await db.user.deleteMany({ where: { id: { in: [member.id, seller.id] } } });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
