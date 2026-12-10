/**
 * 주문서 배송지 조합 검증 — 우편번호가 빠지면 셀러가 배송을 못 보낸다.
 * ShopOrderFormModal 의 조합 규칙과 동일한 로직을 검증한다.
 * 실행:  cd app && npx tsx ../scripts/tests/order-address.test.ts
 */
import { buildOrderTitle } from "../../app/src/lib/shopOrderForm";

// ShopOrderFormModal 과 동일한 조합 규칙
const buildAddress = (zonecode: string, address: string, detail: string) =>
  [zonecode && `(${zonecode})`, address, detail && `(${detail})`].filter(Boolean).join(" ");

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}\n      기대: ${w}\n      실제: ${g}`); }
};
const ok = (name: string, cond: boolean) => eq(name, !!cond, true);

console.log("\n[배송지 조합]");
eq("우편번호+주소+상세", buildAddress("06236", "서울 강남구 테헤란로 123", "101동 1001호"),
   "(06236) 서울 강남구 테헤란로 123 (101동 1001호)");
eq("상세주소 없음", buildAddress("06236", "서울 강남구 테헤란로 123", ""),
   "(06236) 서울 강남구 테헤란로 123");
eq("우편번호 없음(직접입력 등)", buildAddress("", "서울 강남구 테헤란로 123", "101동"),
   "서울 강남구 테헤란로 123 (101동)");
ok("★우편번호가 결과에 포함됨", buildAddress("06236", "서울 강남구", "").includes("06236"));

console.log("\n[주문서 제목 규칙 회귀]");
eq("닉네임(이름)", buildOrderTitle({ date: "2026-08-27T01:00:00Z", nickname: "슈니", name: "김영희" }),
   "08.27 슈니(김영희) 주문건");

console.log(`\n결과: 통과 ${pass} / 실패 ${fail}\n`);
if (fail > 0) process.exit(1);
