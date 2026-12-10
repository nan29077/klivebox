/**
 * 전화번호 노출 정책 검증
 *   셀러 관리 화면 → 전체 번호 (formatPhone)
 *   방송 노출      → 끝 4자리 (maskPhone)
 * 실행:  cd app && npx tsx ../scripts/tests/mo-phone-policy.test.ts
 */
import { maskPhone } from "../../app/src/lib/moProvider";
import { formatPhone } from "../../app/src/lib/moTemplate";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}\n      기대: ${w}\n      실제: ${g}`); }
};
const ok = (name: string, cond: boolean) => eq(name, !!cond, true);

console.log("\n[셀러 관리 화면] 전체 번호");
eq("휴대폰 11자리", formatPhone("01098768412"), "010-9876-8412");
eq("하이픈 입력도 정규화", formatPhone("010-9876-8412"), "010-9876-8412");
eq("10자리", formatPhone("0311234567"), "031-123-4567");
eq("빈 값", formatPhone(""), "-");

console.log("\n[방송 노출] 끝 4자리만");
eq("휴대폰", maskPhone("01098768412"), "8412");
eq("050 번호", maskPhone("050-1111-2222"), "2222");
ok("앞자리 절대 미노출", !maskPhone("01098768412").includes("010"));
ok("전체번호 아님", maskPhone("01098768412") !== "01098768412");

console.log("\n[정책 분리 확인]");
const phone = "01098768412";
ok("두 값이 서로 다름", formatPhone(phone) !== maskPhone(phone));
ok("방송용은 4자", maskPhone(phone).length === 4);
ok("셀러용은 전체 자릿수 포함", formatPhone(phone).replace(/-/g, "") === phone);

console.log(`\n결과: 통과 ${pass} / 실패 ${fail}\n`);
if (fail > 0) process.exit(1);
