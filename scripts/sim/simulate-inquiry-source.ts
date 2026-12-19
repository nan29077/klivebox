import "../../app/scripts/klivebox-sim-guard.cjs";
/**
 * 문의 접수 경로 · 도입문의 상세 시뮬레이션
 *
 *   cd app && npx tsx ../scripts/sim/simulate-inquiry-source.ts
 *
 * 실제 접수 API(POST)를 그대로 호출해 본다.
 *  - 도입문의: DB 에 쓰는 부분만 가로채 실제 행은 만들지 않는다 (운영 DB 공유).
 *    새 칸 저장 자체는 되돌리는 트랜잭션으로 한 번 써 보고 취소한다.
 *  - 1:1 문의: 임시 폴더에 파일로 저장되게 한 뒤 내용을 확인한다.
 *  - 셀러 확인은 실제 셀러 정보(읽기만)로 한다.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { prisma } from "@/lib/prisma";

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
let visitor=0;
const req = (url: string, body: unknown) =>
  new Request(url, { method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": "127.0.0."+ ++visitor }, body: JSON.stringify(body) });

async function main() {
  // 독립 실행에서는 Next 요청 세션이 없으므로 비로그인 문의로 확인하고 알림은 발송하지 않는다.
  const authModule = require("../../app/src/lib/auth");
  const alerts = require("../../app/src/lib/notifications");
  const load = require("node:module");
  const original = load._load;
  load._load = function(name:string,...args:unknown[]) {
    if(name==="@/lib/auth")return {...authModule,auth:async()=>null};
    if(name==="@/lib/notifications")return {...alerts,notifyAdmins:async()=>{}};
    return original.call(this,name,...args);
  };
  const seller = await prisma.sellerProfile.findFirst({ where: { shopName: { contains: "테스트샵" } }, select: { slug: true, shopName: true } });
  if (!seller) throw new Error("테스트샵 셀러를 찾지 못함");
  console.log(`\n  기준 셀러: ${seller.shopName} (/shop/${seller.slug})`);

  // ── 도입문의 ──────────────────────────────────────
  console.log("\n── 도입문의 접수 ─────────────────────────────");
  const captured: any[] = [];
  const realCreate = prisma.inquiry.create;
  (prisma.inquiry as any).create = async (args: any) => { captured.push(args.data); return { id: "sim-" + captured.length, ...args.data }; };
  const intro = await import("../../app/src/app/api/inquiries/route");
  const before = await prisma.inquiry.count();

  const base = { type: "CONSULT", privacyAgreed:true, channelUrl:"https://youtube.com/@local-test", name: "홍길동", channelType: "유튜브", channelName: "길동TV", contact: "010-1234-5678" };
  const cases: [string, any, (d: any, status: number) => void][] = [
    ["셀러샵 하단 + 문의 내용", { ...base, message: "  수수료가 궁금합니다\r\n연락 주세요 ", source: "SHOP_FOOTER", shopSlug: seller.slug, pagePath: `/shop/${seller.slug}?ref=x` }, (d, st) => {
      ok("접수 성공", st === 200);
      ok("문의 내용 정리돼 저장", d.message === "수수료가 궁금합니다\n연락 주세요", JSON.stringify(d.message));
      ok("버튼 위치 SHOP_FOOTER", d.source === "SHOP_FOOTER");
      ok("셀러샵 이름은 DB 기준", d.shopName === seller.shopName && d.shopSlug === seller.slug);
      ok("화면 경로에서 물음표 뒤 제거", d.pagePath === `/shop/${seller.slug}`);
    }],
    ["본사이트 하단 · 내용 없음", { ...base, source: "FOOTER", pagePath: "/" }, (d, st) => {
      ok("접수 성공", st === 200);
      ok("문의 내용 비움(선택 입력)", d.message === null);
      ok("셀러샵 없음", d.shopSlug === null && d.shopName === null);
      ok("버튼 위치 FOOTER", d.source === "FOOTER");
    }],
    ["없는 셀러샵 주소 + 가짜 이름", { ...base, source: "HERO_BANNER", shopSlug: "no-such-shop-zz", shopName: "가짜쇼핑", pagePath: "https://evil.com" }, (d, st) => {
      ok("접수는 막지 않음", st === 200);
      ok("확인 안 된 셀러는 남기지 않음", d.shopSlug === null && d.shopName === null);
      ok("바깥 주소 경로는 버림", d.pagePath === null);
    }],
    ["예전 양식 그대로 (새 칸 없이)", { ...base }, (d, st) => {
      ok("예전 양식도 그대로 접수", st === 200);
      ok("새 칸은 모두 비움", [d.message, d.source, d.pagePath, d.shopSlug, d.shopName].every((v) => v === null));
    }],
    ["이상한 버튼 위치값", { ...base, source: "toString", message: 12345 }, (d, st) => {
      ok("접수 성공", st === 200);
      ok("모르는 위치값 버림", d.source === null);
      ok("문자 아닌 내용 버림", d.message === null);
    }],
  ];
  for (const [label, body, check] of cases) {
    console.log(`\n  [${label}]`);
    const n = captured.length;
    const res = await intro.POST(req("http://local/api/inquiries", body));
    check(captured[n] ?? {}, res.status);
  }
  console.log("\n  [필수값 빠짐]");
  const n0 = captured.length;
  const bad = await intro.POST(req("http://local/api/inquiries", { ...base, contact: "" }));
  ok("연락처 없으면 400 (기존 규칙 그대로)", bad.status === 400 && captured.length === n0);
  const noConsent = await intro.POST(req("http://local/api/inquiries",{...base,privacyAgreed:false}));
  ok("동의 없으면 거절",noConsent.status===400 && captured.length===n0);
  const bad2 = await intro.POST(req("http://local/api/inquiries", { ...base, contact: "abc" }));
  ok("연락처 형식 틀리면 400", bad2.status === 400 && captured.length === n0);

  (prisma.inquiry as any).create = realCreate;
  ok("운영 DB 도입문의 건수 그대로", (await prisma.inquiry.count()) === before);

  // 새 칸에 실제로 써지는지 — 쓰고 바로 되돌린다
  console.log("\n  [새 칸 실제 저장 → 되돌림]");
  let readBack: any = null;
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.inquiry.create({ data: { type: "INTRO", name: "시뮬", channelType: "기타", channelName: "sim", contact: "010", message: "가".repeat(1000), source: "SHOP_FOOTER", pagePath: "/shop/x", shopSlug: seller.slug, shopName: seller.shopName } });
      readBack = await tx.inquiry.findUnique({ where: { id: row.id } });
      throw new Error("__SIM_ROLLBACK__");
    });
  } catch (e: any) { if (e?.message !== "__SIM_ROLLBACK__") throw e; }
  ok("1000자 문의 내용 저장·조회", readBack?.message?.length === 1000);
  ok("셀러샵·위치 저장·조회", readBack?.shopName === seller.shopName && readBack?.source === "SHOP_FOOTER");
  ok("되돌린 뒤 건수 그대로", (await prisma.inquiry.count()) === before);
  const old = await prisma.inquiry.findMany({ orderBy: { createdAt: "asc" } });
  ok(`기존 ${old.length}건은 새 칸이 비어 있고 그대로 읽힘`, old.every((r) => r.message === null && r.source === null && r.name.length > 0));

  // ── 1:1 문의 ─────────────────────────────────────
  console.log("\n── 1:1 문의 접수 ─────────────────────────────");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "inq-sim-"));
  const prevCwd = process.cwd();
  process.chdir(tmp); // 접수 파일이 임시 폴더에 생기게 (실제 문의 파일은 건드리지 않음)
  const pub = await import("../../app/src/app/api/public/inquiry/route");
  const one = { name: "김구매", email: "buyer@example.com", message: "배송 언제 오나요?", category: "1:1 채팅" };
  const r1 = await pub.POST(req("http://local/api/public/inquiry", { ...one, shopSlug: seller.slug, pagePath: "/products/abc" }) as any);
  const r2 = await pub.POST(req("http://local/api/public/inquiry", { ...one, pagePath: "/" }) as any);
  const r3 = await pub.POST(req("http://local/api/public/inquiry", { ...one, shopSlug: "no-such-shop-zz", shopName: "가짜쇼핑" }) as any);
  const r4 = await pub.POST(req("http://local/api/public/inquiry", { ...one, email: "" }) as any);
  process.chdir(prevCwd);
  const file = path.join(tmp, "data", "inquiries.json");
  const list = JSON.parse(fs.readFileSync(file, "utf-8"));
  ok("정상 접수 3건 / 필수값 빠진 1건 거절", [r1, r2, r3].every((r) => r.status === 200) && r4.status === 400 && list.length === 3);
  ok("셀러샵 화면 문의 → 테스트샵 통해", list[0].via === "SHOP" && list[0].shopName === seller.shopName && list[0].pagePath === "/products/abc");
  ok("본사이트 문의 → 본사이트", list[1].via === "MAIN" && list[1].shopName === null);
  ok("가짜 셀러 이름은 남지 않음", list[2].via === "MAIN" && list[2].shopName === null);
  ok("기존 항목(이름·이메일·내용·상태)은 그대로", list.every((i: any) => i.name === "김구매" && i.status === "pending" && i.reply === null));
  ok("실제 문의 파일 위치에는 아무것도 안 생김", !fs.existsSync(path.join(prevCwd, "data", "inquiries.json")) || fs.statSync(path.join(prevCwd, "data", "inquiries.json")).mtimeMs < Date.now() - 60_000);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
