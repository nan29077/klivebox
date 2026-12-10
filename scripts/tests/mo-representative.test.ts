// 1588 임시 대표번호 + 셀러 고유번호 4자리 확인
// 실행: cd app && npx tsx ../scripts/tests/mo-representative.test.ts
import { moRepresentative, formatMoNumber, extractMoCode, DEFAULT_MO_REPRESENTATIVE } from "../../app/src/lib/moTemplate";
let ok = 0, fail = 0;
const eq = (name: string, a: unknown, b: unknown) => { if (a === b) { ok++; console.log("  ✓", name); } else { fail++; console.log("  ✗", name, "→", a, "≠", b); } };
delete process.env.MO_REPRESENTATIVE_NUMBER;
eq("설정 없으면 임시 대표번호", moRepresentative(), "15881234");
eq("기본값 상수", DEFAULT_MO_REPRESENTATIVE, "15881234");
eq("전체 번호 표시", formatMoNumber(moRepresentative(), "0001"), "1588-1234-0001");
eq("미배정이면 빈 값", formatMoNumber(moRepresentative(), null), "");
eq("수신번호에서 코드 추출", extractMoCode("158812340001", { representative: moRepresentative() }), "0001");
eq("예전 050 번호는 거부", extractMoCode("05011112222", { representative: moRepresentative() }), null);
process.env.MO_REPRESENTATIVE_NUMBER = "1588-5678";
eq("확정 번호로 바꾸면 반영", formatMoNumber(moRepresentative(), "0001"), "1588-5678-0001");
console.log(`\n결과: 통과 ${ok} / 실패 ${fail}`);
if (fail) process.exit(1);
