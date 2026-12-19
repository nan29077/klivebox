// 일회용 로컬 MariaDB와 같은 DB를 쓰는 로컬 Next 서버가 필요하다. 시험 주문 2,020건을 생성한다.
// KLIVEBOX_DATABASE_URL, SIM_BASE, AUTH_SECRET, CHROME_PATH를 지정하고 app에서 실행:
// npx tsx scripts/shipping-tests/shipping-regression.ts
import "../klivebox-sim-guard.cjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { encode } from "next-auth/jwt";
import * as XLSX from "xlsx";
import { PrismaClient } from "@/generated/prisma";
const base = process.env.SIM_BASE || "";
if (
  ![base, process.env.KLIVEBOX_DATABASE_URL || ""].every((s) =>
    ["localhost", "127.0.0.1"].includes(new URL(s).hostname),
  )
)
  throw Error("로컬 시험 서버와 DB가 필요합니다.");
if (!["/klivebox_dev", "/klivebox_sim"].includes(new URL(process.env.KLIVEBOX_DATABASE_URL!).pathname))
  throw Error("K 라이브 박스 로컬 DB(klivebox_dev·klivebox_sim)가 필요합니다.");
const db = new PrismaClient();
const tag = randomUUID().slice(0, 8);
let checks = 0;
function eq(a: unknown, b: unknown) {
  assert.deepEqual(a, b);
  checks++;
}
async function main() {
  async function seller(label: string) {
    const user = await db.user.create({
      data: {
        role: "SELLER",
        email: tag + label + "@fixture.invalid",
        name: label,
      },
    });
    const profile = await db.sellerProfile.create({
      data: {
        userId: user.id,
        slug: tag + label,
        shopName: label,
        isApproved: true,
        shippingAlimtalkEnabled: false,
      },
    });
    const token = await encode({
      token: {
        sub: user.id,
        role: "SELLER",
        name: label,
        email: user.email,
        sellerSlug: profile.slug,
        mfaVerified: true,
      },
      secret: process.env.AUTH_SECRET!,
      salt: "klivebox.session",
    });
    return { profile, headers: { cookie: "klivebox.session=" + token } };
  }
  const mine = await seller("test"),
    other = await seller("other");
  const id = (n: number) => tag + String(n).padStart(5, "0");
  const phone = (n: number) => "010000" + String(n).padStart(5, "0");
  const now = Date.now();
  const rows = Array.from({ length: 2020 }, (_, n) => ({
    id: id(n),
    sellerId: mine.profile.id,
    name: "받는분" + n,
    phone: phone(n),
    title: "시험주문" + n,
    address: "시험 주소",
    createdAt: new Date(now - (2020 - n) * 60000),
    orderType: "ACCOUNT",
  }));
  rows[2019].name = rows[0].name;
  rows[2019].phone = rows[0].phone;
  for (let i = 0; i < rows.length; i += 200)
    await db.socialOrder.createMany({ data: rows.slice(i, i + 200) });
  await db.socialOrder.update({
    where: { id: id(0) },
    data: { deliveryTracking: "5555555000", deliveryCourier: "CJ" },
  });
  async function list(q: string, h = mine.headers) {
    const r = await fetch(
      base +
        "/api/shipping/orders?source=SHOP&status=all&q=" +
        encodeURIComponent(q),
      { headers: h },
    );
    const body = await r.json();
    assert.equal(r.status, 200, JSON.stringify(body).slice(0, 200));
    return body;
  }
  let found = await list("시험주문1");
  eq(found.counts.all, 2020);
  eq(found.counts.todo, 2019);
  eq(found.counts.done, 1);
  found = await list(phone(1));
  eq(
    found.rows.map((r: any) => r.ref),
    ["S-" + id(1)],
  );
  found = await list(phone(1), other.headers);
  eq(found.rows, []);
  eq(found.counts.all, 0);
  const sheet = (data: string[][]) => {
    const w = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      w,
      XLSX.utils.aoa_to_sheet([
        ["관리번호", "받는분", "수취인전화번호", "운송장번호"],
        ...data,
      ]),
      "송장",
    );
    return XLSX.write(w, { bookType: "xlsx", type: "buffer" });
  };
  async function upload(lines: string[][], mode: string, h = mine.headers) {
    const f = new FormData();
    f.set("file", new Blob([sheet(lines)]), "송장.xlsx");
    f.set("mode", mode);
    f.set("courierCode", "CJ");
    const r = await fetch(base + "/api/shipping/tracking", {
      method: "POST",
      headers: h,
      body: f,
    });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j).slice(0, 300));
    return j;
  }
  const mixed = [
    ["", "", phone(1), "1234567100"],
    ["", "받는분1", "010****00001", "1234567101"],
    ["", "다른분", phone(1), "1234567102"],
    ["", rows[0].name, phone(0), "5555555000"],
    ["", "받는분1", phone(1), "1234567103"],
  ];
  let report = await upload(mixed, "preview");
  eq(
    report.lines.map((r: any) => r.action),
    ["skip", "skip", "skip", "skip", "new"],
  );
  eq(report.lines[4].ref, "S-" + id(1));
  eq(
    (await db.socialOrder.findUniqueOrThrow({ where: { id: id(1) } }))
      .deliveryTracking,
    null,
  );
  report = await upload(mixed, "apply");
  eq(report.counts.new, 1);
  eq(report.counts.skip, 4);
  eq(
    (await db.socialOrder.findUniqueOrThrow({ where: { id: id(1) } }))
      .deliveryTracking,
    "1234567103",
  );
  report = await upload([mixed[4]], "apply");
  eq(report.counts.same, 1);
  report = await upload([["", "받는분1", phone(1), "9234567103"]], "apply");
  eq(report.counts.skip, 1);
  report = await upload(
    [["S-" + id(1), "", "", "9234567103"]],
    "apply",
    other.headers,
  );
  eq(report.counts.skip, 1);
  report = await upload([["S-" + id(1), "", "", "9234567103"]], "apply");
  eq(report.counts.update, 1);
  eq(
    (await db.socialOrder.findUniqueOrThrow({ where: { id: id(1) } }))
      .deliveryTracking,
    "9234567103",
  );
  eq(
    (await db.socialOrder.findUniqueOrThrow({ where: { id: id(2019) } }))
      .deliveryTracking,
    null,
  );
  const contracts = [];
  for (const courierCode of ["CJ", "HANJIN"])
    contracts.push(
      await db.shippingCourierContract.create({
        data: {
          ownerUserId: mine.profile.userId,
          courierCode,
          isDefault: courierCode === "CJ",
        },
      }),
    );
  const browser = await require("puppeteer-core").launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--no-proxy-server"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", (r: any) =>
      r.url().startsWith(base) || r.url().startsWith("data:")
        ? r.continue()
        : r.abort(),
    );
    await page.setCookie({
      name: "klivebox.session",
      value: mine.headers.cookie.split("=")[1],
      url: base,
    });
    await page.goto(base + "/seller/shipping", {
      waitUntil: "domcontentloaded",
    });
    const nav = 'nav[aria-label="송장 목록 페이지"]';
    await page.waitForSelector(nav, { timeout: 45000 });
    eq(await page.$$eval("tbody tr", (els: any[]) => els.length), 100);
    await page.click(nav + " button:last-child");
    eq(
      await page.$eval(nav + " span", (e: Element) => e.textContent),
      "2 / 21쪽",
    );
    await page.type('input[placeholder*="주문번호"]', phone(2));
    await page.waitForFunction(
      () => document.querySelectorAll("tbody tr").length === 1,
    );
    eq(
      await page.$eval("tbody", (e: Element) =>
        e.textContent?.includes("시험주문2"),
      ),
      true,
    );
    const click = async (label: string) =>
      page.evaluate((s: string) => {
        const b = [...document.querySelectorAll("button")].find(
          (e) => e.innerText.trim() === s,
        );
        if (!b) throw Error(s);
        b.click();
      }, label);
    await click("송장번호 올리기");
    await page.waitForSelector("input[type=file]");
    const bytes = Array.from(sheet([["S-" + id(2), "", "", "9999999999"]]));
    await page.$eval(
      "input[type=file]",
      (el: HTMLInputElement, buf: number[]) => {
        const x = new DataTransfer();
        x.items.add(new File([new Uint8Array(buf)], "test.xlsx"));
        el.files = x.files;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      bytes,
    );
    await page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "미리보기" && !b.disabled),
    );
    const previewResponse = page.waitForResponse((r: { url(): string }) => r.url().endsWith("/api/shipping/tracking"));
    await click("미리보기");
    const preview = await (await previewResponse).json();
    assert.equal(preview.counts?.new, 1, JSON.stringify(preview).slice(0, 450));
    const enabled = () =>
      [...document.querySelectorAll("button")].some(
        (b) => b.innerText.includes("반영하기") && !b.disabled,
      );
    await page.waitForFunction(enabled);
    await page.select(
      'select:has(option[value="' + contracts[1].id + '"])',
      contracts[1].id,
    );
    eq(await page.evaluate(enabled), false);
  } finally {
    await browser.close();
  }
  console.log("송장 통합 통과", checks);
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
