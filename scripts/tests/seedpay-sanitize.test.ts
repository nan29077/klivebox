import { sanitizePgText } from "../../app/src/lib/seedpay";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, "\n     got:", JSON.stringify(got), "\n    want:", JSON.stringify(want)); }
};

console.log("── 시드페이 표시 문자열 정제 ─────────────");
eq("이모지 제거 (2026-10-26 사고 재현)", sanitizePgText("10.25 솔잎(솔잎💕💖) 주문건", 40, "주문건"), "10.25 솔잎(솔잎) 주문건");
eq("주문자명 이모지만 있으면 대체 문구", sanitizePgText("💕💖", 40, "구매자"), "구매자");
eq("일반 한글·영문·숫자·괄호는 유지", sanitizePgText("블라우스 2장 (M) ABC", 40, "x"), "블라우스 2장 (M) ABC");
eq("기호 이모지(♥ ✔)·변형 선택자 제거", sanitizePgText("솔잎♥️ 주문", 40, "x"), "솔잎 주문");
eq("제로폭·제어문자 제거, 공백 정리", sanitizePgText("솔​잎\n  주문\t건", 40, "x"), "솔잎 주문건");
eq("길이 제한", sanitizePgText("가".repeat(50), 40, "x").length, 40);
eq("null 은 대체 문구", sanitizePgText(null, 40, "상품"), "상품");
console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
if (fail > 0) process.exit(1);
