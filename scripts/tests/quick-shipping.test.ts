/**
 * 간편상품 배송비 · 구매수량 검사
 *
 *   cd app && npx tsx ../scripts/tests/quick-shipping.test.ts
 *
 * 돈이 걸린 계산이라 두 가지를 못 박아 둔다.
 *   1) 배송비 규칙이 정확한가 — 함께 보냄은 가장 비싼 것 한 번, 따로 보냄은 각자,
 *      조건부 무료는 '함께 보냄' 에만 적용.
 *   2) 화면과 서버가 같은 함수를 쓰는가 — 보인 금액과 청구 금액이 어긋나면 안 된다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  planShipping,
  quantityCap,
  clampQuantity,
  cleanShippingFee,
  cleanMaxQty,
  cleanFreeShippingThreshold,
  shippingText,
  freeShippingHint,
  DEFAULT_MAX_QTY,
} from "../../app/src/lib/quickProductShipping";
import { parseQuickProductItems } from "../../app/src/lib/quickProduct";
import { isCardOrder, isAccountOrder } from "../../app/src/lib/shopOrderSettlement";
import { normalizePgProvider, PG_PROVIDER } from "../../app/src/lib/pgProvider";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");
const exists = (p: string) => fs.existsSync(path.join(APP, p));

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, got: unknown, want: unknown) {
  ok(label, got === want, `기대 ${want} / 실제 ${got}`);
}

const item = (price: number, quantity: number, shippingFee = 0, shipSeparately = false) =>
  ({ price, quantity, shippingFee, shipSeparately });

function main() {
  console.log("\n── 배송비 기본 ─────────────────────────────────");

  {
    const p = planShipping([], {});
    eq("빈 주문서 — 상품금액 0", p.productAmount, 0);
    eq("빈 주문서 — 배송비 0", p.shippingFee, 0);
    eq("빈 주문서 — 총액 0", p.total, 0);
  }
  {
    const p = planShipping([item(10000, 1)], {});
    eq("배송비 없는 상품 — 배송비 0", p.shippingFee, 0);
    eq("배송비 없는 상품 — 총액", p.total, 10000);
  }
  {
    const p = planShipping([item(10000, 1, 3000)], {});
    eq("배송비 있는 상품 하나 — 배송비", p.shippingFee, 3000);
    eq("배송비 있는 상품 하나 — 총액", p.total, 13000);
  }
  {
    // 같은 상품 2개를 사도 배송비는 한 번이다 (한 상자에 들어간다)
    const p = planShipping([item(10000, 2, 3000)], {});
    eq("같은 상품 2개 — 상품금액", p.productAmount, 20000);
    eq("같은 상품 2개 — 배송비는 한 번", p.shippingFee, 3000);
  }

  console.log("\n── 함께 보냄 — 가장 비싼 것 한 번 ────────────────");

  {
    const p = planShipping([item(10000, 1, 3000), item(5000, 1, 2500)], {});
    eq("두 상품 — 상품금액", p.productAmount, 15000);
    eq("두 상품 — 배송비는 비싼 쪽 한 번", p.shippingFee, 3000);
    eq("두 상품 — 총액", p.total, 18000);
  }
  {
    const p = planShipping(
      [item(10000, 1, 3000), item(5000, 2, 2500), item(1000, 1, 0)],
      {},
    );
    eq("배송비 없는 상품이 섞여도 비싼 쪽 한 번", p.shippingFee, 3000);
  }

  console.log("\n── 따로 보냄 — 각자 받는다 ──────────────────────");

  {
    const p = planShipping(
      [item(10000, 1, 3000), item(20000, 1, 5000, true)],
      {},
    );
    eq("함께 3,000 + 따로 5,000", p.shippingFee, 8000);
    eq("groupFee", p.groupFee, 3000);
    eq("separateFee", p.separateFee, 5000);
  }
  {
    const p = planShipping(
      [item(10000, 1, 5000, true), item(20000, 1, 4000, true)],
      {},
    );
    eq("따로 보냄 둘 — 합산", p.shippingFee, 9000);
    eq("따로 보냄만 있으면 groupFee 0", p.groupFee, 0);
  }

  console.log("\n── 조건부 무료 ─────────────────────────────────");

  {
    const p = planShipping([item(30000, 1, 3000)], { freeShippingThreshold: 30000 });
    ok("기준액 딱 맞으면 무료", p.freeApplied);
    eq("무료면 배송비 0", p.shippingFee, 0);
    eq("무료여도 상품금액은 그대로", p.productAmount, 30000);
  }
  {
    const p = planShipping([item(29999, 1, 3000)], { freeShippingThreshold: 30000 });
    ok("1원 모자라면 무료 아님", !p.freeApplied);
    eq("배송비 그대로", p.shippingFee, 3000);
    eq("남은 금액 안내", p.remainForFree, 1);
  }
  {
    // ★ 따로 보냄 배송비는 무료 대상이 아니다
    const p = planShipping(
      [item(30000, 1, 3000), item(10000, 1, 5000, true)],
      { freeShippingThreshold: 30000 },
    );
    ok("무료 적용됨", p.freeApplied);
    eq("따로 보냄 배송비는 그대로 남는다", p.shippingFee, 5000);
  }
  {
    const p = planShipping([item(50000, 1, 0)], { freeShippingThreshold: 30000 });
    ok("받을 배송비가 없으면 '무료 적용' 이라 하지 않는다", !p.freeApplied);
    eq("배송비 0", p.shippingFee, 0);
    eq("안내도 없다", p.remainForFree, 0);
  }
  {
    const p = planShipping([item(10000, 1, 3000)], { freeShippingThreshold: 0 });
    ok("기준액 0 은 조건부 무료 없음 (전부 공짜가 되면 안 된다)", !p.freeApplied);
    eq("배송비 그대로", p.shippingFee, 3000);
  }
  {
    const p = planShipping([item(10000, 1, 3000)], { freeShippingThreshold: null });
    ok("기준액 없음", p.threshold === null);
    eq("배송비 그대로", p.shippingFee, 3000);
  }

  console.log("\n── 이상한 값이 들어와도 버틴다 ──────────────────");

  {
    const p = planShipping(
      [
        { price: NaN as any, quantity: 1, shippingFee: 3000 },
        { price: 10000, quantity: -5 as any, shippingFee: 2000 },
        { price: 5000, quantity: 1, shippingFee: -100 as any },
      ],
      {},
    );
    ok("금액이 음수가 되지 않는다", p.productAmount >= 0);
    ok("배송비가 음수가 되지 않는다", p.shippingFee >= 0);
    eq("수량 0 인 줄의 배송비는 세지 않는다", p.shippingFee, 3000);
  }
  ok("배열이 아니어도 죽지 않는다", planShipping(null as any, {}).total === 0);

  console.log("\n── 입력값 정리 ─────────────────────────────────");

  eq("배송비 3000", cleanShippingFee(3000), 3000);
  eq("배송비 0 허용", cleanShippingFee(0), 0);
  eq("배송비 음수 거부", cleanShippingFee(-1), null);
  eq("배송비 문자 거부", cleanShippingFee("삼천원"), null);
  eq("배송비 상한 초과 거부", cleanShippingFee(1_000_000), null);
  eq("최대수량 1", cleanMaxQty(1), 1);
  eq("최대수량 0 거부", cleanMaxQty(0), null);
  eq("최대수량 상한 초과 거부", cleanMaxQty(1000), null);
  eq("기준액 빈값 → null", cleanFreeShippingThreshold(""), null);
  eq("기준액 0 → null", cleanFreeShippingThreshold(0), null);
  eq("기준액 30000", cleanFreeShippingThreshold(30000), 30000);

  console.log("\n── 구매 수량 상한 ──────────────────────────────");

  eq("기본 최대수량은 1", DEFAULT_MAX_QTY, 1);
  eq("지정 없으면 1", quantityCap({}), 1);
  eq("셀러가 3으로 올리면 3", quantityCap({ maxQty: 3 }), 3);
  eq("재고 2면 재고가 이긴다", quantityCap({ maxQty: 5, useStock: true, stock: 2 }), 2);
  eq("재고 10이면 최대수량이 이긴다", quantityCap({ maxQty: 5, useStock: true, stock: 10 }), 5);
  eq("품절이어도 1은 담긴다(대기 신청)", quantityCap({ maxQty: 5, useStock: true, stock: 0 }), 1);
  eq("재고를 안 쓰면 재고를 보지 않는다", quantityCap({ maxQty: 4, useStock: false, stock: 0 }), 4);
  eq("요청 99 → 상한 3", clampQuantity(99, { maxQty: 3 }), 3);
  eq("요청 0 → 1", clampQuantity(0, { maxQty: 3 }), 1);
  eq("요청 음수 → 1", clampQuantity(-5, { maxQty: 3 }), 1);
  eq("요청 문자 → 1", clampQuantity("셋", { maxQty: 3 }), 1);

  console.log("\n── 안내 문구 ───────────────────────────────────");

  eq("배송비 없음", shippingText(planShipping([item(1000, 1)], {})), "배송비 없음");
  eq(
    "무료배송",
    shippingText(planShipping([item(30000, 1, 3000)], { freeShippingThreshold: 30000 })),
    "무료배송",
  );
  eq("금액 표기", shippingText(planShipping([item(1000, 1, 3000)], {})), "3,000원");
  ok(
    "무료까지 남은 금액 안내",
    (freeShippingHint(planShipping([item(27000, 1, 3000)], { freeShippingThreshold: 30000 })) ?? "")
      .includes("3,000원"),
  );
  ok(
    "이미 무료면 안내 없음",
    freeShippingHint(planShipping([item(30000, 1, 3000)], { freeShippingThreshold: 30000 })) === null,
  );

  console.log("\n── 주문 스냅샷에 배송비가 남는가 ────────────────");

  {
    const items = parseQuickProductItems(
      JSON.stringify([
        { id: "a", name: "사과", price: 10000, quantity: 1, shippingFee: 3000 },
        { id: "b", name: "굴", price: 20000, quantity: 1, shippingFee: 5000, shipSeparately: true },
      ]),
    );
    eq("두 줄 읽힘", items.length, 2);
    eq("배송비가 살아 있다", items[0].shippingFee, 3000);
    ok("따로 보냄이 살아 있다", items[1].shipSeparately === true);
    eq("스냅샷으로 다시 계산해도 같다", planShipping(items, {}).shippingFee, 8000);
  }
  {
    // 옛 주문서 — 배송비 정보가 없다
    const items = parseQuickProductItems(
      JSON.stringify([{ id: "a", name: "사과", price: 10000, quantity: 2 }]),
    );
    ok("옛 주문서에 배송비 키가 없다", items[0].shippingFee === undefined);
    eq("옛 주문서는 배송비 0 으로 계산된다", planShipping(items, {}).shippingFee, 0);
    eq("상품금액은 그대로", planShipping(items, {}).productAmount, 20000);
  }

  console.log("\n── 정산 판정은 그대로인가 (건드리면 안 되는 곳) ──");

  ok("CARD 는 정산 대상", isCardOrder("CARD"));
  ok("ACCOUNT 는 정산 제외", isAccountOrder("ACCOUNT"));
  ok("값 없으면 계좌로 본다", isAccountOrder(null));
  ok("PAY 라는 새 유형을 만들지 않았다 — 카드로 안 잡힌다", !isCardOrder("PAY"));

  const settle = read("src/lib/shopOrderSettlement.ts");
  ok("정산 파일에 배송비 개념이 섞이지 않았다", !settle.includes("shippingFee"));
  ok("정산 판정은 여전히 orderType 만 본다", /=== SHOP_ORDER_KIND\.CARD/.test(settle));

  console.log("\n── 결제망 구분 ─────────────────────────────────");

  ok("pgProvider 파일 존재", exists("src/lib/pgProvider.ts"));
  eq("값 없으면 시드페이", normalizePgProvider(null), PG_PROVIDER.SEEDPAY);
  eq("모르는 값도 시드페이", normalizePgProvider("이상한값"), PG_PROVIDER.SEEDPAY);
  eq("헥토", normalizePgProvider("hecto"), PG_PROVIDER.HECTO);
  eq("코엠", normalizePgProvider("COMPAY"), PG_PROVIDER.COMPAY);

  console.log("\n── 화면과 서버가 같은 계산을 쓰는가 ─────────────");

  const picker = read("src/components/shared/QuickProductOrderPicker.tsx");
  const orderApi = read("src/app/api/social-orders/route.ts");
  ok("구매자 화면이 서버와 같은 planBundleShipping 을 쓴다", picker.includes("planBundleShipping("));
  // 서버는 묶음 계산(planBundleShipping)을 쓰고, 그 안에서 planShipping 을 부른다.
  ok("서버가 같은 배송비 계산기를 쓴다",
    orderApi.includes("planBundleShipping(") &&
    read("src/lib/quickProductShipping.ts").includes("planShipping(mine)"));
  ok("구매자 화면이 자체 합산을 하지 않는다", !picker.includes("sumQuickProductItems"));
  ok("서버가 수량 상한을 다시 조인다", orderApi.includes("clampQuantity("));
  ok("서버가 배송비를 DB 에서 읽는다", /shippingFee: true/.test(orderApi));
  ok("서버가 상품금액·배송비를 나눠 저장한다",
    /productAmount: quickShipping\.productAmount/.test(orderApi) &&
    /shippingFee: quickShipping\.shippingFee/.test(orderApi));
  ok("총액은 배송비까지 더한 값으로 저장된다", /amount: quickShipping\.total/.test(orderApi));
  ok("결제 금액도 총액 기준이다", /paymentAmount: payTotal/.test(orderApi));
  ok("결제 시 PG 를 남긴다", /pgProvider: PG_PROVIDER\.SEEDPAY/.test(orderApi));
  ok("즉시결제는 카드 주문서에서만 켜진다", /orderType === ORDER_TYPE\.CARD/.test(orderApi));

  console.log("\n── 셀러 화면 배선 ──────────────────────────────");

  const manager = read("src/components/shared/QuickProductManager.tsx");
  ok("배송비 입력이 있다", manager.includes("배송비"));
  ok("따로 보냄 스위치가 있다", manager.includes("따로 보냄"));
  ok("최대 구매수량 입력이 있다", manager.includes("1인 최대 구매수량"));
  ok("조건부 무료 기준액 입력이 있다", manager.includes("조건부 무료배송 기준 금액"));
  ok("설정을 전용 API 로 저장한다", manager.includes("/api/seller/shipping-settings"));
  ok("등록 시 배송비를 함께 보낸다", /shippingFee: Number\(draft\.shippingFee \|\| 0\)/.test(manager));
  ok("수정 시 배송비를 함께 보낸다", /shippingFee: Number\(editDraft\.shippingFee \|\| 0\)/.test(manager));
  ok("배송 설정 API 파일 존재", exists("src/app/api/seller/shipping-settings/route.ts"));

  const sellerApi = read("src/app/api/seller/quick-products/route.ts");
  ok("셀러 API 가 배송비를 검사한다", sellerApi.includes("cleanShippingFee"));
  ok("셀러 API 가 최대수량을 검사한다", sellerApi.includes("cleanMaxQty"));
  ok("구매자 목록에 배송비를 내려준다", /shippingFee: Number\(r\.shippingFee\) \|\| 0/.test(sellerApi));
  ok("구매자 목록에 무료 기준액을 내려준다", sellerApi.includes("freeShippingThreshold: seller.freeShippingThreshold"));

  console.log("\n── 금액을 고쳐도 내역이 어긋나지 않는가 ─────────");

  const patchApi = read("src/app/api/social-orders/[id]/route.ts");
  // 배송비와 조정액은 실제로 오간 돈이라 그대로 두고 상품금액 쪽을 맞춘다.
  ok("총액을 고치면 상품금액을 다시 맞춘다(조정액 포함)",
    /data\.productAmount = Math\.max\(0, amount - fee \+ adjust\)/.test(patchApi));
  ok("총액을 지우면 내역도 지운다",
    /data\.productAmount = null;[\s\S]{0,80}data\.shippingFee = null;/.test(patchApi));
  ok("결제·입금이 끝난 주문서는 금액을 못 바꾼다(기존 가드 유지)",
    patchApi.includes('existing.paymentStatus === "PAID"'));
  ok("취소된 주문서도 금액을 못 바꾼다(기존 가드 유지)",
    patchApi.includes('existing.cancelStatus === "COMPLETED"'));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
