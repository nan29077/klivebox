/**
 * 주문서 상품등록방식 — 셀러 설정이 구매자 화면에 그대로 닿는지 검사
 *
 *   cd app && npx tsx ../scripts/tests/quick-product-mode.test.ts
 *
 * 실제로 이런 일이 있었다.
 *   셀러가 '간편 상품 선택' 으로 바꾸고 초록 메시지까지 받았는데,
 *   구매자 주문서에는 '상품명 직접 입력' 칸이 떴다.
 *   원인은 두 겹이었다.
 *     1) 간편 상품 셀러만 세션 확인(auth)을 거치는데 그게 실패하면 조회가 통째로 500 이 됐다.
 *        (미입력·직접입력 셀러는 그 전에 응답해서 멀쩡했다 — 그래서 간편 상품만 고장 나 보였다)
 *     2) 구매자 화면이 그 실패를 조용히 '직접 입력' 으로 바꿔 보여줘서 원인을 감췄다.
 * 같은 일이 다시 생기지 않도록 파일을 훑어 규칙을 확인한다.
 */

import * as fs from "fs";
import * as path from "path";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");
const exists = (p: string) => fs.existsSync(path.join(APP, p));

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

function main() {
  console.log("\n── 조회가 세션 때문에 통째로 실패하지 않는가 ──");

  const api = read("src/app/api/seller/quick-products/route.ts");
  // auth() 는 그 자리에서 예외를 던지기도 한다. 그것이 500 이 되면 안 된다.
  ok("세션 확인을 try 로 감쌌다", /try\s*\{[\s\S]{0,200}await auth\(\)[\s\S]{0,200}\}\s*catch/.test(api));
  ok("세션을 못 읽으면 비로그인으로 본다", /catch\s*\{[\s\S]{0,80}viewerId\s*=\s*null/.test(api));
  ok("전체 공개 상품은 그래도 내려간다", api.includes("isAllFans: true"));
  // ★ 응답에 필드가 늘어도(예: 배송비 기준액) 깨지지 않게, 글자 그대로가 아니라
  //   "두 갈래 응답 모두에 mode 가 들어 있는가" 로 본다.
  ok("설정값(mode)은 항상 응답에 담긴다",
    /return NextResponse\.json\(\{\s*mode,/.test(api) &&
    api.includes("NextResponse.json({ mode, products: [] })"));

  console.log("\n── 구매자 화면이 실패를 감추지 않는가 ────────");

  const form = read("src/components/shared/ShopOrderForm.tsx");
  ok("실패를 표시할 상태가 있다", form.includes("modeFailed"));
  ok("실패하면 설정값을 비운다(엉뚱한 칸을 그리지 않는다)", form.includes("setProductMode(null)"));
  ok("한 번 더 시도한다", form.includes("attempt < 1"));
  ok("다시 시도 버튼이 있다", form.includes("다시 시도"));
  ok("실패 상태에서는 제출을 막는다",
    /if\s*\(modeFailed\)\s*\{[\s\S]{0,160}return;/.test(form));
  ok("mode 가 문자열인지 확인한다", form.includes('typeof d?.mode !== "string"'));
  // ★ 예전 코드로 되돌아가면 같은 사고가 난다
  ok("실패 시 TEXT 로 조용히 떨어지지 않는다",
    !/catch[\s\S]{0,120}setProductMode\(PRODUCT_INPUT_MODE\.TEXT\)/.test(form));

  console.log("\n── 세 가지 방식이 각각 맞는 칸을 그리는가 ────");

  ok("직접 입력일 때만 상품명 칸", /\{isTextMode && \(/.test(form));
  ok("간편 상품일 때만 상품 선택", /\{isQuickMode && tab && \(/.test(form));
  ok("직접 입력 여부 판정", form.includes("productMode === PRODUCT_INPUT_MODE.TEXT"));
  ok("간편 상품 여부 판정", form.includes("productMode === PRODUCT_INPUT_MODE.QUICK"));
  // 미입력(NONE)은 두 조건 모두 거짓이라 아무 칸도 그리지 않는다
  ok("미입력은 별도 분기 없이 아무 칸도 안 그린다",
    !form.includes("PRODUCT_INPUT_MODE.NONE &&"));

  console.log("\n── 팝업 · 바텀시트 ──────────────────────────");

  ok("팝업 부품이 있다", exists("src/components/shared/QuickProductModal.tsx"));
  const quickModal = read("src/components/shared/QuickProductModal.tsx");
  ok("간편상품 창은 공용 모달의 2xl 크기로 열린다", /<Modal[\s\S]*?size="2xl"/.test(quickModal));
  const modal = read("src/components/ui/Modal.tsx");
  ok("모바일은 아래, PC 는 가운데", modal.includes("items-end sm:items-center"));
  ok("모바일은 위만 둥글게, PC 는 전체 둥글게", modal.includes("rounded-t-2xl sm:rounded-2xl"));
  ok("PC 폭을 넉넉히 잡는다", modal.includes("sm:max-w-3xl"));
  // ★ 상단 잘림 방지 — 실제로 겪었던 문제다
  ok("실제 보이는 높이(dvh)를 쓴다", modal.includes('max-h-[90dvh]'));
  ok("미지원 브라우저용 vh 도 남겨 둔다", modal.includes("max-h-[90vh]"));
  ok("제목 줄을 고정한다(flex-none)", /(?:shrink-0[^\n]*border-b|border-b[^\n]*shrink-0)/.test(modal));
  ok("내용만 스크롤된다", modal.includes("flex-1 min-h-0 overflow-y-auto"));
  ok("하단 안전영역을 비운다", modal.includes("env(safe-area-inset-bottom"));
  ok("닫기 버튼이 있다", modal.includes('aria-label="닫기"'));
  ok("Esc 로 닫힌다", modal.includes('e.key !== "Escape"'));
  ok("열려 있는 동안 뒤 화면이 스크롤되지 않는다", modal.includes('document.body.style.overflow = "hidden"'));
  ok("스크린리더용 표시", modal.includes('role="dialog"') && modal.includes('aria-modal="true"'));

  console.log("\n── 주문 관리에서 바로 열리는가 ──────────────");

  const tabs = read("src/components/shared/SellerOrdersTabs.tsx");
  ok("팝업을 띄운다", tabs.includes("<QuickProductModal"));
  ok("페이지로 이동하지 않는다", !/href="\/seller\/quick-products"/.test(tabs));
  ok("버튼으로 연다", tabs.includes("setQuickProductOpen(true)"));

  console.log("\n── 남겨 둔 페이지도 쓸 만한가 ───────────────");

  const page = read("src/app/(dashboard)/seller/quick-products/page.tsx");
  ok("돌아갈 버튼이 있다", page.includes("주문 관리로 돌아가기"));
  ok("주문 관리로 간다", page.includes('href="/seller/orders"'));
  // 주석에는 옛 값이 설명으로 남아 있으므로 실제 className 만 본다
  ok("좁은 폭(max-w-3xl)으로 감싸지 않는다", !/className="max-w-3xl"/.test(page));
  ok("넓게 쓴다", /className="max-w-5xl"/.test(page));

  console.log("\n── 같은 설명이 두 벌로 갈라지지 않는가 ──────");

  ok("안내문이 공용 부품으로 있다", exists("src/components/shared/QuickProductGuide.tsx"));
  const guide = read("src/components/shared/QuickProductGuide.tsx");
  ok("안내문 내용이 여기 있다", guide.includes("간편 상품 선택"));
  ok("페이지가 공용 안내문을 쓴다", page.includes("QuickProductGuide"));
  ok("팝업도 같은 안내문을 쓴다", quickModal.includes("QuickProductGuide"));
  ok("페이지에 안내문이 복사돼 있지 않다", !page.includes("이 기능은 이렇게 동작합니다"));

  console.log("\n── 구매자 명단 조회 ─────────────────────────");

  ok("명단 API 가 있다", exists("src/app/api/seller/quick-products/fans/route.ts"));
  const fansApi = read("src/app/api/seller/quick-products/fans/route.ts");
  ok("로그인 확인", fansApi.includes("로그인이 필요합니다"));
  ok("셀러만", fansApi.includes('!== "SELLER"'));
  ok("본인 셀러 프로필로 조회", fansApi.includes("sellerProfile.findUnique"));
  ok("공용 로직을 쓴다", fansApi.includes("loadQuickProductFans"));
  ok("팝업은 열 때만 부른다", quickModal.includes("if (fans === null) void loadFans()"));

  // ★ 이름이 비슷한 기존 파일을 덮어쓰지 않았는지 — 실제로 한 번 덮어쓸 뻔했다
  ok("팬 수 집계 파일이 그대로 있다", exists("src/lib/sellerFans.ts"));
  const sellerFans = read("src/lib/sellerFans.ts");
  ok("getSellerFanCount 가 살아 있다", sellerFans.includes("export async function getSellerFanCount"));
  ok("syncSellerFanCount 가 살아 있다", sellerFans.includes("export async function syncSellerFanCount"));
  ok("명단 조회는 별도 파일에 있다", exists("src/lib/quickProductFans.ts"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
