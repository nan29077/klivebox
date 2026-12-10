/**
 * 같은 방송 배송비 묶음 검사
 *
 *   cd app && npx tsx ../scripts/tests/shipping-bundle.test.ts
 *
 * "같은 사람이 방송 중에 여러 번 주문해도 배송비는 한 번" 이 규칙이다.
 * 앞 주문서는 이미 결제가 끝나 되돌리기 어려우므로,
 * 이번 주문서 청구액에서 빼 주는 방식으로 돌려준다.
 * 돌려줄 돈이 이번 주문서보다 크면 0원까지만 깎고 나머지는 버린다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  planShipping,
  planBundleShipping,
  adjustText,
  type BundledOrder,
} from "../../app/src/lib/quickProductShipping";
import { PRE_SHIP_STATUSES, startOfTodayKST } from "../../app/src/lib/shippingBundle";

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

const it = (price: number, quantity: number, fee = 0, sep = false) =>
  ({ price, quantity, shippingFee: fee, shipSeparately: sep });

/** 앞 주문서 하나를 만든다 — 그 주문서가 실제로 낸 배송비를 함께 기록 */
function prevOrder(items: ReturnType<typeof it>[], threshold?: number | null): BundledOrder {
  const p = planShipping(items, { freeShippingThreshold: threshold ?? null });
  return { items, shippingFee: p.shippingFee, shippingAdjust: 0 };
}

function main() {
  console.log("\n── 앞 주문서가 없으면 지금까지와 같다 ────────────");

  {
    const p = planBundleShipping([it(10000, 1, 3000)], [], {});
    eq("배송비 그대로", p.shippingFee, 3000);
    eq("조정 없음", p.shippingAdjust, 0);
    eq("총액", p.total, 13000);
    ok("묶이지 않았다", !p.bundled);
  }
  {
    const solo = planShipping([it(10000, 1, 3000), it(5000, 1, 2500)], {});
    const bundle = planBundleShipping([it(10000, 1, 3000), it(5000, 1, 2500)], [], {});
    eq("단독 계산과 결과가 같다", bundle.total, solo.total);
    eq("배송비도 같다", bundle.shippingFee, solo.shippingFee);
  }

  console.log("\n── 두 번째 주문서는 배송비를 다시 내지 않는다 ────");

  {
    // 앞: 상품 10,000 + 배송비 3,000 = 13,000
    const prev = [prevOrder([it(10000, 1, 3000)])];
    eq("앞 주문서가 낸 배송비", prev[0].shippingFee, 3000);

    // 이번: 상품 5,000 (배송비 2,500 짜리 상품)
    const p = planBundleShipping([it(5000, 1, 2500)], prev, {});
    eq("묶음 전체 배송비는 비싼 것 한 번", p.bundleShippingFee, 3000);
    eq("이미 낸 배송비", p.alreadyPaid, 3000);
    eq("이번엔 배송비 0", p.shippingFee, 0);
    eq("깎아 줄 것도 없다", p.shippingAdjust, 0);
    eq("총액은 상품금액만", p.total, 5000);
    ok("묶였다", p.bundled);
  }
  {
    // 이번 상품의 배송비가 더 비싸면 그 차액만 더 받는다
    const prev = [prevOrder([it(10000, 1, 2500)])];
    const p = planBundleShipping([it(5000, 1, 4000)], prev, {});
    eq("묶음 배송비 = 4,000", p.bundleShippingFee, 4000);
    eq("이미 낸 2,500", p.alreadyPaid, 2500);
    eq("차액 1,500 만 더 받는다", p.shippingFee, 1500);
    eq("총액", p.total, 6500);
  }

  console.log("\n── 무료 조건을 나중에 채운 경우 ─────────────────");

  {
    // 무료 기준 30,000 / 앞: 28,000 + 배송비 3,000 결제 완료
    const TH = 30000;
    const prev = [prevOrder([it(28000, 1, 3000)], TH)];
    eq("앞 주문서는 배송비를 냈다", prev[0].shippingFee, 3000);

    // 이번: 2,000 → 합쳐서 30,000 → 무료 조건 충족
    const p = planBundleShipping([it(2000, 1, 0)], prev, { freeShippingThreshold: TH });
    ok("묶음 기준 무료 적용", p.freeApplied);
    eq("묶음이 내야 할 배송비 0", p.bundleShippingFee, 0);
    eq("이미 낸 3,000", p.alreadyPaid, 3000);
    eq("이번 배송비 0", p.shippingFee, 0);
    eq("2,000 까지만 깎는다", p.shippingAdjust, 2000);
    eq("총액 0원", p.total, 0);
    eq("남는 1,000 은 버린다", p.discarded, 1000);
    ok("안내 문구가 나온다", (adjustText(p) ?? "").includes("2,000"));
  }
  {
    // 이번 주문서가 충분히 크면 3,000 전부 돌려준다
    const TH = 30000;
    const prev = [prevOrder([it(20000, 1, 3000)], TH)];
    const p = planBundleShipping([it(10000, 1, 0)], prev, { freeShippingThreshold: TH });
    ok("무료 적용", p.freeApplied);
    eq("3,000 전부 돌려준다", p.shippingAdjust, 3000);
    eq("버리는 금액 없음", p.discarded, 0);
    eq("총액 = 10,000 - 3,000", p.total, 7000);
  }
  {
    // 무료 조건을 아직 못 채웠으면 돌려주지 않는다
    const TH = 50000;
    const prev = [prevOrder([it(10000, 1, 3000)], TH)];
    const p = planBundleShipping([it(5000, 1, 0)], prev, { freeShippingThreshold: TH });
    ok("무료 아님", !p.freeApplied);
    eq("깎지 않는다", p.shippingAdjust, 0);
    eq("배송비도 더 받지 않는다", p.shippingFee, 0);
    eq("총액은 상품금액", p.total, 5000);
  }

  console.log("\n── 따로 보냄은 묶이지 않는다 ────────────────────");

  {
    const prev = [prevOrder([it(10000, 1, 5000, true)])];
    const p = planBundleShipping([it(10000, 1, 5000, true)], prev, {});
    eq("앞 주문서 배송비 5,000", prev[0].shippingFee, 5000);
    eq("묶음 배송비는 5,000 + 5,000", p.bundleShippingFee, 10000);
    eq("이번에도 5,000 을 받는다", p.shippingFee, 5000);
    eq("깎지 않는다", p.shippingAdjust, 0);
  }
  {
    // 무료 조건을 채워도 '따로 보냄' 은 그대로
    const TH = 10000;
    const prev = [prevOrder([it(10000, 1, 5000, true)], TH)];
    const p = planBundleShipping([it(10000, 1, 5000, true)], prev, { freeShippingThreshold: TH });
    eq("따로 보냄 배송비는 무료가 안 된다", p.shippingFee, 5000);
    eq("깎지 않는다", p.shippingAdjust, 0);
  }

  console.log("\n── 세 번째 주문서 ──────────────────────────────");

  {
    const TH = 30000;
    // 1번: 10,000 + 배송비 3,000
    const o1 = prevOrder([it(10000, 1, 3000)], TH);
    // 2번: 5,000 — 묶음 배송비 3,000, 이미 3,000 냈으니 추가 0
    const p2 = planBundleShipping([it(5000, 1, 2000)], [o1], { freeShippingThreshold: TH });
    eq("2번은 배송비 없음", p2.shippingFee, 0);
    const o2: BundledOrder = {
      items: [it(5000, 1, 2000)],
      shippingFee: p2.shippingFee,
      shippingAdjust: p2.shippingAdjust,
    };
    // 3번: 15,000 → 합쳐서 30,000 → 무료
    const p3 = planBundleShipping([it(15000, 1, 0)], [o1, o2], { freeShippingThreshold: TH });
    ok("3번에서 무료 조건 충족", p3.freeApplied);
    eq("이미 낸 배송비는 3,000 뿐", p3.alreadyPaid, 3000);
    eq("3,000 을 돌려준다", p3.shippingAdjust, 3000);
    eq("총액 = 15,000 - 3,000", p3.total, 12000);

    // 구매자가 실제로 낸 총액이 무료배송과 같아야 한다
    const paid = 13000 + 5000 + p3.total;
    eq("낸 돈 합계 = 상품금액 합계 (배송비 0)", paid, 30000);
  }

  console.log("\n── 이미 깎아 준 주문서는 다시 세지 않는다 ────────");

  {
    const TH = 30000;
    const o1 = prevOrder([it(28000, 1, 3000)], TH);
    // 2번에서 이미 2,000 을 깎아 줬다 (앞 예시와 같은 상황)
    const o2: BundledOrder = { items: [it(2000, 1, 0)], shippingFee: 0, shippingAdjust: 2000 };
    // 3번
    const p3 = planBundleShipping([it(5000, 1, 0)], [o1, o2], { freeShippingThreshold: TH });
    eq("이미 낸 배송비 = 3,000 - 2,000 = 1,000", p3.alreadyPaid, 1000);
    eq("남은 1,000 만 돌려준다", p3.shippingAdjust, 1000);
    eq("총액", p3.total, 4000);
    // 전체적으로 배송비를 한 푼도 안 낸 셈이 되어야 한다
    const paid = 31000 + 0 + p3.total;
    eq("낸 돈 합계 = 상품금액 합계", paid, 35000);
  }

  console.log("\n── 이상한 값에도 버틴다 ────────────────────────");

  ok("previous 가 배열이 아니어도 죽지 않는다",
    planBundleShipping([it(1000, 1)], null as any, {}).total === 1000);
  ok("items 가 배열이 아니어도 죽지 않는다",
    planBundleShipping(null as any, [], {}).total === 0);
  {
    const p = planBundleShipping([it(1000, 1)], [{ items: [], shippingFee: null, shippingAdjust: null }], {});
    ok("앞 주문서 값이 비어 있어도 계산된다", p.total === 1000);
    eq("이미 낸 배송비 0", p.alreadyPaid, 0);
  }
  {
    // 깎아 준 금액이 배송비보다 큰 이상한 기록이 있어도 음수로 새지 않는다
    const p = planBundleShipping([it(1000, 1)], [{ items: [], shippingFee: 1000, shippingAdjust: 9999 }], {});
    ok("이미 낸 배송비가 음수가 되지 않는다", p.alreadyPaid >= 0);
  }

  console.log("\n── 묶음 조건 ───────────────────────────────────");

  ok("발송 전 상태 목록에 결제대기가 있다", PRE_SHIP_STATUSES.includes("AWAITING_PAYMENT" as any));
  ok("발송 전 상태 목록에 배송준비중이 있다", PRE_SHIP_STATUSES.includes("PREPARING" as any));
  ok("배송중은 발송 전이 아니다", !PRE_SHIP_STATUSES.includes("SHIPPING" as any));
  ok("배송완료도 발송 전이 아니다", !PRE_SHIP_STATUSES.includes("DELIVERED" as any));

  {
    // 한국시간 자정 계산 — 9월 5일 오전 8시(KST)의 오늘 0시는 9월 4일 15시(UTC)
    const kstMorning = new Date("2026-09-04T23:00:00.000Z"); // KST 09-05 08:00
    const start = startOfTodayKST(kstMorning);
    eq("한국시간 오늘 0시", start.toISOString(), "2026-09-04T15:00:00.000Z");
    ok("기준 시각보다 앞선다", start.getTime() < kstMorning.getTime());
  }

  console.log("\n── 배선 확인 ───────────────────────────────────");

  ok("묶음 조회 파일이 있다", exists("src/lib/shippingBundle.ts"));
  const bundleSrc = read("src/lib/shippingBundle.ts");
  ok("같은 구매자만 본다", bundleSrc.includes("buyerUserId: q.buyerUserId"));
  ok("같은 셀러만 본다", bundleSrc.includes("sellerId: q.sellerId"));
  ok("오늘 것만 본다", bundleSrc.includes("createdAt: { gte: startOfTodayKST"));
  ok("방송이 있으면 그 방송 건만 본다", bundleSrc.includes("q.liveStreamId ? { liveStreamId: q.liveStreamId } : {}"));
  ok("대기 주문서는 묶지 않는다", bundleSrc.includes("isWaiting: false"));
  ok("취소된 건은 묶지 않는다", bundleSrc.includes('NOT: { cancelStatus: "COMPLETED" }'));
  ok("상태가 비어 있는 옛 주문서도 발송 전으로 본다 (NULL 함정 회피)",
    bundleSrc.includes("{ shippingStatus: null }"));
  ok("간편상품이 담긴 건만 본다", bundleSrc.includes("NOT: { quickProductItems: null }"));

  const api = read("src/app/api/social-orders/route.ts");
  ok("주문 저장에서 묶음을 읽는다", api.includes("loadShippingBundle("));
  ok("묶음 계산을 쓴다", api.includes("planBundleShipping("));
  ok("진행 중인 방송을 찾는다", /status: "LIVE"/.test(api));
  ok("방송을 못 찾아도 넘어간다", /\.catch\(\(\) => null\)/.test(api));
  ok("묶음 조회가 실패해도 주문은 저장된다", /catch\(\(\) => \[\] as BundledOrder\[\]\)/.test(api));
  ok("조정 금액을 저장한다", /shippingAdjust: quickShipping\.shippingAdjust/.test(api));
  ok("방송을 저장한다", /liveStreamId,/.test(api));

  const patch = read("src/app/api/social-orders/[id]/route.ts");
  ok("금액 수정 시 조정액까지 반영한다",
    /data\.productAmount = Math\.max\(0, amount - fee \+ adjust\)/.test(patch));
  ok("총액을 지우면 조정액도 지운다", /data\.shippingAdjust = null/.test(patch));

  const modal = read("src/components/shared/ShopOrderManageModal.tsx");
  ok("주문 관리에 조정 줄이 보인다", modal.includes("이전 주문 배송비 조정"));
  ok("청구 합계가 조정액을 뺀 값이다",
    /quickProductAmount \+ quickShipFee - quickAdjust/.test(modal));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
