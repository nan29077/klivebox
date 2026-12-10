/**
 * 구매자 알림 문구·링크 테스트
 *
 *   cd app && npx tsx ../scripts/tests/buyer-order-notify.test.ts
 *
 * 알림은 구매자가 "무엇을 해야 하는지" 알 수 있어야 한다.
 * 그리고 알림 실패가 입금 확인·결제를 망치면 절대 안 된다.
 */

import {
  BUYER_NOTICE,
  BUYER_NOTICE_TYPE,
  buildBuyerNotice,
  buyerOrderLink,
  sendBuyerOrderNotice,
} from "../../app/src/lib/buyerOrderNotify";

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}`); }
}
function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      기대: ${e}\n      실제: ${a}`); }
}

async function main() {
  console.log("\n── 금액 확정 알림 ────────────────────────────");

  const cardAmt = buildBuyerNotice({
    kind: BUYER_NOTICE.AMOUNT_SET, isCard: true, shopName: "천송이쇼핑", amount: 187000,
  });
  ok("카드는 '결제 금액'", cardAmt.title.includes("결제 금액"));
  ok("샵 이름이 들어간다", cardAmt.message.includes("천송이쇼핑"));
  ok("금액이 쉼표로 들어간다", cardAmt.message.includes("187,000원"));
  ok("무엇을 해야 하는지 알려준다", cardAmt.message.includes("결제"));

  const accAmt = buildBuyerNotice({
    kind: BUYER_NOTICE.AMOUNT_SET, isCard: false, shopName: "하늘 Pick", amount: 13000,
  });
  ok("계좌는 '입금 금액'", accAmt.title.includes("입금 금액"));
  ok("입금 계좌를 확인하라고 안내", accAmt.message.includes("입금 계좌"));
  ok("카드와 계좌 문구가 다르다", cardAmt.title !== accAmt.title);

  console.log("\n── 입금 확인 · 결제 완료 ─────────────────────");

  const dep = buildBuyerNotice({
    kind: BUYER_NOTICE.DEPOSIT_CONFIRMED, isCard: false, shopName: "하늘 Pick", amount: 13000,
  });
  ok("입금 확인 제목", dep.title.includes("입금이 확인"));
  ok("배송 준비 안내", dep.message.includes("배송"));

  const paid = buildBuyerNotice({
    kind: BUYER_NOTICE.PAID, isCard: true, shopName: "천송이쇼핑", amount: 310000,
  });
  ok("결제 완료 제목", paid.title.includes("결제가 완료"));
  ok("금액 표시", paid.message.includes("310,000원"));

  console.log("\n── 배송 상태 변경 ────────────────────────────");

  const ship = buildBuyerNotice({
    kind: BUYER_NOTICE.SHIPPING_CHANGED, isCard: true, shopName: "천송이쇼핑", stageLabel: "배송중",
  });
  ok("바뀐 상태가 제목에 들어간다", ship.title.includes("배송중"));

  const shipNoLabel = buildBuyerNotice({ kind: BUYER_NOTICE.SHIPPING_CHANGED, isCard: true });
  ok("라벨이 없어도 문구가 깨지지 않는다", shipNoLabel.title.length > 0);

  console.log("\n── 값이 비어도 터지지 않는다 ─────────────────");

  const bare = buildBuyerNotice({ kind: BUYER_NOTICE.AMOUNT_SET, isCard: true });
  ok("샵 이름 없어도 제목 있음", bare.title.length > 0);
  ok("금액 없으면 금액을 안 쓴다", !bare.message.includes("원\n") && !bare.message.includes("· 0"));
  eq("금액 0은 표시하지 않는다",
    buildBuyerNotice({ kind: BUYER_NOTICE.AMOUNT_SET, isCard: false, amount: 0 }).message.includes("0원"),
    false);
  ok("음수도 표시하지 않는다",
    !buildBuyerNotice({ kind: BUYER_NOTICE.PAID, isCard: true, amount: -100 }).message.includes("-100"));

  eq("알림 구분값", cardAmt.type, BUYER_NOTICE_TYPE);
  ok("모든 종류가 같은 구분값을 쓴다",
    [cardAmt, accAmt, dep, paid, ship].every((n) => n.type === BUYER_NOTICE_TYPE));

  console.log("\n── 알림을 누르면 그 주문서로 간다 ────────────");

  const link = buyerOrderLink("cmt123abc");
  ok("주문서 탭으로 간다", link.includes("tab=forms"));
  ok("그 주문서를 지목한다", link.includes("focus=cmt123abc"));
  eq("전체 주소", link, "/my/orders?tab=forms&focus=cmt123abc");
  ok("특수문자가 있는 id 도 안전하게 감싼다",
    buyerOrderLink("a b&c=d").includes("focus=a%20b%26c%3Dd"));

  console.log("\n── ★ 알림 실패가 본래 작업을 망치지 않는다 ───");

  const created: any[] = [];
  const okPrisma = { notification: { create: async (a: any) => { created.push(a); return a; } } };
  const sent = await sendBuyerOrderNotice(okPrisma, {
    kind: BUYER_NOTICE.PAID, isCard: true, orderId: "o1", buyerUserId: "u1",
    shopName: "천송이쇼핑", amount: 310000,
  });
  ok("정상일 때 보낸다", sent === true);
  eq("받는 사람", created[0]?.data?.userId, "u1");
  ok("링크가 담긴다", String(created[0]?.data?.linkUrl).includes("focus=o1"));

  const boomPrisma = { notification: { create: async () => { throw new Error("DB 죽음"); } } };
  const failed = await sendBuyerOrderNotice(boomPrisma, {
    kind: BUYER_NOTICE.PAID, isCard: true, orderId: "o2", buyerUserId: "u1",
  });
  ok("DB 가 죽어도 예외를 던지지 않는다", failed === false);

  const noBuyer = await sendBuyerOrderNotice(okPrisma, {
    kind: BUYER_NOTICE.PAID, isCard: true, orderId: "o3", buyerUserId: null,
  });
  ok("작성자 기록이 없으면 조용히 넘어간다", noBuyer === false);
  eq("그 경우 알림을 만들지 않는다", created.length, 1);

  const emptyBuyer = await sendBuyerOrderNotice(okPrisma, {
    kind: BUYER_NOTICE.PAID, isCard: true, orderId: "o4", buyerUserId: "   ",
  });
  ok("공백 계정도 보내지 않는다", emptyBuyer === false);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
