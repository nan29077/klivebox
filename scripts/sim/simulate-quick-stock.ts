/**
 * 간편상품 재고 선점 — 운영 데이터로 실제 함수를 돌려본다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-quick-stock.ts
 *
 * ★ 아무것도 저장하지 않는다.
 *   실제 선점 함수(reserveQuickStockInTx)를 운영 트랜잭션 안에서 부른 뒤
 *   일부러 예외를 던져 통째로 되돌린다. 마지막에 재고가 처음과 같은지 확인한다.
 *
 * 확인하는 것
 *   1) 재고가 넉넉하면 선점이 통과한다
 *   2) 모자라면 모자란 상품을 '전부' 알려준다 (팝업이 한 번만 뜨게 하는 핵심)
 *   3) 재고를 안 쓰는 상품(useStock=false)은 막지 않는다
 *   4) 되돌린 뒤 재고가 하나도 변하지 않았다
 */

import "../../app/scripts/klivebox-sim-guard.cjs";
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");
import {
  reserveQuickStockInTx,
  QuickStockShortageError,
  toQuickStockOps,
} from "../../app/src/lib/quickProductStock";
import { planSoldOut } from "../../app/src/lib/quickProductSoldOut";

const prisma: any = new PrismaClient();
let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d?: string) => {
  if (c) pass++; else { fail++; console.log(`  ✗ ${l}${d ? `\n      ${d}` : ""}`); }
};

/** 트랜잭션 안에서 돌리고 반드시 되돌린다 */
async function inRollback<T>(fn: (tx: any) => Promise<T>): Promise<T | Error> {
  const SENTINEL = "__ROLLBACK__";
  let out: T | Error = new Error("실행되지 않음");
  try {
    await prisma.$transaction(async (tx: any) => {
      try {
        out = await fn(tx);
      } catch (e: any) {
        out = e;
      }
      throw new Error(SENTINEL); // ← 항상 되돌린다
    });
  } catch (e: any) {
    if (e?.message !== SENTINEL) throw e;
  }
  return out;
}

async function main() {
  const products = await prisma.sellerQuickProduct.findMany({
    select: { id: true, name: true, useStock: true, stock: true },
  });
  const sellerUserId = (await prisma.sellerProfile.findFirst({ select: { userId: true } }))?.userId;
  console.log(`\n── 운영 간편상품 ${products.length}건 · 셀러 ${sellerUserId ? "확인" : "없음"} ──`);
  ok("셀러를 찾았다", !!sellerUserId);
  if (!sellerUserId) return;

  const beforeCount = products.length;
  const beforeStock = new Map(products.map((p: any) => [p.id, p.stock]));

  /**
   * 되돌려지는 트랜잭션 안에서 시험용 상품을 만들어 모든 갈래를 확인한다.
   * 운영 상품이 2건뿐이라 실제 데이터만으로는 '두 개가 동시에 모자란' 경우를 만들 수 없다.
   * 만든 것도 선점한 것도 전부 함께 되돌아간다.
   */
  const make = async (tx: any, name: string, useStock: boolean, stock: number) =>
    tx.sellerQuickProduct.create({
      data: { sellerId: sellerUserId, name, price: 1000, useStock, stock, isActive: true },
      select: { id: true, name: true },
    });

  console.log("\n── (1) 재고가 넉넉하면 통과 ─────────────────");
  const r1 = await inRollback(async (tx) => {
    const a = await make(tx, "[검사] 여유상품", true, 10);
    await reserveQuickStockInTx(tx, toQuickStockOps([{ id: a.id, name: a.name, quantity: 3 }]));
    const after = await tx.sellerQuickProduct.findUnique({ where: { id: a.id }, select: { stock: true } });
    return after.stock;
  });
  ok("선점이 통과한다", !(r1 instanceof Error), String((r1 as any)?.message ?? ""));
  ok("재고 10에서 3을 빼 7이 된다", r1 === 7, `실제 ${String(r1)}`);

  console.log("\n── (2) 마지막 하나까지는 살 수 있다 ─────────");
  const r2 = await inRollback(async (tx) => {
    const a = await make(tx, "[검사] 딱맞는상품", true, 2);
    await reserveQuickStockInTx(tx, toQuickStockOps([{ id: a.id, name: a.name, quantity: 2 }]));
    const after = await tx.sellerQuickProduct.findUnique({ where: { id: a.id }, select: { stock: true } });
    return after.stock;
  });
  ok("재고와 같은 수량은 통과", !(r2 instanceof Error));
  ok("남은 재고가 0", r2 === 0, `실제 ${String(r2)}`);

  console.log("\n── (3) 하나만 넘겨도 막힌다 ─────────────────");
  const r3 = await inRollback(async (tx) => {
    const a = await make(tx, "[검사] 부족상품", true, 2);
    await reserveQuickStockInTx(tx, toQuickStockOps([{ id: a.id, name: a.name, quantity: 3 }]));
  });
  ok("재고보다 1개만 많아도 막힌다", r3 instanceof QuickStockShortageError);

  console.log("\n── (4) 모자란 것을 '전부' 알려주는가 ────────");
  const r4 = await inRollback(async (tx) => {
    const a = await make(tx, "[검사] 품절A", true, 0);
    const b = await make(tx, "[검사] 여유B", true, 5);
    const c = await make(tx, "[검사] 품절C", true, 1);
    await reserveQuickStockInTx(tx, toQuickStockOps([
      { id: a.id, name: a.name, quantity: 1 },
      { id: b.id, name: b.name, quantity: 1 },
      { id: c.id, name: c.name, quantity: 9 },
    ]));
    return { a, b, c };
  });
  ok("부족하면 예외가 난다", r4 instanceof QuickStockShortageError);
  if (r4 instanceof QuickStockShortageError) {
    ok("모자란 2개를 모두 알려준다", r4.shortages.length === 2,
      `알려준 것: ${r4.shortages.map((s) => s.name).join(", ")}`);
    ok("품절A 가 포함", r4.shortages.some((s) => s.name === "[검사] 품절A"));
    ok("품절C 가 포함", r4.shortages.some((s) => s.name === "[검사] 품절C"));
    ok("여유B 는 빠진다", !r4.shortages.some((s) => s.name === "[검사] 여유B"));
    ok("id 가 담겨 있다", r4.shortages.every((s) => !!s.id));
    ok("옛 화면용 단일 상품명도 있다", r4.productName === "[검사] 품절A");

    // 화면이 이 목록으로 갈림길을 다시 판단한다
    const ids = new Set(r4.shortages.map((s) => s.id));
    const items = r4.shortages.map((s) => ({ id: s.id, name: s.name, price: 1000, quantity: 1 }));
    ok("전부 품절이면 대기 갈림길", planSoldOut(items as any, (id) => ids.has(id)).kind === "all");
  }

  console.log("\n── (5) 재고를 안 쓰는 상품은 막지 않는다 ────");
  const r5 = await inRollback(async (tx) => {
    const a = await make(tx, "[검사] 무제한상품", false, 0);
    await reserveQuickStockInTx(tx, toQuickStockOps([{ id: a.id, name: a.name, quantity: 9999 }]));
    const after = await tx.sellerQuickProduct.findUnique({ where: { id: a.id }, select: { stock: true } });
    return after.stock;
  });
  ok("수량 제한 없이 통과", !(r5 instanceof Error));
  ok("재고는 건드리지 않는다", r5 === 0, `실제 ${String(r5)}`);

  console.log("\n── (6) 운영 상품으로도 한 번 ────────────────");
  const real = products.find((p: any) => p.useStock);
  if (real) {
    const r6 = await inRollback((tx) =>
      reserveQuickStockInTx(tx, toQuickStockOps([
        { id: real.id, name: real.name, quantity: (real.stock ?? 0) + 1 },
      ])),
    );
    ok(`운영 상품 "${real.name}" (재고 ${real.stock}) — 초과 요청은 막힌다`,
      r6 instanceof QuickStockShortageError);
  } else {
    ok("재고관리 운영 상품이 없어 건너뜀", true);
  }

  console.log("\n── (7) 아무것도 남지 않았는가 ───────────────");
  const after = await prisma.sellerQuickProduct.findMany({ select: { id: true, name: true, stock: true } });
  ok("시험용 상품이 하나도 남지 않았다",
    after.length === beforeCount && !after.some((p: any) => p.name.startsWith("[검사]")),
    `상품 ${beforeCount} → ${after.length}`);
  const changed = after.filter((p: any) => beforeStock.get(p.id) !== p.stock);
  ok("운영 재고가 하나도 변하지 않았다", changed.length === 0,
    changed.map((p: any) => `${p.name}: ${beforeStock.get(p.id)} → ${p.stock}`).join(", "));
  console.log(`  주문서 ${await prisma.socialOrder.count()}건 (이 검사는 주문서를 만들지 않는다)`);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
