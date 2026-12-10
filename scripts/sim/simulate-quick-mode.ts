/**
 * 셀러 설정 → 구매자 주문서 — 운영 데이터로 실제 라우트를 돌려본다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-quick-mode.ts
 *
 * 읽기만 한다.
 *
 * 셀러가 '간편 상품 선택' 으로 바꿨는데 구매자에게는 '상품명 직접 입력' 이 뜬 일이 있었다.
 * 원인은 간편 상품 셀러만 세션 확인을 거치는데 그게 실패하면 조회가 통째로 500 이 되고,
 * 구매자 화면이 그 실패를 조용히 '직접 입력' 으로 바꿔 보여준 것이었다.
 * 그래서 여기서는 '설정값과 응답이 같은가' 를 셀러 전원에 대해 확인한다.
 */

import "../../app/scripts/klivebox-sim-guard.cjs";
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");
import { normalizeProductInputMode } from "../../app/src/lib/quickProduct";

const prisma: any = new PrismaClient();
let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d?: string) => {
  if (c) pass++; else { fail++; console.log(`  ✗ ${l}${d ? `\n      ${d}` : ""}`); }
};

const LABEL: Record<string, string> = {
  NONE: "상품명 미입력", TEXT: "상품명 직접 입력", QUICK: "간편 상품 선택",
};

async function main() {
  const route = await import("../../app/src/app/api/seller/quick-products/route");
  ok("조회 라우트를 불러왔다", typeof route.GET === "function");

  const sellers = await prisma.sellerProfile.findMany({
    select: { id: true, shopName: true, slug: true, productInputMode: true },
    orderBy: { createdAt: "asc" },
  });
  console.log(`\n── 셀러 ${sellers.length}명 전원 확인 ──────────────`);

  const call = async (sellerId: string, orderType?: string) => {
    const q = orderType ? `&orderType=${orderType}` : "";
    const url = `http://localhost/api/seller/quick-products?sellerId=${sellerId}${q}`;
    const res = await route.GET(new Request(url));
    return { status: res.status, body: await res.json() };
  };

  let mismatched = 0;
  for (const s of sellers) {
    const expected = normalizeProductInputMode(s.productInputMode);
    const { status, body } = await call(s.id);
    const got = status === 200 ? body.mode : `HTTP ${status}`;
    if (status !== 200 || got !== expected) {
      mismatched++;
      console.log(`      · ${s.shopName} (${s.slug}) — 설정 ${expected} / 응답 ${got}`);
    }
  }
  ok(`${sellers.length}명 모두 설정값 그대로 내려온다`, mismatched === 0, `${mismatched}명 불일치`);

  console.log("\n── 방식별로 무엇이 나가는지 ─────────────────");

  for (const mode of ["NONE", "TEXT", "QUICK"]) {
    const s = sellers.find((x: any) => normalizeProductInputMode(x.productInputMode) === mode);
    if (!s) { ok(`${LABEL[mode]} 셀러가 없어 건너뜀`, true); continue; }
    const { status, body } = await call(s.id);
    ok(`${LABEL[mode]} — 응답 200`, status === 200);
    ok(`${LABEL[mode]} — 설정값 일치 (${s.shopName})`, body.mode === mode, JSON.stringify(body.mode));
    if (mode === "QUICK") {
      ok("간편 상품 — 상품 목록이 함께 온다", Array.isArray(body.products) && body.products.length > 0,
        `${(body.products || []).length}건`);
      const p = body.products[0];
      for (const f of ["id", "name", "price", "orderType", "useStock"]) {
        ok(`간편 상품 — ${f} 가 있다`, p && f in p);
      }
      ok("재고를 안 쓰는 상품은 stock 이 null", body.products.every((x: any) => x.useStock || x.stock === null));
      console.log(`      상품: ${body.products.map((x: any) => `${x.name}(${x.price}원)`).join(", ")}`);
    } else {
      ok(`${LABEL[mode]} — 상품 목록은 비어 있다`, (body.products || []).length === 0);
    }
  }

  console.log("\n── 주문서 종류별로 걸러지는가 ───────────────");

  const quick = sellers.find((x: any) => normalizeProductInputMode(x.productInputMode) === "QUICK");
  if (quick) {
    const acc = await call(quick.id, "ACCOUNT");
    const card = await call(quick.id, "CARD");
    ok("계좌입금 주문서 — 200", acc.status === 200 && acc.body.mode === "QUICK");
    ok("카드결제 주문서 — 200", card.status === 200 && card.body.mode === "QUICK");
    console.log(`      계좌 ${(acc.body.products || []).length}건 / 카드 ${(card.body.products || []).length}건`);
    ok("어느 쪽이든 설정값은 같다", acc.body.mode === card.body.mode);
  } else {
    ok("간편 상품 셀러가 없어 건너뜀", true);
  }

  console.log("\n── 없는 셀러 ────────────────────────────────");
  const nf = await call("이런셀러는없다");
  ok("없는 셀러는 404", nf.status === 404);
  ok("설정값을 지어내지 않는다", nf.body.mode === undefined);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
