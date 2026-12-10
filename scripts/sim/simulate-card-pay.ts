/**
 * 카드 결제 주문서 — 실제 DB 를 써서 흐름을 시뮬레이션한다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-card-pay.ts
 *
 * 실제 카드 결제는 하지 않는다(운영 PG 라 진짜 돈이 나간다).
 * 대신 결제 전후 상태 전환과 방어 장치가 DB 수준에서 정말 동작하는지 확인한다.
 *
 * 만든 테스트 주문서는 끝에서 반드시 지운다.
 */

import "../../app/scripts/klivebox-sim-guard.cjs";
import { PrismaClient } from "../../app/src/generated/prisma";
import { checkPayGate } from "../../app/src/lib/formPayGuard";
import {
  SHIPPING_STATUS_AWAITING,
  SHIPPING_STATUS_PAID,
  isAutoOnlyShippingStatus,
  shippingStatusLabel,
} from "../../app/src/lib/shopOrderForm";
import {
  ORDER_STATUS_FILTERS,
  canChooseDeliveryStage,
  isPaidOrder,
  matchesOrderStatusFilter,
  orderStatusOf,
} from "../../app/src/lib/shopOrderFilter";

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const created: string[] = [];

function ok(label: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${label}`);
  } else {
    fail++;
    console.log(`  ✗ ${label}${detail ? `  → ${detail}` : ""}`);
  }
}

const BUYER = "SIMTEST_buyer_account";
const OTHER = "SIMTEST_other_account";

async function makeOrder(sellerId: string, over: Record<string, unknown> = {}) {
  const o = await prisma.socialOrder.create({
    data: {
      sellerId,
      name: "시뮬레이션 테스트",
      phone: "01000000000",
      address: "(00000) 테스트 주소",
      orderType: "CARD",
      title: "[시뮬레이션] 테스트 주문건",
      amount: 187000,
      paymentStatus: "PENDING",
      shippingStatus: SHIPPING_STATUS_AWAITING,
      buyerUserId: BUYER,
      payToken: `simtest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ...over,
    },
    select: { id: true },
  });
  created.push(o.id);
  return o.id;
}

async function main() {
  const seller = await prisma.sellerProfile.findFirst({ select: { id: true, shopName: true } });
  if (!seller) throw new Error("셀러가 없어 시뮬레이션을 할 수 없습니다.");
  console.log(`\n대상 셀러: ${seller.shopName}\n`);

  const beforeCount = await prisma.socialOrder.count();

  console.log("[1] 결제 링크 접근 판정 (실제 주문서로)");
  {
    const id = await makeOrder(seller.id);
    const o = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });

    ok("본인은 통과", checkPayGate({
      viewerId: BUYER, ownerId: o.buyerUserId,
      paymentStatus: o.paymentStatus, amount: Number(o.amount), cancelStatus: o.cancelStatus,
    }).ok);

    ok("비로그인은 차단", !checkPayGate({
      viewerId: null, ownerId: o.buyerUserId,
      paymentStatus: o.paymentStatus, amount: Number(o.amount), cancelStatus: o.cancelStatus,
    }).ok);

    ok("다른 계정은 차단", !checkPayGate({
      viewerId: OTHER, ownerId: o.buyerUserId,
      paymentStatus: o.paymentStatus, amount: Number(o.amount), cancelStatus: o.cancelStatus,
    }).ok);
  }

  console.log("\n[2] 결제 완료 처리 (콜백 성공 경로와 같은 쿼리)");
  let paidId = "";
  {
    paidId = await makeOrder(seller.id);
    const r = await prisma.socialOrder.updateMany({
      where: { id: paidId, NOT: { paymentStatus: "PAID" } },
      data: { paymentStatus: "PAID", status: "CONFIRMED", pgTid: "SIMTID001", paidAt: new Date() },
    });
    ok("결제완료로 전환됨", r.count === 1);
    const o = await prisma.socialOrder.findUniqueOrThrow({ where: { id: paidId } });
    ok("paymentStatus = PAID", o.paymentStatus === "PAID", String(o.paymentStatus));
    ok("status = CONFIRMED (셀러 목록에 결제완료로 보임)", o.status === "CONFIRMED");
    ok("결제시각이 기록됨", !!o.paidAt);
    ok("PG 거래번호가 기록됨", o.pgTid === "SIMTID001");
  }

  console.log("\n[3] 중복 콜백 방어 (2026-06 사고 패턴)");
  {
    // 같은 성공 콜백이 한 번 더 온 경우 — 조건 때문에 아무것도 안 바뀌어야 한다
    const again = await prisma.socialOrder.updateMany({
      where: { id: paidId, NOT: { paymentStatus: "PAID" } },
      data: { pgTid: "SHOULD_NOT_APPLY", paidAt: new Date() },
    });
    ok("중복 성공 콜백이 아무것도 바꾸지 못함", again.count === 0);

    const o = await prisma.socialOrder.findUniqueOrThrow({ where: { id: paidId } });
    ok("PG 거래번호가 그대로 유지됨", o.pgTid === "SIMTID001", String(o.pgTid));
    ok("결제완료 상태 유지", o.paymentStatus === "PAID");

    // 실패 콜백(resultCd != 0000)이 뒤늦게 온 경우 — 코드가 먼저 무시하고 나가야 한다
    const { shouldIgnorePaymentCallback } = await import("../../app/src/lib/formPayGuard");
    ok("실패 콜백이 와도 무시 대상으로 판정", shouldIgnorePaymentCallback(o.paymentStatus));
  }

  console.log("\n[4] 결제된 주문서는 결제창을 다시 열 수 없다");
  {
    const o = await prisma.socialOrder.findUniqueOrThrow({ where: { id: paidId } });
    const gate = checkPayGate({
      viewerId: BUYER, ownerId: o.buyerUserId,
      paymentStatus: o.paymentStatus, amount: Number(o.amount), cancelStatus: o.cancelStatus,
    });
    ok("재결제 차단됨", !gate.ok);
    ok("사유가 '이미 결제 완료'", gate.reason === "ALREADY_PAID", String(gate.reason));
  }

  console.log("\n[5] 금액을 바꾸면 결제 링크가 새로 발급된다");
  {
    const id = await makeOrder(seller.id);
    const before = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    const newToken = `simtest_new_${Date.now()}`;
    await prisma.socialOrder.update({
      where: { id },
      data: { amount: 250000, payToken: newToken },
    });
    const after = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("토큰이 바뀜 (옛 링크 무효)", before.payToken !== after.payToken);
    ok("옛 토큰으로는 주문서를 못 찾음",
      (await prisma.socialOrder.findUnique({ where: { payToken: before.payToken! } })) === null);
    ok("새 토큰으로는 찾을 수 있음",
      (await prisma.socialOrder.findUnique({ where: { payToken: newToken } })) !== null);
  }

  console.log("\n[6] 메모는 링크를 바꾸지 않는다");
  {
    const id = await makeOrder(seller.id);
    const before = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    await prisma.socialOrder.update({
      where: { id },
      data: { sellerMemo: "블라우스 2장 + 니트 1장, 사은품 포함" },
    });
    const after = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("토큰이 그대로 (링크 재발송 불필요)", before.payToken === after.payToken);
    ok("메모가 저장됨", after.sellerMemo?.includes("사은품") === true);
    ok("금액은 그대로", Number(after.amount) === Number(before.amount));
  }

  console.log("\n[7] 취소된 주문서는 결제할 수 없다");
  {
    const id = await makeOrder(seller.id, { cancelStatus: "COMPLETED", cancelledAt: new Date() });
    const o = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    const gate = checkPayGate({
      viewerId: BUYER, ownerId: o.buyerUserId,
      paymentStatus: o.paymentStatus, amount: Number(o.amount), cancelStatus: o.cancelStatus,
    });
    ok("취소된 건은 결제 차단", !gate.ok);
    ok("사유가 '취소됨'", gate.reason === "CANCELLED", String(gate.reason));
  }

  console.log("\n[8] 옛 주문서(작성자 기록 없음) 확정 처리");
  {
    const id = await makeOrder(seller.id, { buyerUserId: null });
    const o = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    const gate = checkPayGate({
      viewerId: BUYER, ownerId: o.buyerUserId,
      paymentStatus: o.paymentStatus, amount: Number(o.amount), cancelStatus: o.cancelStatus,
    });
    ok("로그인만 하면 결제 가능", gate.ok);
    ok("작성자 확정이 필요하다고 판정", gate.claim === true);

    const r = await prisma.socialOrder.updateMany({
      where: { id, buyerUserId: null },
      data: { buyerUserId: BUYER },
    });
    ok("작성자가 기록됨", r.count === 1);

    // 확정된 뒤에는 다른 사람이 못 쓴다
    const o2 = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("확정 후 다른 계정은 차단", !checkPayGate({
      viewerId: OTHER, ownerId: o2.buyerUserId,
      paymentStatus: o2.paymentStatus, amount: Number(o2.amount), cancelStatus: o2.cancelStatus,
    }).ok);

    // 두 번째 확정 시도는 아무것도 바꾸지 못한다
    const r2 = await prisma.socialOrder.updateMany({
      where: { id, buyerUserId: null },
      data: { buyerUserId: OTHER },
    });
    ok("확정은 한 번만 — 덮어쓰기 불가", r2.count === 0);
  }

  console.log("\n[9] 결제 완료 → 진행 상태 '결제 완료' 자동 전환");
  {
    // 주문서 API 가 쓰는 것과 같은 조건 (form-result 콜백)
    const AUTO = {
      OR: [
        { shippingStatus: null },
        { shippingStatus: SHIPPING_STATUS_AWAITING },
        { shippingStatus: "PENDING" },
      ],
    };
    const stageOf = async (id: string) =>
      (await prisma.socialOrder.findUniqueOrThrow({ where: { id } })).shippingStatus;

    // (a) 새 주문서는 '결제 대기' 로 시작한다
    const id = await makeOrder(seller.id);
    ok("새 주문서는 결제 대기로 시작", (await stageOf(id)) === SHIPPING_STATUS_AWAITING);

    const auto = await prisma.socialOrder.updateMany({
      where: { id, ...AUTO }, data: { shippingStatus: SHIPPING_STATUS_PAID },
    });
    ok("결제 대기 → 결제 완료로 전환됨", auto.count === 1);
    ok("진행 상태가 PAID", (await stageOf(id)) === SHIPPING_STATUS_PAID);

    // (b) '결제 대기' 가 없던 시절의 옛 값(PENDING·비어있음)도 전환된다
    const legacyId = await makeOrder(seller.id, { shippingStatus: "PENDING" });
    const nullId = await makeOrder(seller.id, { shippingStatus: null });
    const legacy = await prisma.socialOrder.updateMany({
      where: { id: { in: [legacyId, nullId] }, ...AUTO },
      data: { shippingStatus: SHIPPING_STATUS_PAID },
    });
    ok("옛 주문서(PENDING·값없음)도 전환됨", legacy.count === 2);

    // (c) ★ 셀러가 이미 배송중으로 바꿔 둔 주문서는 뒤늦은 콜백이 되돌리지 못한다
    const shippingId = await makeOrder(seller.id, { shippingStatus: "SHIPPING" });
    const guarded = await prisma.socialOrder.updateMany({
      where: { id: shippingId, ...AUTO }, data: { shippingStatus: SHIPPING_STATUS_PAID },
    });
    ok("배송중인 주문서는 되돌아가지 않음", guarded.count === 0);
    ok("진행 상태가 SHIPPING 그대로", (await stageOf(shippingId)) === "SHIPPING");

    // (d) 셀러는 배송 단계부터 직접 바꿀 수 있다
    await prisma.socialOrder.update({ where: { id }, data: { shippingStatus: "PENDING" } });
    ok("셀러가 배송 대기로 변경 가능", (await stageOf(id)) === "PENDING");
    await prisma.socialOrder.update({ where: { id }, data: { shippingStatus: "PREPARING" } });
    ok("셀러가 배송 준비중으로 변경 가능", (await stageOf(id)) === "PREPARING");
  }

  console.log("\n[10] 진행 상태는 손으로 못 바꾼다 · 필터는 한 칸만 맞는다");
  {
    ok("결제 대기는 수동 변경 금지 대상", isAutoOnlyShippingStatus(SHIPPING_STATUS_AWAITING));
    ok("결제 완료는 수동 변경 금지 대상", isAutoOnlyShippingStatus(SHIPPING_STATUS_PAID));
    ok("배송 대기는 셀러가 바꿀 수 있다", !isAutoOnlyShippingStatus("PENDING"));
    ok("배송중도 바꿀 수 있다", !isAutoOnlyShippingStatus("SHIPPING"));
    ok("배송 완료도 바꿀 수 있다", !isAutoOnlyShippingStatus("DELIVERED"));

    ok("카드 탭 라벨은 '결제 대기'", shippingStatusLabel(SHIPPING_STATUS_AWAITING, true) === "결제 대기");
    ok("계좌 탭 라벨은 '입금 대기'", shippingStatusLabel(SHIPPING_STATUS_AWAITING, false) === "입금 대기");
    ok("계좌 탭 완료 라벨은 '입금 완료'", shippingStatusLabel(SHIPPING_STATUS_PAID, false) === "입금 완료");

    // ★ 운영 DB 의 실제 주문서 전부가 '전체' 를 뺀 필터 중 정확히 한 칸에만 속하는지
    const real = await prisma.socialOrder.findMany({
      select: { id: true, shippingStatus: true, paymentStatus: true, status: true, cancelStatus: true },
    });
    const buckets = ORDER_STATUS_FILTERS.filter((f) => f.value !== "ALL");
    let bad = 0;
    const tally: Record<string, number> = {};
    for (const r of real) {
      const hits = buckets.filter((f) => matchesOrderStatusFilter(r as any, f.value));
      if (hits.length !== 1) bad++;
      const st = orderStatusOf(r as any);
      tally[st] = (tally[st] ?? 0) + 1;
    }
    ok(`운영 주문서 ${real.length}건 모두 정확히 한 칸에만 속함`, bad === 0, `어긋난 건 ${bad}건`);
    ok("전체 필터는 모두 통과", real.every((r: any) => matchesOrderStatusFilter(r, "ALL")));
    console.log("   현재 분포: " + Object.entries(tally)
      .map(([k, v]) => `${shippingStatusLabel(k, true) === "결제 대기" && k !== SHIPPING_STATUS_AWAITING ? k : shippingStatusLabel(k, true)} ${v}건`)
      .join(" / "));
  }

  console.log("\n[11] 결제 전 배송 단계 차단 (서버 규칙과 같은 조건)");
  {
    // 서버(/api/social-orders/[id] PATCH)가 쓰는 판정을 그대로 재현한다
    const serverAllowsShippingChange = (o: any) =>
      o.cancelStatus !== "COMPLETED" && (o.paymentStatus === "PAID" || o.status === "CONFIRMED");

    const pendingId = await makeOrder(seller.id);
    const pending = await prisma.socialOrder.findUniqueOrThrow({ where: { id: pendingId } });
    ok("미결제 주문서는 배송 단계 변경이 거부된다", !serverAllowsShippingChange(pending));
    ok("화면 판정도 같다", !canChooseDeliveryStage(pending as any));
    ok("표시는 결제 대기", orderStatusOf(pending as any) === SHIPPING_STATUS_AWAITING);

    // 결제되면 허용
    await prisma.socialOrder.update({
      where: { id: pendingId },
      data: { paymentStatus: "PAID", status: "CONFIRMED", paidAt: new Date(), shippingStatus: SHIPPING_STATUS_PAID },
    });
    const paidRow = await prisma.socialOrder.findUniqueOrThrow({ where: { id: pendingId } });
    ok("결제되면 배송 단계 변경이 허용된다", serverAllowsShippingChange(paidRow));
    ok("화면 판정도 같다", canChooseDeliveryStage(paidRow as any));

    // 취소되면 다시 차단
    const cancelledId = await makeOrder(seller.id, {
      paymentStatus: "PAID", status: "CONFIRMED", cancelStatus: "COMPLETED",
    });
    const cancelledRow = await prisma.socialOrder.findUniqueOrThrow({ where: { id: cancelledId } });
    ok("취소된 주문서는 차단된다", !serverAllowsShippingChange(cancelledRow));
    ok("표시는 취소됨", orderStatusOf(cancelledRow as any) === "CANCELLED");

    // ★ 저장값이 어긋나 있어도 화면은 결제 대기로 보인다 (13건 사고 재현)
    const brokenId = await makeOrder(seller.id, { shippingStatus: "SHIPPING" });
    const broken = await prisma.socialOrder.findUniqueOrThrow({ where: { id: brokenId } });
    ok("미결제인데 '배송중' 으로 저장돼 있어도 결제 대기로 표시",
      orderStatusOf(broken as any) === SHIPPING_STATUS_AWAITING);
    ok("그 상태에서도 배송 단계는 못 고른다", !canChooseDeliveryStage(broken as any));
  }

  console.log("\n[12] 금액 변경 차단 · 일괄 입력 대상 선별");
  {
    // 서버(PATCH amount / payment-link)가 쓰는 판정
    const serverAllowsAmountChange = (o: any) =>
      o.cancelStatus !== "COMPLETED" && o.paymentStatus !== "PAID" && o.status !== "CONFIRMED";

    const openId = await makeOrder(seller.id);
    const open = await prisma.socialOrder.findUniqueOrThrow({ where: { id: openId } });
    ok("결제 대기 건은 금액을 넣을 수 있다", serverAllowsAmountChange(open));

    const paidId = await makeOrder(seller.id, { paymentStatus: "PAID", status: "CONFIRMED" });
    const paidRow = await prisma.socialOrder.findUniqueOrThrow({ where: { id: paidId } });
    ok("결제 끝난 건은 금액 변경 거부 (정산 보호)", !serverAllowsAmountChange(paidRow));

    const cancId = await makeOrder(seller.id, { cancelStatus: "COMPLETED" });
    const cancRow = await prisma.socialOrder.findUniqueOrThrow({ where: { id: cancId } });
    ok("취소된 건도 금액 변경 거부", !serverAllowsAmountChange(cancRow));

    // 일괄 입력 화면이 고르는 대상 = 결제 대기 건만
    const sample = [open, paidRow, cancRow];
    const editable = sample.filter((o: any) => orderStatusOf(o) === SHIPPING_STATUS_AWAITING);
    ok("일괄 입력 대상은 결제 대기 1건뿐", editable.length === 1);
    ok("그 1건이 결제 대기 건", editable[0].id === openId);
    ok("일괄 입력 대상은 전부 금액 변경이 허용된다",
      editable.every((o: any) => serverAllowsAmountChange(o)));
    ok("일괄 입력 대상에 결제 완료 건이 없다", !editable.some((o: any) => isPaidOrder(o)));
  }

  console.log("\n[13] 운영 데이터 전수 점검");
  {
    const real = await prisma.socialOrder.findMany({
      select: { id: true, shippingStatus: true, paymentStatus: true, status: true, cancelStatus: true },
    });
    const buckets = ORDER_STATUS_FILTERS.filter((f) => f.value !== "ALL");

    let multi = 0;
    let ghostDelivery = 0;
    const tally: Record<string, number> = {};
    for (const r of real) {
      const hits = buckets.filter((f) => matchesOrderStatusFilter(r as any, f.value));
      if (hits.length !== 1) multi++;
      const st = orderStatusOf(r as any);
      tally[st] = (tally[st] ?? 0) + 1;
      // 미결제인데 배송 단계로 보이는 건이 있으면 안 된다
      if (!isPaidOrder(r as any) && ["PENDING", "PREPARING", "SHIPPING", "DELIVERED", "PAID"].includes(st)) {
        ghostDelivery++;
      }
    }
    ok(`운영 주문서 ${real.length}건이 정확히 한 칸에만 속함`, multi === 0, `어긋난 건 ${multi}건`);
    ok("★ 미결제인데 배송 단계로 보이는 건이 하나도 없음", ghostDelivery === 0, `${ghostDelivery}건`);
    ok("배송 단계 선택 권한이 결제 여부와 일치",
      real.every((r: any) => canChooseDeliveryStage(r) === (isPaidOrder(r) && r.cancelStatus !== "COMPLETED")));
    console.log("   분포: " + Object.entries(tally)
      .map(([k, v]) => `${k === "CANCELLED" ? "취소됨" : shippingStatusLabel(k, true)} ${v}건`).join(" / "));
  }

  console.log("\n[14] 뒷정리");
  {
    const del = await prisma.socialOrder.deleteMany({ where: { id: { in: created } } });
    ok(`테스트 주문서 ${created.length}건 삭제됨`, del.count === created.length);
    const afterCount = await prisma.socialOrder.count();
    ok(`주문서 건수 원복 (${beforeCount}건)`, afterCount === beforeCount,
       `현재 ${afterCount}건`);
    const leftover = await prisma.socialOrder.count({
      where: { title: { startsWith: "[시뮬레이션]" } },
    });
    ok("시뮬레이션 주문서가 남아있지 않음", leftover === 0, `${leftover}건 남음`);
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main()
  .catch(async (e) => {
    console.error("\n시뮬레이션 실패:", e?.message ?? e);
    // 실패해도 만든 데이터는 반드시 치운다
    if (created.length) {
      await prisma.socialOrder.deleteMany({ where: { id: { in: created } } }).catch(() => {});
      console.error(`(테스트 주문서 ${created.length}건 정리 시도함)`);
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
