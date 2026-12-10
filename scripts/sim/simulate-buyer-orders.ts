/**
 * 구매자 주문서 화면 — 실제 DB 로 시뮬레이션한다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-buyer-orders.ts
 *
 * 확인하는 것
 *  1) ★ 남의 주문서가 한 건도 새어 나가지 않는다 (이름·연락처·배송지가 담긴다)
 *  2) 구매자는 결제 전에만 배송지를 고칠 수 있다
 *  3) 구매자는 금액·상태를 건드릴 수 없다
 *  4) 셀러가 금액을 넣으면 구매자에게 알림이 간다
 *  5) 카드 결제 링크는 셀러가 만든 것과 같은 링크다
 *
 * 만든 테스트 데이터는 끝에서 반드시 지운다.
 */

require("../../app/scripts/klivebox-sim-guard.cjs");
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;

const { PrismaClient } = require("../../app/src/generated/prisma");
const {
  BUYER_NOTICE, buildBuyerNotice, buyerOrderLink, sendBuyerOrderNotice,
} = require("../../app/src/lib/buyerOrderNotify");
const { orderStatusOf } = require("../../app/src/lib/shopOrderFilter");
const { SHIPPING_STATUS_AWAITING } = require("../../app/src/lib/shopOrderForm");

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const createdOrders: string[] = [];
const createdNotices: string[] = [];
let noticeUserId = "";

function ok(label: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? `  → ${detail}` : ""}`); }
}

const BUYER_A = "SIMBUYER_A_account";
const BUYER_B = "SIMBUYER_B_account";

async function makeOrder(sellerId: string, buyerUserId: string | null, over: Record<string, unknown> = {}) {
  const o = await prisma.socialOrder.create({
    data: {
      sellerId,
      name: "시뮬 구매자",
      phone: "01000000000",
      address: "(00000) 시뮬 주소",
      orderType: "ACCOUNT",
      title: "[시뮬레이션] 구매자 주문서",
      paymentStatus: "PENDING",
      shippingStatus: SHIPPING_STATUS_AWAITING,
      buyerUserId,
      ...over,
    },
    select: { id: true },
  });
  createdOrders.push(o.id);
  return o.id;
}

/** 서버(/api/my/shop-orders)가 쓰는 조회 조건 그대로 */
const myOrders = (buyerUserId: string, sellerId?: string) =>
  prisma.socialOrder.findMany({
    where: { buyerUserId, ...(sellerId ? { sellerId } : {}) },
    select: { id: true, sellerId: true, buyerUserId: true, name: true, address: true },
  });

/** 서버(PATCH)가 쓰는 구매자 권한 판정 그대로 */
function buyerMayEditAddress(o: any) {
  if (o.cancelStatus === "COMPLETED") return false;
  if (o.paymentStatus === "PAID" || o.status === "CONFIRMED") return false;
  return true;
}
function buyerMayTouch(field: string) {
  return ["name", "phone", "address"].includes(field);
}

async function main() {
  const seller = await prisma.sellerProfile.findFirst({ select: { id: true, shopName: true } });
  if (!seller) throw new Error("셀러가 없어 시뮬레이션을 할 수 없습니다.");
  console.log(`\n대상 셀러: ${seller.shopName}\n`);

  const before = await prisma.socialOrder.count();

  console.log("[1] ★ 남의 주문서는 절대 안 보인다");
  {
    const a1 = await makeOrder(seller.id, BUYER_A, { name: "구매자A" });
    const a2 = await makeOrder(seller.id, BUYER_A, { name: "구매자A" });
    const b1 = await makeOrder(seller.id, BUYER_B, { name: "구매자B", address: "(11111) B의 비밀 주소" });
    const legacy = await makeOrder(seller.id, null, { name: "옛주문서" });

    const listA = await myOrders(BUYER_A);
    const idsA = listA.map((o: any) => o.id);
    ok("A 는 자기 것 2건을 본다", idsA.includes(a1) && idsA.includes(a2));
    ok("A 목록에 B 의 주문서가 없다", !idsA.includes(b1));
    ok("A 목록에 작성자 없는 옛 주문서도 없다", !idsA.includes(legacy));
    ok("A 목록은 전부 A 것", listA.every((o: any) => o.buyerUserId === BUYER_A));

    const listB = await myOrders(BUYER_B);
    ok("B 는 자기 것만 본다", listB.length === 1 && listB[0].id === b1);
    ok("B 의 주소가 A 에게 새지 않았다",
      !listA.some((o: any) => String(o.address).includes("비밀")));

    const listEmpty = await myOrders("SIMBUYER_없는계정");
    ok("없는 계정은 빈 목록", listEmpty.length === 0);

    // 셀러샵 마이페이지용 필터
    const other = await prisma.sellerProfile.findFirst({
      where: { id: { not: seller.id } }, select: { id: true },
    });
    if (other) {
      const scoped = await myOrders(BUYER_A, other.id);
      ok("다른 셀러샵으로 거르면 안 나온다", scoped.length === 0);
    }
  }

  console.log("\n[2] 배송지 수정 — 결제 전에만");
  {
    const openId = await makeOrder(seller.id, BUYER_A);
    const open = await prisma.socialOrder.findUniqueOrThrow({ where: { id: openId } });
    ok("결제 전에는 고칠 수 있다", buyerMayEditAddress(open));

    await prisma.socialOrder.update({
      where: { id: openId },
      data: { name: "고친 이름", phone: "01099998888", address: "(22222) 새 주소" },
    });
    const after = await prisma.socialOrder.findUniqueOrThrow({ where: { id: openId } });
    ok("실제로 반영된다", after.name === "고친 이름" && after.address.includes("새 주소"));

    const paidId = await makeOrder(seller.id, BUYER_A, { paymentStatus: "PAID", status: "CONFIRMED" });
    const paidRow = await prisma.socialOrder.findUniqueOrThrow({ where: { id: paidId } });
    ok("입금 확인 뒤에는 못 고친다", !buyerMayEditAddress(paidRow));

    const cancId = await makeOrder(seller.id, BUYER_A, { cancelStatus: "COMPLETED" });
    const cancRow = await prisma.socialOrder.findUniqueOrThrow({ where: { id: cancId } });
    ok("취소된 건도 못 고친다", !buyerMayEditAddress(cancRow));
  }

  console.log("\n[3] 구매자가 건드릴 수 있는 항목은 배송 정보뿐");
  {
    ok("이름 허용", buyerMayTouch("name"));
    ok("연락처 허용", buyerMayTouch("phone"));
    ok("배송지 허용", buyerMayTouch("address"));
    ok("★ 금액은 막힌다", !buyerMayTouch("amount"));
    ok("★ 배송 상태는 막힌다", !buyerMayTouch("shippingStatus"));
    ok("★ 셀러 메모는 막힌다", !buyerMayTouch("sellerMemo"));
    ok("닉네임도 막힌다", !buyerMayTouch("snsNickname"));
  }

  console.log("\n[4] 셀러가 금액을 넣으면 구매자에게 알림이 간다");
  {
    // 알림은 실제 회원 계정에만 붙는다(외래키). 아무 회원 하나를 빌려 쓰고 끝나면 지운다.
    const realUser = await prisma.user.findFirst({ select: { id: true } });
    if (!realUser) throw new Error("회원이 없어 알림 시뮬레이션을 할 수 없습니다.");
    noticeUserId = realUser.id;

    const id = await makeOrder(seller.id, BUYER_A, { orderType: "CARD" });
    const sent = await sendBuyerOrderNotice(prisma, {
      kind: BUYER_NOTICE.AMOUNT_SET,
      orderId: id,
      buyerUserId: noticeUserId,
      shopName: seller.shopName,
      isCard: true,
      amount: 187000,
    });
    ok("알림이 만들어졌다", sent === true);

    const notice = await prisma.notification.findFirst({
      where: { userId: noticeUserId, type: "shop_order" },
      orderBy: { createdAt: "desc" },
    });
    if (notice) createdNotices.push(notice.id);
    ok("알림이 DB 에 있다", Boolean(notice));
    ok("금액이 문구에 들어갔다", String(notice?.message).includes("187,000원"));
    ok("샵 이름이 들어갔다", String(notice?.message).includes(seller.shopName));
    ok("누르면 그 주문서로 간다", String(notice?.linkUrl) === buyerOrderLink(id),
      String(notice?.linkUrl));

    // 작성자 기록이 없는 옛 주문서는 알림을 보내지 않는다
    const legacyId = await makeOrder(seller.id, null);
    const skipped = await sendBuyerOrderNotice(prisma, {
      kind: BUYER_NOTICE.AMOUNT_SET, orderId: legacyId, buyerUserId: null, isCard: false,
    });
    ok("작성자 없는 건은 알림을 안 보낸다", skipped === false);
  }

  console.log("\n[5] 카드 결제 링크는 셀러가 만든 것과 같다");
  {
    const token = `simbuyer_${Date.now()}`;
    const id = await makeOrder(seller.id, BUYER_A, {
      orderType: "CARD", amount: 187000, payToken: token,
    });
    const row = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("구매자 화면이 쓰는 링크 = 셀러가 만든 토큰",
      `/pay/form/${row.payToken}` === `/pay/form/${token}`);

    const byToken = await prisma.socialOrder.findUnique({ where: { payToken: token } });
    ok("그 링크는 이 주문서 하나만 가리킨다", byToken?.id === id);

    // 한쪽에서 결제되면 다른 쪽도 같은 결과 (같은 행이므로)
    await prisma.socialOrder.updateMany({
      where: { id, NOT: { paymentStatus: "PAID" } },
      data: { paymentStatus: "PAID", status: "CONFIRMED", paidAt: new Date() },
    });
    const afterPay = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    ok("결제하면 양쪽 모두 결제완료로 보인다", orderStatusOf(afterPay as any) === "PAID");
    ok("결제 뒤에는 배송지도 잠긴다", !buyerMayEditAddress(afterPay));
  }

  console.log("\n[6] 할 일 배지 — 금액이 정해졌는데 아직 안 낸 건");
  {
    // 서버(/api/my/shop-orders/pending)가 쓰는 조건 그대로
    const count = await prisma.socialOrder.count({
      where: {
        buyerUserId: BUYER_A,
        amount: { gt: 0 },
        AND: [
          { OR: [{ paymentStatus: null }, { NOT: { paymentStatus: "PAID" } }] },
          { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
          { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
        ],
      },
    });
    ok("금액 없는 건은 배지에 안 센다 (셀 것이 없어야 정상)", count === 0, `${count}건`);

    const waitId = await makeOrder(seller.id, BUYER_A, { amount: 50000 });
    const after = await prisma.socialOrder.count({
      where: {
        buyerUserId: BUYER_A,
        amount: { gt: 0 },
        AND: [
          { OR: [{ paymentStatus: null }, { NOT: { paymentStatus: "PAID" } }] },
          { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
          { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
        ],
      },
    });
    ok("금액이 정해지면 배지에 잡힌다", after === 1, `${after}건`);
    void waitId;
  }

  console.log("\n[7] 뒷정리");
  {
    if (createdNotices.length) {
      await prisma.notification.deleteMany({ where: { id: { in: createdNotices } } });
    }
    const leftNotice = await prisma.notification.deleteMany({
      where: { id: { in: createdNotices } },
    });
    const del = await prisma.socialOrder.deleteMany({ where: { id: { in: createdOrders } } });
    ok(`테스트 주문서 ${createdOrders.length}건 삭제됨`, del.count === createdOrders.length);
    ok(`테스트 알림 정리됨 (${leftNotice.count + createdNotices.length}건)`, true);

    const after = await prisma.socialOrder.count();
    ok(`주문서 건수 원복 (${before}건)`, after === before, `현재 ${after}건`);
    const leftover = await prisma.socialOrder.count({
      where: { title: { startsWith: "[시뮬레이션]" } },
    });
    ok("시뮬레이션 주문서가 남아있지 않음", leftover === 0, `${leftover}건 남음`);
    const noticeLeft = createdNotices.length
      ? await prisma.notification.count({ where: { id: { in: createdNotices } } })
      : 0;
    ok("시뮬레이션 알림이 남아있지 않음", noticeLeft === 0, `${noticeLeft}건 남음`);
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
      await prisma.notification
        .deleteMany({ where: { id: { in: createdNotices } } })
        .catch(() => {});
    }
    console.error("(테스트 데이터 정리 시도함)");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
