/**
 * 주문서 알림톡 발송 규칙 테스트
 *
 *   cd app && npx tsx ../scripts/tests/shop-order-alimtalk.test.ts
 *
 * 알림톡은 건당 비용이 나가고, 잘못 보내면 구매자가 스팸으로 느껴
 * 카카오 채널이 차단될 수 있다. 보낼 수 없는 건을 확실히 걸러야 한다.
 */

import {
  BLOCK,
  COST_PER_MESSAGE,
  DEPOSIT_REQUEST_PURPOSE,
  RESEND_WINDOW_MINUTES,
  SHOP_ORDER_PURPOSE,
  buildDepositVariables,
  buildOrderVariables,
  buildVariablesForOrder,
  checkSendable,
  estimateCost,
  hasBankInfo,
  isRecentlySent,
  isSettled,
  purposeForOrder,
  summarizeTargets,
} from "../../app/src/lib/shopOrderAlimtalk";
import { ALIMTALK_PURPOSES } from "../../app/src/lib/alimtalkEngine";
import { ALIMTALK_TEMPLATE_DRAFTS } from "../../app/src/lib/alimtalkTemplateDrafts";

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

/** 보낼 수 있는 정상 주문서 */
const good = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  title: "08.30 슈니(김영희) 주문건",
  orderType: "CARD",
  amount: 187000,
  name: "김영희",
  phone: "01012345678",
  buyerUserId: "u1",
  paymentStatus: "PENDING",
  status: null,
  cancelStatus: null,
  alimtalkSentAt: null,
  alimtalkSentCount: 0,
  notifyOrder: true,
  ...over,
});

function main() {
  console.log("\n── 보낼 수 있는 건 ───────────────────────────");

  ok("정상 주문서는 보낼 수 있다", checkSendable(good()).ok);
  ok("계좌이체도 보낼 수 있다", checkSendable(good({ orderType: "ACCOUNT" })).ok);
  ok("수신동의 값이 없으면 동의로 본다", checkSendable(good({ notifyOrder: null })).ok);
  ok("취소 요청중은 아직 보낼 수 있다", checkSendable(good({ cancelStatus: "REQUESTED" })).ok);

  console.log("\n── ★ 보내면 안 되는 건 ───────────────────────");

  eq("취소된 건", checkSendable(good({ cancelStatus: "COMPLETED" })).reason, BLOCK.CANCELLED);
  eq("이미 결제된 건", checkSendable(good({ paymentStatus: "PAID" })).reason, BLOCK.ALREADY_PAID);
  eq("주문확정된 건", checkSendable(good({ status: "CONFIRMED" })).reason, BLOCK.ALREADY_PAID);
  eq("금액 미확정", checkSendable(good({ amount: null })).reason, BLOCK.NO_AMOUNT);
  eq("금액 0원", checkSendable(good({ amount: 0 })).reason, BLOCK.NO_AMOUNT);
  eq("음수 금액", checkSendable(good({ amount: -100 })).reason, BLOCK.NO_AMOUNT);
  eq("연락처 없음", checkSendable(good({ phone: "" })).reason, BLOCK.NO_PHONE);
  eq("연락처 공백", checkSendable(good({ phone: "   " })).reason, BLOCK.NO_PHONE);
  eq("작성자 기록 없음", checkSendable(good({ buyerUserId: null })).reason, BLOCK.NO_BUYER);
  eq("★ 수신 거부", checkSendable(good({ notifyOrder: false })).reason, BLOCK.OPT_OUT);

  ok("취소가 결제완료보다 먼저 판정된다",
    checkSendable(good({ paymentStatus: "PAID", cancelStatus: "COMPLETED" })).reason === BLOCK.CANCELLED);

  ok("결제완료 판정", isSettled(good({ paymentStatus: "PAID" })));
  ok("주문확정도 결제완료로 본다", isSettled(good({ status: "CONFIRMED" })));
  ok("대기중은 아니다", !isSettled(good()));

  console.log("\n── 최근 발송 확인 (반복 발송 방지) ───────────");

  const now = new Date("2026-08-30T12:00:00Z");
  ok("보낸 적 없으면 false", !isRecentlySent(null, now));
  ok("방금 보냈으면 true", isRecentlySent(new Date("2026-08-30T11:55:00Z"), now));
  ok("29분 전이면 true", isRecentlySent(new Date("2026-08-30T11:31:00Z"), now));
  ok("31분 전이면 false", !isRecentlySent(new Date("2026-08-30T11:29:00Z"), now));
  ok("어제 보낸 건은 false", !isRecentlySent(new Date("2026-08-29T12:00:00Z"), now));
  ok("이상한 값이어도 터지지 않는다", !isRecentlySent("말도안되는값" as any, now));
  eq("기본 재발송 확인 구간", RESEND_WINDOW_MINUTES, 30);

  console.log("\n── 여러 건 한 번에 판정 ──────────────────────");

  const list = [
    good({ id: "a", amount: 100000 }),
    good({ id: "b", amount: null }),                      // 금액 없음
    good({ id: "c", paymentStatus: "PAID" }),             // 이미 결제
    good({ id: "d", cancelStatus: "COMPLETED" }),         // 취소
    good({ id: "e", notifyOrder: false }),                // 수신 거부
    good({ id: "f", amount: 50000, alimtalkSentAt: new Date("2026-08-30T11:50:00Z") }), // 최근 발송
  ];
  const sum = summarizeTargets(list, now);

  eq("보낼 수 있는 건", sum.sendable.map((o) => o.id), ["a", "f"]);
  eq("막힌 건 수", sum.blocked.length, 4);
  eq("최근 발송한 건", sum.recentlySent, ["f"]);
  ok("막힌 건마다 이유가 있다", sum.blocked.every((b) => Boolean(b.reason)));
  ok("보낼 수 있는 건과 막힌 건이 겹치지 않는다",
    !sum.sendable.some((o) => sum.blocked.some((b) => b.id === o.id)));
  eq("합계가 전체와 같다", sum.sendable.length + sum.blocked.length, list.length);
  eq("빈 목록", summarizeTargets([], now), { sendable: [], blocked: [], recentlySent: [] });

  console.log("\n── 템플릿 변수 ───────────────────────────────");

  const v = buildOrderVariables(good(), "천송이쇼핑");
  eq("고객명", v["고객명"], "김영희");
  eq("셀러샵명", v["셀러샵명"], "천송이쇼핑");
  eq("주문서명", v["주문서명"], "08.30 슈니(김영희) 주문건");
  eq("금액은 쉼표 표기", v["금액"], "187,000");
  eq("주문서id", v["주문서id"], "o1");

  // ★ 코드가 만드는 변수 이름이 용도 정의와 정확히 같아야 발송된다
  const def = ALIMTALK_PURPOSES["SHOP_ORDER_FORM"];
  ok("주문서 발송 용도가 등록돼 있다", Boolean(def));
  eq("변수 이름이 용도 정의와 일치",
    Object.keys(v).sort(), [...(def?.variables ?? [])].sort());
  ok("예시 변수도 같은 이름",
    Object.keys(def?.sampleVariables ?? {}).sort().join() ===
    [...(def?.variables ?? [])].sort().join());

  const bare = buildOrderVariables({ id: "x" } as any, null);
  ok("값이 비어도 빈칸을 남기지 않는다",
    Object.values(bare).every((s) => String(s).length > 0));
  eq("이름이 없으면 '고객'", bare["고객명"], "고객");
  eq("샵 이름이 없으면 '이즈뷰셀러다'", bare["셀러샵명"], "이즈뷰셀러다");

  console.log("\n── 입금 요청 알림톡 (계좌 입금 주문서) ───────");

  const bank = { bankName: "국민은행", bankAccount: "123456-01-123456", bankHolder: "천송이" };
  const account = good({ orderType: "ACCOUNT" });

  eq("계좌 주문서는 입금 요청 용도", purposeForOrder("ACCOUNT"), DEPOSIT_REQUEST_PURPOSE);
  eq("카드 주문서는 주문서 발송 용도", purposeForOrder("CARD"), SHOP_ORDER_PURPOSE);
  eq("값이 없으면 주문서 발송 용도", purposeForOrder(null), SHOP_ORDER_PURPOSE);

  ok("은행·계좌가 있으면 안내할 수 있다", hasBankInfo(bank));
  ok("계좌번호가 없으면 안내할 수 없다", !hasBankInfo({ bankName: "국민은행" }));
  ok("아무 값도 없으면 안내할 수 없다", !hasBankInfo(null));

  ok("계좌가 있으면 보낼 수 있다", checkSendable(account, bank).ok);
  eq("★ 계좌가 없으면 막는다", checkSendable(account, {}).reason, BLOCK.NO_BANK);
  ok("계좌를 넘기지 않으면 계좌 확인을 건너뛴다", checkSendable(account).ok);
  ok("카드 주문서는 계좌가 없어도 보낼 수 있다", checkSendable(good(), {}).ok);

  const mixed = summarizeTargets([good({ id: "card" }), account], now, {});
  eq("계좌 미등록이면 계좌 주문서만 빠진다", mixed.sendable.map((o) => o.id), ["card"]);

  const dv = buildDepositVariables(account, "천송이쇼핑", bank);
  eq("은행", dv["은행"], "국민은행");
  eq("계좌번호", dv["계좌번호"], "123456-01-123456");
  eq("예금주", dv["예금주"], "천송이");
  eq("예금주가 없으면 샵 이름",
    buildDepositVariables(account, "천송이쇼핑", { bankName: "국민은행" })["예금주"], "천송이쇼핑");

  // 주문 내역(셀러 메모) — 줄바꿈은 한 줄로 합치고, 없으면 빈칸을 남기지 않는다
  eq("주문내역은 셀러 메모",
    buildDepositVariables(good({ orderType: "ACCOUNT", sellerMemo: "블라우스 2장" }), "샵", bank)["주문내역"],
    "블라우스 2장");
  eq("주문내역 줄바꿈은 ' / ' 로 합친다",
    buildDepositVariables(good({ orderType: "ACCOUNT", sellerMemo: "블라우스 2장\n니트 1장\n" }), "샵", bank)["주문내역"],
    "블라우스 2장 / 니트 1장");
  eq("메모가 없으면 '주문서 참조'", buildDepositVariables(account, "샵", bank)["주문내역"], "주문서 참조");

  const ddef = ALIMTALK_PURPOSES[DEPOSIT_REQUEST_PURPOSE];
  ok("입금 요청 용도가 등록돼 있다", Boolean(ddef));
  eq("입금 요청 변수 이름이 용도 정의와 일치",
    Object.keys(dv).sort(), [...(ddef?.variables ?? [])].sort());
  ok("입금 요청 예시 변수도 같은 이름",
    Object.keys(ddef?.sampleVariables ?? {}).sort().join() ===
    [...(ddef?.variables ?? [])].sort().join());

  eq("계좌 주문서는 계좌까지 채운 변수를 쓴다",
    Object.keys(buildVariablesForOrder(account, "천송이쇼핑", bank)).sort(),
    [...(ddef?.variables ?? [])].sort());
  eq("카드 주문서는 기존 변수 그대로",
    Object.keys(buildVariablesForOrder(good(), "천송이쇼핑", bank)).sort(),
    [...(ALIMTALK_PURPOSES[SHOP_ORDER_PURPOSE]?.variables ?? [])].sort());

  // ★ 템플릿 초안이 이 용도에서 못 쓰는 변수를 쓰면 알리고 등록 자체가 거절된다
  const draft = ALIMTALK_TEMPLATE_DRAFTS[DEPOSIT_REQUEST_PURPOSE];
  ok("입금 요청 템플릿 초안이 있다", Boolean(draft?.content));
  const usedVars = [
    ...String(draft?.content ?? "").matchAll(/#\{([^}]+)\}/g),
    ...(draft?.buttons ?? []).flatMap((b) => [
      ...String(b.linkMo ?? "").matchAll(/#\{([^}]+)\}/g),
      ...String(b.linkPc ?? "").matchAll(/#\{([^}]+)\}/g),
    ]),
  ].map((m) => m[1].trim());
  ok("초안이 쓰는 변수는 모두 코드가 공급한다",
    usedVars.every((name) => (ddef?.variables ?? []).includes(name)));
  ok("초안에 계좌·금액·주문내역이 들어 있다",
    ["은행", "계좌번호", "예금주", "금액", "주문내역"].every((name) => usedVars.includes(name)));

  console.log("\n── 비용 계산 ─────────────────────────────────");

  eq("건당 비용", COST_PER_MESSAGE, 15);
  eq("1건", estimateCost(1), 15);
  eq("12건", estimateCost(12), 180);
  eq("0건", estimateCost(0), 0);
  eq("음수는 0", estimateCost(-5), 0);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
