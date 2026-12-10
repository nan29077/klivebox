/**
 * 부분취소 금액 표시 검사
 *
 *   cd app && npx tsx ../scripts/tests/partial-cancel-display.test.ts
 *
 * 예전에는 부분취소가 끝나면 흔적이 사라져 목록에 원래 결제금액이 그대로 보였다.
 *   (425,000원 결제 → 175,000원 부분취소 → 화면에는 계속 425,000원)
 * 관리자·셀러·구매자 네 화면이 같은 계산으로 "결제 얼마 · 취소 얼마 · 실결제 얼마" 를
 * 보여 주는지 확인한다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  summarizePartialCancel,
  partialCancelLine,
  pendingLine,
  completedLine,
} from "../../app/src/lib/partialCancelDisplay";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, got: unknown, want: unknown) {
  ok(label, got === want, `기대 ${want} / 실제 ${got}`);
}

function main() {
  console.log("\n── 계산 ────────────────────────────────────────");

  {
    const s = summarizePartialCancel({ amount: 425000 });
    ok("부분취소가 없으면 요약을 그리지 않는다", !s.hasAny);
    eq("실결제 = 결제금액", s.net, 425000);
    eq("한 줄 요약도 비어 있다", partialCancelLine(s), "");
  }
  {
    // 민정 건 — 완료
    const s = summarizePartialCancel({ amount: 425000, partialCancelledAmount: 175000 });
    ok("완료 표시", s.hasCancelled && !s.hasPending);
    eq("실결제 250,000", s.net, 250000);
    eq("한 줄 요약", partialCancelLine(s), "결제 425,000원 · 부분취소 −175,000원 · 실결제 250,000원");
    eq("완료 문구", completedLine(s), "결제 425,000원 중 175,000원 부분취소 완료");
    eq("요청 문구는 없다", pendingLine(s), "");
  }
  {
    // 요청 중
    const s = summarizePartialCancel({ amount: 425000, pendingAmount: 175000 });
    ok("요청 중 표시", s.hasPending && !s.hasCancelled);
    eq("아직 승인 전이라 실결제는 그대로", s.net, 425000);
    eq("승인 시 남는 금액", s.netAfterPending, 250000);
    eq("요청 문구", pendingLine(s), "결제 425,000원 중 175,000원 부분취소 요청 중");
  }
  {
    // 한 번 취소한 뒤 또 요청
    const s = summarizePartialCancel({ amount: 425000, partialCancelledAmount: 100000, pendingAmount: 50000 });
    eq("실결제 325,000", s.net, 325000);
    eq("승인 시 남는 금액 275,000", s.netAfterPending, 275000);
    ok("요청 문구에 이미 취소된 금액이 나온다",
      pendingLine(s) === "결제 425,000원 중 50,000원 부분취소 요청 중 (이미 100,000원 취소됨)");
    ok("한 줄 요약에 둘 다 나온다",
      partialCancelLine(s).includes("부분취소 −100,000원") && partialCancelLine(s).includes("50,000원 취소 요청 중"));
  }

  console.log("\n── 이상한 값에도 음수가 나오지 않는다 ──────────");

  {
    const s = summarizePartialCancel({ amount: 100000, partialCancelledAmount: 150000 });
    ok("취소가 결제금액을 넘으면 기록 이상으로 표시", s.overCancelled);
    eq("실결제는 0 아래로 안 내려간다", s.net, 0);
  }
  {
    const s = summarizePartialCancel({ amount: 100000, partialCancelledAmount: 60000, pendingAmount: 90000 });
    eq("요청액이 남은 금액을 넘으면 남은 만큼만", s.pending, 40000);
    eq("승인 시 남는 금액 0", s.netAfterPending, 0);
  }
  {
    const s = summarizePartialCancel({ amount: null, partialCancelledAmount: null, pendingAmount: null });
    ok("값이 전부 비어 있어도 죽지 않는다", !s.hasAny && s.net === 0);
    const t = summarizePartialCancel({ amount: "425000", partialCancelledAmount: "175000" });
    eq("문자로 와도 계산된다(DB Decimal)", t.net, 250000);
  }

  console.log("\n── 네 화면이 모두 연결됐는가 ───────────────────");

  const admin = read("src/app/(dashboard)/admin/social-orders/AdminSocialOrdersClient.tsx");
  const adminApi = read("src/app/api/admin/social-orders/route.ts");
  ok("관리자 API 가 부분취소 누적액을 내려준다", /partialCancelledAmount:\s*\n?\s*r\.partialCancelledAmount/.test(adminApi));
  ok("관리자 목록 금액이 실결제를 보여 준다", admin.includes("<NetAmount"));
  ok("관리자 요청 블록이 총액 기준 요약을 쓴다", /PartialCancelSummary[\s\S]{0,60}tone="admin"/.test(admin));
  ok("관리자 완료 건에도 요약이 나온다", /!r\.pendingPartialCancel && \(r\.partialCancelledAmount \?\? 0\) > 0/.test(admin));
  ok("승인 확인창에 승인 후 남는 금액이 나온다", admin.includes("승인 후 남는 금액"));
  ok("관리자 승인·반려 버튼은 그대로다", admin.includes("승인 · 부분환불"));

  const seller = read("src/components/shared/SellerOrdersTabs.tsx");
  ok("셀러 목록(PC·모바일) 금액이 실결제를 보여 준다", (seller.match(/<NetAmount/g) || []).length >= 2);
  ok("셀러 PC 목록에 한 줄 요약이 나온다", seller.includes("pcLine(o)"));
  ok("셀러 모바일에 요약 카드가 나온다", /PartialCancelSummary[\s\S]{0,40}tone="seller"/.test(seller));
  ok("셀러 엑셀에 부분취소·실결제 칸이 있다", seller.includes("부분취소:") && seller.includes("실결제:"));
  ok("셀러 인쇄물에 부분취소가 남는다", seller.includes("partialCancelLine(summarizePartialCancel(pcSource(o)))"));
  ok("셀러 부분취소 철회 버튼은 그대로다", seller.includes("부분취소 철회") && seller.includes('action: "partial-withdraw"'));

  const modal = read("src/components/shared/ShopOrderManageModal.tsx");
  ok("셀러 상세창에 요약이 나온다", modal.includes("<PartialCancelSummary"));
  ok("셀러 상세창 타입에 부분취소 칸이 있다", modal.includes("partialCancelledAmount?: number | null"));

  const buyer = read("src/components/shared/BuyerShopOrders.tsx");
  const buyerApi = read("src/app/api/my/shop-orders/route.ts");
  ok("구매자 API 가 부분 환불 누적액을 내려준다", buyerApi.includes("partialCancelledAmount:"));
  ok("구매자 API 가 대기 중인 요청액을 내려준다", buyerApi.includes("pendingPartialCancelAmount:"));
  ok("구매자 API 는 셀러가 적은 사유를 내리지 않는다", !/partialCancelRequests[\s\S]{0,200}reason:\s*true/.test(buyerApi));
  ok("구매자 목록 금액이 최종 결제금액을 보여 준다", buyer.includes("<NetAmount"));
  ok("구매자 결제 상세에 환불 요약이 나온다", /PartialCancelSummary[\s\S]{0,40}tone="buyer"/.test(buyer));
  ok("구매자에게 환불 기간 안내가 나온다", buyer.includes("3~7영업일"));

  console.log("\n── 부분취소가 없는 주문서는 예전과 똑같이 보인다 ──");

  const comp = read("src/components/shared/PartialCancelSummary.tsx");
  ok("요약은 부분취소가 없으면 아무것도 안 그린다", comp.includes("if (!s.hasAny) return null;"));
  ok("금액 칸은 부분취소가 없으면 원래 표시를 그대로 쓴다", comp.includes("if (!s.hasCancelled) return <>{children}</>;"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
