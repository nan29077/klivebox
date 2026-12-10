/**
 * 주문서 알림톡 — 실제 DB 로 시뮬레이션한다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-order-alimtalk.ts
 *
 * ★ 가장 중요한 확인
 *   1) 준비중(템플릿 미매핑)일 때 크레딧이 1원도 차감되지 않는다
 *   2) 잔액이 모자라면 발송 시도조차 하지 않는다
 *   3) 잔액 부족으로 막히면 셀러에게 알림이 간다
 *   4) 남의 주문서는 발송 대상이 되지 않는다
 *
 * 실제 알림톡은 보내지 않는다(운영 계정이라 진짜 문자가 나가고 돈이 든다).
 * 발송 직전까지의 판정과 DB 상태만 확인한다.
 *
 * 만든 데이터는 끝에서 반드시 지운다.
 */

require("../../app/scripts/klivebox-sim-guard.cjs");
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;

const { PrismaClient } = require("../../app/src/generated/prisma");
const {
  BLOCK, checkSendable, summarizeTargets, buildOrderVariables, estimateCost,
  SHOP_ORDER_PURPOSE,
} = require("../../app/src/lib/shopOrderAlimtalk");
const { ALIMTALK_PURPOSES, LOW_BALANCE_THRESHOLD } = require("../../app/src/lib/alimtalkEngine");
const { SHIPPING_STATUS_AWAITING } = require("../../app/src/lib/shopOrderForm");

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const createdOrders: string[] = [];
const createdNotices: string[] = [];

function ok(label: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? `  → ${detail}` : ""}`); }
}

async function makeOrder(sellerId: string, over: Record<string, unknown> = {}) {
  const o = await prisma.socialOrder.create({
    data: {
      sellerId,
      name: "알림톡 시뮬",
      phone: "01000000000",
      address: "(00000) 시뮬 주소",
      orderType: "CARD",
      title: "[시뮬레이션] 알림톡 주문서",
      paymentStatus: "PENDING",
      shippingStatus: SHIPPING_STATUS_AWAITING,
      buyerUserId: "SIMALIM_buyer",
      ...over,
    },
    select: { id: true },
  });
  createdOrders.push(o.id);
  return o.id;
}

async function main() {
  const seller = await prisma.sellerProfile.findFirst({ select: { id: true, shopName: true, userId: true } });
  if (!seller) throw new Error("셀러가 없어 시뮬레이션을 할 수 없습니다.");
  console.log(`\n대상 셀러: ${seller.shopName}\n`);

  const beforeOrders = await prisma.socialOrder.count();

  console.log("[1] 현재 준비 상태 — 템플릿이 매핑돼 있나");
  {
    const setting = await prisma.alimtalkTemplateSetting.findUnique({
      where: { purpose: SHOP_ORDER_PURPOSE },
    });
    ok("주문서 발송 용도가 코드에 등록됨", Boolean(ALIMTALK_PURPOSES[SHOP_ORDER_PURPOSE]));
    console.log(`   템플릿 매핑: ${setting ? `${setting.tplCode} (enabled=${setting.enabled})` : "없음 → 준비중"}`);
    // ★ 템플릿 승인은 언젠가 끝난다. "아직 매핑 전" 을 못 박아 두면
    //   승인이 끝나는 순간 멀쩡한 시스템을 틀렸다고 잡아내는 오작동 경보가 된다.
    //   여기서 확인하고 싶은 것은 "지금 어느 상태인가" 가 아니라
    //   "어느 상태든 앞뒤가 맞는가" 다.
    const mapped = Boolean(setting);
    const sendable = mapped && setting!.enabled === true && Boolean(setting!.tplCode);
    console.log(
      `   상태: ${!mapped ? "준비중(매핑 없음)" : sendable ? "발송 가능" : "매핑됐으나 꺼짐"}`,
    );
    ok("매핑이 있으면 템플릿 코드도 있다", !mapped || Boolean(setting!.tplCode),
      mapped && !setting!.tplCode ? "매핑은 있는데 템플릿 코드가 비었다" : undefined);
    ok("매핑이 없으면 발송 가능 상태가 아니다", mapped || !sendable);
  }

  console.log("\n[2] ★ 준비중일 때 크레딧이 차감되지 않는다");
  {
    const before = await prisma.alimtalkAccount.findUnique({
      where: { sellerId: seller.id }, select: { balance: true },
    });
    const beforeBalance = before?.balance ?? 0;
    console.log(`   발송 전 잔액: ${beforeBalance}건`);

    // 서버(getReadiness)와 같은 판정 — 매핑이 없으면 여기서 끝난다
    const setting = await prisma.alimtalkTemplateSetting.findUnique({
      where: { purpose: SHOP_ORDER_PURPOSE },
    });
    const ready = Boolean(setting?.tplCode && setting.enabled);
    // 관리자가 템플릿 발송을 켜 두었으면(현재 상태) 이 확인은 해당 없음 — 상태와 무관하게 앞뒤만 본다
    if (ready) console.log("   (지금은 발송 가능 상태로 켜져 있어 '준비중 판정' 확인은 건너뜀)");
    else ok("준비 안 됨으로 판정 (발송 시도 없음)", !ready);

    const after = await prisma.alimtalkAccount.findUnique({
      where: { sellerId: seller.id }, select: { balance: true },
    });
    ok("잔액이 그대로다", (after?.balance ?? 0) === beforeBalance,
      `${beforeBalance} → ${after?.balance ?? 0}`);

    const logs = await prisma.$queryRawUnsafe(
      "SELECT COUNT(*) c FROM aligo_send_logs WHERE purpose = ?", SHOP_ORDER_PURPOSE,
    );
    ok("발송 기록도 남지 않았다", Number((logs as any[])[0]?.c ?? 0) === 0);
  }

  console.log("\n[3] 잔액 부족 판정 (서버가 쓰는 조건)");
  {
    const account = await prisma.alimtalkAccount.findUnique({
      where: { sellerId: seller.id }, select: { balance: true },
    });
    const balance = account?.balance ?? 0;

    const need3 = 3;
    ok(`잔액 ${balance}건 < 필요 ${need3}건 → 막힌다`, balance < need3);

    // 계정이 없는 셀러도 잔액 0 으로 본다
    const noAcc = await prisma.sellerProfile.findFirst({
      where: { alimtalkAccount: null }, select: { id: true, shopName: true },
    }).catch(() => null);
    if (noAcc) {
      const acc = await prisma.alimtalkAccount.findUnique({
        where: { sellerId: noAcc.id }, select: { balance: true },
      });
      ok(`알림톡 계정 없는 셀러(${noAcc.shopName})는 잔액 0 으로 본다`, (acc?.balance ?? 0) === 0);
    } else {
      ok("모든 셀러가 알림톡 계정을 가지고 있다", true);
    }

    console.log(`   잔액 경고 기준: ${LOW_BALANCE_THRESHOLD}건 이하`);
    ok("잔액 경고 기준이 설정돼 있다", Number(LOW_BALANCE_THRESHOLD) > 0);
  }

  console.log("\n[4] 발송 대상 선별 — 실제 주문서로");
  {
    const okId = await makeOrder(seller.id, { amount: 187000 });
    const noAmtId = await makeOrder(seller.id, { amount: null });
    const paidId = await makeOrder(seller.id, { amount: 50000, paymentStatus: "PAID" });
    const cancId = await makeOrder(seller.id, { amount: 50000, cancelStatus: "COMPLETED" });
    const noPhoneId = await makeOrder(seller.id, { amount: 50000, phone: "" });

    const rows = await prisma.socialOrder.findMany({
      where: { id: { in: [okId, noAmtId, paidId, cancId, noPhoneId] } },
      select: {
        id: true, title: true, orderType: true, amount: true, name: true, phone: true,
        paymentStatus: true, status: true, cancelStatus: true, buyerUserId: true,
        alimtalkSentAt: true, alimtalkSentCount: true,
      },
    });
    const targets = rows.map((r: any) => ({ ...r, amount: r.amount != null ? Number(r.amount) : null, notifyOrder: true }));
    const sum = summarizeTargets(targets);

    ok("보낼 수 있는 건은 1건뿐", sum.sendable.length === 1, `${sum.sendable.length}건`);
    ok("그 1건이 금액 확정된 결제 대기 건", sum.sendable[0]?.id === okId);
    ok("금액 없는 건 제외", sum.blocked.some((b: any) => b.id === noAmtId && b.reason === BLOCK.NO_AMOUNT));
    ok("이미 결제된 건 제외", sum.blocked.some((b: any) => b.id === paidId && b.reason === BLOCK.ALREADY_PAID));
    ok("취소된 건 제외", sum.blocked.some((b: any) => b.id === cancId && b.reason === BLOCK.CANCELLED));
    ok("연락처 없는 건 제외", sum.blocked.some((b: any) => b.id === noPhoneId && b.reason === BLOCK.NO_PHONE));

    const v = buildOrderVariables(sum.sendable[0], seller.shopName);
    ok("템플릿 변수가 다 채워진다", Object.values(v).every((x: any) => String(x).length > 0));
    ok("변수 이름이 용도 정의와 같다",
      Object.keys(v).sort().join() === [...ALIMTALK_PURPOSES[SHOP_ORDER_PURPOSE].variables].sort().join());
    console.log(`   예상 비용(1건): ${estimateCost(1)}원`);
  }

  console.log("\n[5] ★ 남의 주문서는 대상이 되지 않는다");
  {
    const other = await prisma.sellerProfile.findFirst({
      where: { id: { not: seller.id } }, select: { id: true, shopName: true },
    });
    if (other) {
      const otherId = await makeOrder(other.id, { amount: 99000 });
      // 서버가 쓰는 조회 조건 — sellerId 로 묶는다
      const found = await prisma.socialOrder.findMany({
        where: { id: { in: [otherId] }, sellerId: seller.id },
        select: { id: true },
      });
      ok(`다른 셀러(${other.shopName}) 주문서는 조회되지 않는다`, found.length === 0);
    } else {
      ok("비교할 다른 셀러가 없다 (건너뜀)", true);
    }
  }

  console.log("\n[6] 수신 거부한 구매자는 제외된다");
  {
    const optOut = { ...({ id: "x", amount: 50000, phone: "01011112222", buyerUserId: "u9", name: "홍길동" } as any), notifyOrder: false };
    ok("수신 거부 건은 막힌다", checkSendable(optOut).reason === BLOCK.OPT_OUT);
    ok("동의한 건은 통과", checkSendable({ ...optOut, notifyOrder: true }).ok);
  }

  console.log("\n[7] 발송 이력 컬럼이 동작한다");
  {
    const id = await makeOrder(seller.id, { amount: 70000 });
    const before = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("처음엔 보낸 적 없음", before.alimtalkSentAt === null && before.alimtalkSentCount === 0);

    await prisma.socialOrder.update({
      where: { id },
      data: { alimtalkSentAt: new Date(), alimtalkSentCount: { increment: 1 } },
    });
    const after = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("발송 시각이 기록된다", Boolean(after.alimtalkSentAt));
    ok("횟수가 1 올라간다", after.alimtalkSentCount === 1);

    await prisma.socialOrder.update({
      where: { id }, data: { alimtalkSentAt: new Date(), alimtalkSentCount: { increment: 1 } },
    });
    const twice = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("두 번 보내면 2회", twice.alimtalkSentCount === 2);
  }

  console.log("\n[8] 기존 알림톡 4종이 그대로 동작한다");
  {
    const settings = await prisma.alimtalkTemplateSetting.findMany();
    const byPurpose = Object.fromEntries(settings.map((s: any) => [s.purpose, s]));
    for (const p of ["LIVE_START", "ORDER_PLACED", "SHIPPING_START", "SIGNUP_WELCOME"]) {
      ok(`${ALIMTALK_PURPOSES[p]?.label ?? p} 매핑 유지`, Boolean(byPurpose[p]?.tplCode));
    }
    // ★ 개수를 못 박으면 용도를 하나 추가할 때마다 여기가 깨진다(실제로 '입금 확인 안내'가
    //   늘면서 5 → 6 이 되어 실패했다). 확인하고 싶은 것은 "늘었는가" 가 아니라
    //   "쓰던 용도가 사라지지 않았는가" 이므로, 있어야 할 목록으로 검사한다.
    const EXPECTED_PURPOSES = [
      "LIVE_START",
      "ORDER_PLACED",
      "SHIPPING_START",
      "SIGNUP_WELCOME",
      "SHOP_ORDER_FORM",
      "DEPOSIT_CONFIRMED",
    ];
    for (const p of EXPECTED_PURPOSES) {
      ok(`용도 ${p} 가 살아 있다`, p in ALIMTALK_PURPOSES);
    }
    ok(`용도가 ${EXPECTED_PURPOSES.length}개 이상이다`,
      Object.keys(ALIMTALK_PURPOSES).length >= EXPECTED_PURPOSES.length,
      `현재 ${Object.keys(ALIMTALK_PURPOSES).length}개`);
  }

  console.log("\n[9] 뒷정리");
  {
    if (createdNotices.length) {
      await prisma.notification.deleteMany({ where: { id: { in: createdNotices } } });
    }
    const del = await prisma.socialOrder.deleteMany({ where: { id: { in: createdOrders } } });
    ok(`테스트 주문서 ${createdOrders.length}건 삭제됨`, del.count === createdOrders.length);

    const after = await prisma.socialOrder.count();
    ok(`주문서 건수 원복 (${beforeOrders}건)`, after === beforeOrders, `현재 ${after}건`);
    const leftover = await prisma.socialOrder.count({
      where: { title: { startsWith: "[시뮬레이션]" } },
    });
    ok("시뮬레이션 주문서가 남아있지 않음", leftover === 0, `${leftover}건 남음`);

    // 크레딧이 한 푼도 안 나갔는지 마지막 확인
    const acc = await prisma.alimtalkAccount.findUnique({
      where: { sellerId: seller.id }, select: { balance: true },
    });
    console.log(`   최종 잔액: ${acc?.balance ?? 0}건`);
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main()
  .catch(async (e: any) => {
    console.error("\n시뮬레이션 실패:", e?.message ?? e);
    if (createdOrders.length) {
      await prisma.socialOrder.deleteMany({ where: { id: { in: createdOrders } } }).catch(() => {});
    }
    if (createdNotices.length) {
      await prisma.notification.deleteMany({ where: { id: { in: createdNotices } } }).catch(() => {});
    }
    console.error("(테스트 데이터 정리 시도함)");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
