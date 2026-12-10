/**
 * MT 문구 · 1588 셀러 고유번호 · 문자 길이 계산 테스트
 *
 *   cd app && npx tsx ../scripts/tests/mt-orderlink.test.ts
 */

import {
  DEFAULT_MT_TEMPLATE,
  MT_TEMPLATE_VARS,
  renderMtTemplate,
  smsByteLength,
  smsKind,
  mtLengthInfo,
  SMS_MAX_BYTES,
  isValidMoCode,
  nextAvailableMoCode,
  formatMoNumber,
  extractMoCode,
  MO_CODE_LENGTH,
} from "../../app/src/lib/moTemplate";

let pass = 0;
let fail = 0;

function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass++;
  } else {
    fail++;
    console.log(`  ✗ ${label}\n      기대: ${e}\n      실제: ${a}`);
  }
}

function ok(label: string, cond: boolean) {
  if (cond) pass++;
  else {
    fail++;
    console.log(`  ✗ ${label}`);
  }
}

const CTX = {
  shopUrl: "https://sellerbricks.co.kr/shop/cheonsong",
  orderUrl: "https://sellerbricks.co.kr/o/cheonsong",
  shopName: "천송이쇼핑",
};

function main() {
  console.log("\n── MT 문구 치환 ──────────────────────────────");

  eq(
    "{{주문서}} 는 주문서 짧은 주소로 바뀐다",
    renderMtTemplate("주문은 여기 {{주문서}}", CTX),
    `주문은 여기 ${CTX.orderUrl}`,
  );

  eq(
    "{{셀러샵}} 은 셀러샵 주소로 바뀐다",
    renderMtTemplate("구경하기 {{셀러샵}}", CTX),
    `구경하기 ${CTX.shopUrl}`,
  );

  eq(
    "{{셀러명}} 은 샵 이름으로 바뀐다",
    renderMtTemplate("{{셀러명}}입니다", CTX),
    // 링크가 하나도 없으므로 주문서 링크가 자동으로 붙는다
    `천송이쇼핑입니다\n${CTX.orderUrl}`,
  );

  eq(
    "공백이 섞인 {{ 주문서 }} 도 인식한다",
    renderMtTemplate("{{ 주문서 }}", CTX),
    CTX.orderUrl,
  );

  console.log("\n── 링크 자동 붙임 (요금 사고 방지) ────────────");

  // ★ 예전 버그: "셀러샵 링크가 없으면 붙인다" 였기 때문에
  //   {{주문서}} 만 쓴 문구에도 셀러샵 링크가 덧붙어 링크가 2개 나갔다.
  ok(
    "주문서 링크만 썼으면 셀러샵 링크가 덧붙지 않는다",
    !renderMtTemplate("{{주문서}}", CTX).includes(CTX.shopUrl),
  );

  ok(
    "셀러샵 링크만 썼으면 주문서 링크가 덧붙지 않는다",
    !renderMtTemplate("{{셀러샵}}", CTX).includes(CTX.orderUrl),
  );

  eq(
    "링크가 하나도 없으면 주문서 링크를 끝에 붙인다",
    renderMtTemplate("감사합니다", CTX),
    `감사합니다\n${CTX.orderUrl}`,
  );

  eq(
    "빈 문구는 기본 문구를 쓴다",
    renderMtTemplate("   ", CTX),
    renderMtTemplate(DEFAULT_MT_TEMPLATE, CTX),
  );

  ok(
    "기본 문구에는 주문서 링크가 들어간다",
    renderMtTemplate(null, CTX).includes(CTX.orderUrl),
  );

  ok(
    "기본 문구에 셀러명이 들어간다",
    renderMtTemplate(null, CTX).includes("천송이쇼핑"),
  );

  ok("변수 버튼 목록에 주문서가 있다", MT_TEMPLATE_VARS.some((v) => v.key === "{{주문서}}"));
  ok("변수 목록은 3개다", MT_TEMPLATE_VARS.length === 3);

  eq("1000자를 넘기지 않는다", renderMtTemplate("가".repeat(3000), CTX).length, 1000);

  console.log("\n── 문자 길이 · SMS/LMS 판정 ──────────────────");

  eq("영문·숫자는 1바이트", smsByteLength("abc123"), 6);
  eq("한글은 2바이트", smsByteLength("가나다"), 6);
  eq("줄바꿈은 1바이트", smsByteLength("가\n나"), 5);
  eq("빈 값은 0", smsByteLength(""), 0);
  eq("null 도 0", smsByteLength(null), 0);

  eq("90바이트까지 SMS", smsKind(90), "SMS");
  eq("91바이트부터 LMS", smsKind(91), "LMS");
  eq("2000바이트까지 LMS", smsKind(2000), "LMS");
  eq("2001바이트는 초과", smsKind(2001), "OVER");

  // 짧은 주소를 쓰면 SMS 안에 들어가는지 — 요금 등급이 걸린 문제
  const shortMsg = renderMtTemplate("{{셀러명}}입니다\n{{주문서}}", CTX);
  const shortInfo = mtLengthInfo(shortMsg);
  ok(
    `짧은 주소를 쓴 기본형 문구는 SMS 안에 들어간다 (${shortInfo.bytes}바이트)`,
    shortInfo.kind === "SMS",
  );

  // 링크 2개는 그 자체로 80바이트라, 인사말을 조금만 붙여도 SMS 한도를 넘는다
  const twoLinksOnly = mtLengthInfo(renderMtTemplate("{{셀러샵}}\n{{주문서}}", CTX));
  ok(`링크 두 개만으로 이미 빠듯하다 (${twoLinksOnly.bytes}/${SMS_MAX_BYTES}바이트)`,
    twoLinksOnly.bytes > SMS_MAX_BYTES * 0.85);

  const twoLinksWithText = mtLengthInfo(
    renderMtTemplate("{{셀러명}}입니다\n{{셀러샵}}\n{{주문서}}", CTX),
  );
  ok(
    `링크 두 개에 인사말을 붙이면 LMS 가 된다 (${twoLinksWithText.bytes}바이트)`,
    twoLinksWithText.kind === "LMS",
  );
  ok(
    "LMS 일 때 줄여야 할 바이트를 알려준다",
    twoLinksWithText.overSmsBy === twoLinksWithText.bytes - SMS_MAX_BYTES,
  );

  const info = mtLengthInfo("가".repeat(10)); // 20바이트
  eq("SMS 일 때 한도는 90", info.limit, 90);
  eq("SMS 일 때 초과분은 0", info.overSmsBy, 0);
  ok("사용률은 0~1 사이", info.ratio > 0 && info.ratio <= 1);

  console.log("\n── 셀러 고유번호 4자리 ───────────────────────");

  ok("0007 은 유효", isValidMoCode("0007"));
  ok("숫자 4자리가 아니면 무효", !isValidMoCode("007"));
  ok("문자가 섞이면 무효", !isValidMoCode("00a7"));
  ok("숫자가 아니면 무효", !isValidMoCode(7 as unknown as string));

  eq("빈 목록이면 0001 부터", nextAvailableMoCode([]), "0001");
  eq("쓰던 번호는 건너뛴다", nextAvailableMoCode(["0001", "0002"]), "0003");
  eq("중간이 비면 그 자리를 준다", nextAvailableMoCode(["0001", "0003"]), "0002");
  ok("0000 은 배정하지 않는다", nextAvailableMoCode([]) !== "0000");

  console.log("\n── 번호 표기 · 수신번호에서 코드 뽑기 ─────────");

  eq("대표번호와 합쳐 보여준다", formatMoNumber("15881234", "0007"), "1588-1234-0007");
  eq("대표번호가 없으면 코드만", formatMoNumber(null, "0007"), "0007");
  eq("코드가 없으면 빈 값", formatMoNumber("15881234", null), "");
  eq("하이픈이 섞여 있어도 처리한다", formatMoNumber("1588-1234", "0007"), "1588-1234-0007");

  eq(
    "번호를 통째로 받으면 뒤 4자리를 뽑는다",
    extractMoCode("158812340007", { representative: "15881234" }),
    "0007",
  );
  eq(
    "대표번호 설정이 없어도 뒤 4자리를 뽑는다",
    extractMoCode("158812340007"),
    "0007",
  );
  eq(
    "코드를 따로 주면 그 값을 쓴다",
    extractMoCode("15881234", { explicitCode: "0007" }),
    "0007",
  );
  eq(
    "다른 대표번호로 온 문자는 거른다",
    extractMoCode("15889999" + "0007", { representative: "15881234" }),
    null,
  );
  eq(
    "자릿수가 맞지 않으면 null",
    extractMoCode("1588123400071", { representative: "15881234" }),
    null,
  );
  eq("너무 짧으면 null", extractMoCode("123"), null);
  eq("빈 값이면 null", extractMoCode(null), null);
  eq("하이픈이 있어도 처리한다", extractMoCode("1588-1234-0007"), "0007");
  eq("코드 자릿수 상수는 4", MO_CODE_LENGTH, 4);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
