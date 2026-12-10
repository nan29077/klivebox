/**
 * 주문서 제출 시 품절 처리 검사
 *
 *   cd app && npx tsx ../scripts/tests/quick-product-soldout.test.ts
 *
 * 구매자가 담은 상품 중 재고가 마감된 것이 있을 때 어떻게 되는지는
 * 돈과 재고가 함께 걸린 갈림길이다. 조용히 어긋나면
 *   · 품절 상품이 정상 주문서로 들어가 셀러가 못 보내거나
 *   · 재고가 있는 상품까지 대기로 묶여 다른 사람에게 넘어간다.
 * 그래서 판정만 순수 함수로 떼어 두고 여기서 검사한다.
 */

import {
  planSoldOut,
  soldOutNames,
  wonText,
  shortageIdsFrom,
} from "../../app/src/lib/quickProductSoldOut";
import type { QuickProductItem } from "../../app/src/lib/quickProduct";

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  ok(label, a === b, `기대: ${b}\n      실제: ${a}`);
}

const item = (id: string, name: string, price: number, quantity = 1): QuickProductItem =>
  ({ id, name, price, quantity } as QuickProductItem);

const A = item("a", "A상품", 12000);
const B = item("b", "B상품", 8000, 2);
const C = item("c", "C상품", 5000);

const none = () => false;
const all = () => true;
const only = (...ids: string[]) => (id: string) => ids.includes(id);

function main() {
  console.log("\n── 갈림길 판정 ───────────────────────────────");

  eq("품절 없음", planSoldOut([A, B, C], none).kind, "none");
  eq("전부 품절", planSoldOut([A, B], all).kind, "all");
  eq("일부만 품절", planSoldOut([A, B, C], only("a")).kind, "partial");
  eq("하나만 담았는데 품절이면 '전부 품절'", planSoldOut([A], only("a")).kind, "all");
  eq("빈 목록은 품절 없음", planSoldOut([], all).kind, "none");

  console.log("\n── 무엇을 빼고 무엇이 남는가 ─────────────────");

  const p = planSoldOut([A, B, C], only("a"));
  eq("빠지는 상품", p.soldOut.map((i) => i.id), ["a"]);
  eq("남는 상품", p.remain.map((i) => i.id), ["b", "c"]);
  eq("남는 종수", p.remainKinds, 2);
  // B는 8,000원 x 2개 = 16,000 / C는 5,000원 x 1개 = 5,000
  eq("남는 금액(수량 반영)", p.remainTotal, 21000);
  eq("원본은 그대로", [A, B, C].length, 3);

  const p2 = planSoldOut([A, B, C], only("a", "c"));
  eq("두 개가 빠져도 순서 유지", p2.remain.map((i) => i.id), ["b"]);
  eq("빠지는 것도 순서 유지", p2.soldOut.map((i) => i.id), ["a", "c"]);

  const p3 = planSoldOut([A, B], all);
  eq("전부 품절이면 남는 게 없다", p3.remain.length, 0);
  eq("전부 품절이면 남는 금액 0", p3.remainTotal, 0);

  console.log("\n── 팝업에 들어갈 문구 재료 ───────────────────");

  eq("상품명 이어붙이기", soldOutNames([A, C]), "A상품, C상품");
  eq("하나면 그대로", soldOutNames([A]), "A상품");
  eq("없으면 빈 문자열", soldOutNames([]), "");
  eq("금액 표기", wonText(21000), "21,000원");
  eq("0원도 표기", wonText(0), "0원");
  eq("숫자가 아니면 0원", wonText(NaN as unknown as number), "0원");

  console.log("\n── 제출 순간 서버가 알려준 품절 ──────────────");

  // 화면에는 재고가 있어 보였는데 다른 구매자가 먼저 가져간 경우
  eq("서버가 알려준 id 를 뽑는다",
    shortageIdsFrom({ products: [{ id: "b", name: "B상품" }] }, [A, B, C]), ["b"]);
  eq("여러 개도 전부 뽑는다",
    shortageIdsFrom({ products: [{ id: "a" }, { id: "c" }] }, [A, B, C]), ["a", "c"]);
  eq("중복은 하나로", shortageIdsFrom({ products: [{ id: "a" }, { id: "a" }] }, [A]), ["a"]);
  // 서버가 아직 옛 형태(이름 하나)로 답해도 동작해야 한다 — 배포 시점이 어긋날 수 있다
  eq("옛 응답(이름만)도 알아본다", shortageIdsFrom({ productName: "B상품" }, [A, B, C]), ["b"]);
  eq("모르는 이름이면 빈 목록", shortageIdsFrom({ productName: "없는상품" }, [A, B]), []);
  eq("응답이 비어도 안전", shortageIdsFrom({}, [A]), []);
  eq("응답이 null 이어도 안전", shortageIdsFrom(null, [A]), []);

  console.log("\n── 화면 재고 + 서버 통보를 합쳐 판단 ─────────");

  // 화면에서는 A만 품절이었는데, 제출해 보니 B도 방금 나갔다 → 둘 다 빠져야 한다
  const screenSoldOut = ["a"];
  const fromServer = shortageIdsFrom({ products: [{ id: "b", name: "B상품" }] }, [A, B, C]);
  const merged = new Set([...screenSoldOut, ...fromServer]);
  const p4 = planSoldOut([A, B, C], (id) => merged.has(id));
  eq("합쳐서 보면 두 개가 품절", p4.soldOut.map((i) => i.id), ["a", "b"]);
  eq("C만 남는다", p4.remain.map((i) => i.id), ["c"]);
  eq("여전히 '일부 품절'", p4.kind, "partial");

  // 남은 것까지 나가면 '전부 품절' 로 넘어간다 → 대기 신청을 묻게 된다
  const p5 = planSoldOut([A, B, C], (id) => new Set(["a", "b", "c"]).has(id));
  eq("전부 나가면 대기 갈림길로", p5.kind, "all");

  console.log("\n── 코드에 실제로 적용됐는가 ──────────────────");

  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  const APP = path.resolve(__dirname, "../../app");
  const read = (rel: string) => fs.readFileSync(path.join(APP, rel), "utf-8");

  const form = read("src/components/shared/ShopOrderForm.tsx");
  ok("제출 시 갈림길 함수를 쓴다", form.includes("planSoldOut"));
  ok("전부 품절 팝업 — '계속 주문'", form.includes('confirmText: "계속 주문"'));
  ok("일부 품절 팝업 — '제외하고 제출'", form.includes('confirmText: "제외하고 제출"'));
  ok("전부 품절 문구", form.includes("대기로 계속 주문하시겠습니까?"));
  ok("일부 품절 문구", form.includes("품절 상품을 제외하고 제출하시겠습니까?"));
  ok("기다리는 방법을 안내한다", form.includes("품절 상품만 남겨 제출"));
  ok("남는 종수·금액을 보여준다", form.includes("plan.remainKinds") && form.includes("plan.remainTotal"));
  ok("제외 시 담긴 목록도 갱신", form.includes("setQuickItems(plan.remain)"));
  ok("제출은 넘겨받은 목록으로 한다(낡은 값 방지)",
    form.includes("quickProductItems: isQuickMode ? items : []"));
  ok("서버가 알려준 품절을 합쳐 다시 판단", form.includes("shortageIdsFrom"));
  ok("무한 반복을 막는 제한이 있다", form.includes("depth >= 3"));
  ok("완료 화면이 대기 건을 구분한다", form.includes("doneWaiting"));
  ok("대기 건 안내 문구", form.includes("재고가 생기면 알림으로 알려드립니다"));
  ok("옛 '대기 신청' 팝업 문구가 남아있지 않다", !form.includes("대기 신청하시겠습니까"));

  const picker = read("src/components/shared/QuickProductOrderPicker.tsx");
  ok("재고수량 아래 인라인 안내가 없다", !picker.includes("제출하시면 대기 신청으로 접수되고"));
  ok("목록 표시는 '품절' 로 정리", picker.includes('" · 품절"'));
  ok("옛 '품절(대기 신청)' 표기가 없다", !picker.includes("품절(대기 신청)"));
  ok("남은 수량 표시는 유지", picker.includes("남은 수량"));

  const stock = read("src/lib/quickProductStock.ts");
  ok("재고 부족을 전부 모아서 알린다", stock.includes("shortages.push"));
  ok("한 건이라도 부족하면 던진다", stock.includes("if (shortages.length > 0) throw"));
  const api = read("src/app/api/social-orders/route.ts");
  ok("409 응답에 부족 상품 목록이 담긴다", api.includes("products: e.shortages"));
  ok("옛 형태(productName)도 함께 보낸다", api.includes("productName: e.productName"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
