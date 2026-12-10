/**
 * MO/MT 순수 로직 검증 — DB·외부 연동 없이 돌아간다.
 * 실행:  cd app && npx tsx ../scripts/tests/mo-logic.test.ts
 */
import { parseInboundMo, maskPhone, normalizePhone, verifyInboundSecret, isMoProviderConfigured, sendMt } from "../../app/src/lib/moProvider";
import { renderMtTemplate, parseBannedWords, findBannedWord, startOfTodayKST, DEFAULT_MT_TEMPLATE } from "../../app/src/lib/moTemplate";
import { buildOrderTitle } from "../../app/src/lib/shopOrderForm";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}\n      기대: ${w}\n      실제: ${g}`); }
};
const ok = (name: string, cond: boolean) => eq(name, !!cond, true);

console.log("\n[1] 전화번호 처리");
eq("하이픈 제거", normalizePhone("050-1234-5678"), "05012345678");
eq("끝 4자리만 노출", maskPhone("010-9876-8412"), "8412");
eq("빈 값 안전", maskPhone(null), "----");
ok("전체번호 노출 안 됨", !maskPhone("01098768412").includes("0109"));

console.log("\n[2] 업체 payload 파싱 (업체마다 필드명이 달라도 수용)");
eq("표준형", parseInboundMo({ to: "05011112222", from: "01033334444", message: "안녕", msgId: "M1" }),
   { toNumber: "05011112222", toCode: null, fromPhone: "01033334444", body: "안녕", providerMessageId: "M1" });
eq("다른 필드명", parseInboundMo({ recvNumber: "050-1111-2222", sendNumber: "010-3333-4444", smsMsg: "구매할래요" }),
   { toNumber: "05011112222", toCode: null, fromPhone: "01033334444", body: "구매할래요", providerMessageId: null });
eq("코드를 따로 주는 업체", parseInboundMo({ to: "15881234", subNumber: "0007", from: "01033334444", message: "안녕" }),
   { toNumber: "15881234", toCode: "0007", fromPhone: "01033334444", body: "안녕", providerMessageId: null });
eq("필수값 없으면 거부", parseInboundMo({ message: "본문만" }), null);

console.log("\n[3] MT 문구 치환");
const ctx = { shopUrl: "https://sellerbricks.co.kr/shop/honey", orderUrl: "https://sellerbricks.co.kr/o/honey", shopName: "허니샵" };
eq("셀러샵 링크 치환", renderMtTemplate("주문은 여기 {{셀러샵}}", ctx), "주문은 여기 https://sellerbricks.co.kr/shop/honey");
eq("셀러명 치환", renderMtTemplate("{{셀러명}} 입니다 {{셀러샵}}", ctx), "허니샵 입니다 https://sellerbricks.co.kr/shop/honey");
ok("링크 안 넣어도 자동 첨부(주문서 링크)", renderMtTemplate("감사합니다", ctx).includes(ctx.orderUrl));
ok("빈 문구면 기본 문구 사용", renderMtTemplate("", ctx).includes("문자 주셔서 감사합니다"));
ok("기본 문구는 주문서 링크를 쓴다", renderMtTemplate("", ctx).includes(ctx.orderUrl));
ok("공백 변형도 치환", renderMtTemplate("{{ 셀러샵 }}", ctx) === ctx.shopUrl);
ok("1000자 제한", renderMtTemplate("가".repeat(3000), ctx).length <= 1000);

console.log("\n[4] 금칙어");
eq("줄바꿈/쉼표 파싱", parseBannedWords("욕설\n광고, 비방"), ["욕설","광고","비방"]);
eq("금칙어 적중", findBannedWord("이건 광고입니다", ["광고"]), "광고");
eq("대소문자 무시", findBannedWord("SPAM 메시지", ["spam"]), "spam");
eq("없으면 null", findBannedWord("정상 문자", ["욕설"]), null);
eq("빈 설정이면 통과", findBannedWord("아무거나", parseBannedWords("")), null);

console.log("\n[5] MT 하루 1회 기준 (한국시간)");
const kstMidnight = startOfTodayKST(new Date("2026-08-27T14:00:00Z")); // KST 8/27 23:00
eq("KST 8/27 자정 = UTC 8/26 15:00", kstMidnight.toISOString(), "2026-08-26T15:00:00.000Z");
const lateNight = startOfTodayKST(new Date("2026-08-27T16:00:00Z")); // KST 8/28 01:00 → 날짜 넘어감
eq("KST 8/28 자정으로 넘어감", lateNight.toISOString(), "2026-08-27T15:00:00.000Z");

console.log("\n[6] 주문서 제목 규칙");
eq("닉네임만", buildOrderTitle({ date: "2026-08-27T01:00:00Z", nickname: "슈니", name: "" }), "08.27 슈니 주문건");
eq("이름만", buildOrderTitle({ date: "2026-08-27T01:00:00Z", nickname: "", name: "김영희" }), "08.27 김영희 주문건");
eq("둘 다", buildOrderTitle({ date: "2026-08-27T01:00:00Z", nickname: "슈니", name: "김영희" }), "08.27 슈니(김영희) 주문건");
eq("KST 날짜 경계", buildOrderTitle({ date: "2026-08-27T16:00:00Z", nickname: "슈니", name: "" }), "08.28 슈니 주문건");

async function main() {
  console.log("\n[7] 연동 전 안전 동작");
  ok("업체 미연동 상태", !isMoProviderConfigured());
  const r = await sendMt({ to: "01012345678", from: "05011112222", text: "테스트" });
  ok("미연동이면 발송하지 않고 사유 반환", r.ok === false && !!r.error);
  ok("시크릿 미설정이면 검사 통과", verifyInboundSecret(new Request("https://x.test/api/mo/inbound"), {}));

  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}
main();
