/**
 * 셀러샵 이탈 링크 검사
 *
 *   cd app && npx tsx ../scripts/tests/shop-no-escape.test.ts
 *
 * 구매자가 셀러샵에 들어오면 어떤 버튼을 눌러도 셀러샵 안에 머물러야 한다.
 * 셀러샵은 그 셀러만의 독립된 공간이라, 메인 사이트로 나가는 순간
 * 다른 셀러 상품과 메인 홈이 노출되어 셀러샵의 의미가 사라진다.
 *
 * 실제로 이런 일이 있었다 — 하단 메뉴의 '내정보'가 메인 마이페이지(/my)로 가고,
 * 셀러샵 내정보 안에도 메인으로 나가는 링크가 8개 있었다.
 * 기능을 추가하다 실수로 다시 생기지 않도록 파일을 훑어 자동으로 잡는다.
 */

import * as fs from "fs";
import * as path from "path";

const APP = path.resolve(__dirname, "../../app");

/** 검사할 파일 — 셀러샵 안에서만 쓰이는 것들 */
const TARGETS = [
  "src/app/(public)/shop",
  "src/components/shared/SellerShopBottomNav.tsx",
  "src/components/shared/SellerShopHeader.tsx",
  "src/components/shared/SellerShopFooter.tsx",
  "src/components/shared/SellerShopTabs.tsx",
];

/**
 * 셀러샵에서 나가면 안 되는 주소.
 * 앞부분만 봐도 메인 사이트인지 알 수 있는 것들.
 */
const FORBIDDEN = [
  "/my",         // 메인 마이페이지 (/my, /my/orders, /my/settings …)
  "/cart",       // 메인 장바구니
  "/search",
  "/sellers",
  "/live",
  "/campaigns",
  "/content",
  "/packages",
  "/become-seller",
  "/seller-apply",
];

/**
 * 예외로 허용하는 주소.
 *  - 셀러샵 안(/shop/...)
 *  - 결제 흐름 — 한 번 들어가면 끝나는 화면이라 메인을 헤맬 여지가 없고,
 *    결제 로직을 셀러샵용으로 복제하는 것이 훨씬 위험하다.
 *  - 로그인 — 돌아올 주소(callbackUrl)를 셀러샵으로 주고 있다.
 */
const ALLOWED_PREFIXES = ["/shop/", "/pay/", "/checkout", "/auth/", "/o/", "/api/"];

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

function walk(p: string, out: string[] = []): string[] {
  const abs = path.join(APP, p);
  if (!fs.existsSync(abs)) return out;
  const st = fs.statSync(abs);
  if (st.isFile()) {
    if (/\.(tsx|ts)$/.test(abs)) out.push(p);
    return out;
  }
  for (const name of fs.readdirSync(abs)) {
    walk(path.join(p, name), out);
  }
  return out;
}

/** 소스에서 이동 주소를 뽑아낸다 (href / router.push / redirect / window.location) */
function extractLinks(src: string): { line: number; url: string }[] {
  const found: { line: number; url: string }[] = [];
  const patterns = [
    /href\s*=\s*["'`]([^"'`$]+)["'`]/g,           // href="/my"
    /router\.(?:push|replace)\(\s*["'`]([^"'`$]+)["'`]/g,
    /redirect\(\s*["'`]([^"'`$]+)["'`]/g,
    /window\.location\.href\s*=\s*["'`]([^"'`$]+)["'`]/g,
  ];
  const lines = src.split("\n");
  lines.forEach((line, i) => {
    // 주석 줄은 건너뛴다 (설명에 경로가 적혀 있을 수 있다)
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
    for (const re of patterns) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line))) {
        const url = m[1];
        if (url.startsWith("/")) found.push({ line: i + 1, url });
      }
    }
  });
  return found;
}

function isForbidden(url: string): boolean {
  const clean = url.split("?")[0].split("#")[0];
  if (clean === "/") return true; // 메인 홈
  if (ALLOWED_PREFIXES.some((p) => clean.startsWith(p))) return false;
  return FORBIDDEN.some((f) => clean === f || clean.startsWith(f + "/"));
}

function main() {
  console.log("\n── 셀러샵 파일에서 메인으로 나가는 링크 찾기 ──");

  const files: string[] = [];
  for (const t of TARGETS) walk(t, files);
  ok(`검사 대상 파일이 있다 (${files.length}개)`, files.length > 0);

  const offenders: string[] = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(APP, f), "utf-8");
    for (const { line, url } of extractLinks(src)) {
      if (isForbidden(url)) offenders.push(`${f}:${line}  →  ${url}`);
    }
  }

  ok(
    "셀러샵에서 메인 사이트로 나가는 링크가 없다",
    offenders.length === 0,
    offenders.length ? offenders.map((o) => `· ${o}`).join("\n      ") : undefined,
  );

  console.log("\n── 하단 메뉴가 모두 셀러샵 안을 가리킨다 ─────");

  const navSrc = fs.readFileSync(
    path.join(APP, "src/components/shared/SellerShopBottomNav.tsx"), "utf-8",
  );
  ok("샵 홈 또는 주문서로 이동", navSrc.includes('label: orderFormHome ? "주문서" : "홈"') && navSrc.includes('href: `/shop/${sellerSlug}`'));
  for (const label of ["장바구니", "주문내역", "내정보"]) {
    ok(`${label} 메뉴가 있다`, navSrc.includes(`label: "${label}"`));
  }
  ok("메인 마이페이지(/my)로 가지 않는다", !/href:\s*["']\/my/.test(navSrc));
  ok("메인 장바구니(/cart)로 가지 않는다", !/href:\s*["']\/cart["']/.test(navSrc));
  ok("모든 항목이 shopPath 기준", (navSrc.match(/href:\s*`?\$\{?shopPath/g) || []).length >= 3);

  console.log("\n── 셀러샵 전용 페이지가 모두 있다 ────────────");

  for (const [p, label] of [
    ["src/app/(public)/shop/[slug]/page.tsx", "셀러샵 홈"],
    ["src/app/(public)/shop/[slug]/my/page.tsx", "셀러샵 내정보"],
    ["src/app/(public)/shop/[slug]/orders/page.tsx", "셀러샵 주문내역"],
    ["src/app/(public)/shop/[slug]/cart/page.tsx", "셀러샵 장바구니"],
    ["src/app/(public)/shop/[slug]/order/page.tsx", "주문서 작성"],
    ["src/app/(public)/shop/[slug]/settings/page.tsx", "셀러샵 내정보 변경"],
    ["src/app/(public)/shop/[slug]/addresses/page.tsx", "셀러샵 배송지 관리"],
  ] as const) {
    ok(`${label} 페이지 존재`, fs.existsSync(path.join(APP, p)));
  }

  console.log("\n── 셀러샵 페이지는 하단 네비를 달고 있다 ─────");

  const CHROME_PAGES = [
    "src/app/(public)/shop/[slug]/my/page.tsx",
    "src/app/(public)/shop/[slug]/orders/page.tsx",
    "src/app/(public)/shop/[slug]/cart/page.tsx",
    "src/app/(public)/shop/[slug]/settings/page.tsx",
    "src/app/(public)/shop/[slug]/addresses/page.tsx",
  ];
  for (const p of CHROME_PAGES) {
    const src = fs.readFileSync(path.join(APP, p), "utf-8");
    ok(`${path.basename(path.dirname(p))} — 셀러샵 하단 네비 사용`,
      src.includes("SellerShopBottomNav"));
  }

  console.log("\n── 셀러샵 페이지는 상단 바를 달고 있다 ───────");

  // 상단 바가 없으면 페이지 제목이 sticky top-14 로 떠서 위쪽이 빈 채로 보인다.
  // (공통 헤더는 /shop/* 에서 숨겨지므로 각 페이지가 직접 달아야 한다)
  for (const p of CHROME_PAGES) {
    const src = fs.readFileSync(path.join(APP, p), "utf-8");
    ok(`${path.basename(path.dirname(p))} — 셀러샵 상단 바 사용`,
      src.includes("SellerShopHeader"));
  }

  // 상단 바 높이는 h-14(56px). 페이지 제목의 sticky 위치가 어긋나면 겹치거나 뜬다.
  const headerSrc = fs.readFileSync(
    path.join(APP, "src/components/shared/SellerShopHeader.tsx"), "utf-8",
  );
  ok("상단 바가 sticky top-0", /sticky\s+top-0/.test(headerSrc));
  ok("상단 바 높이가 h-14", /h-14/.test(headerSrc));
  for (const p of CHROME_PAGES) {
    const src = fs.readFileSync(path.join(APP, p), "utf-8");
    ok(`${path.basename(path.dirname(p))} — 제목 줄이 top-12 로 남아있지 않다`,
      !/sticky\s+top-12/.test(src));
  }

  console.log("\n── 셀러샵 내정보에 상담 흔적이 없다 ──────────");

  // 예전 '상담 내역 / AI 상담 요약본'은 K 라이브 박스와 무관한 잔재였다. 다시 들어오면 안 된다.
  const mySrc = fs.readFileSync(
    path.join(APP, "src/app/(public)/shop/[slug]/my/page.tsx"), "utf-8",
  );
  // 주석(제거한 이유 설명)에는 '상담'이 남아 있으므로 화면에 나가는 코드만 본다.
  const myCode = mySrc
    .split("\n")
    .filter((l) => {
      const t = l.trim();
      return !(t.startsWith("//") || t.startsWith("*") || t.startsWith("/*"));
    })
    .join("\n");
  for (const needle of ["상담 내역", "AI 상담", "상담 횟수", "상담 상품", "점집"]) {
    ok(`'${needle}' 문구가 없다`, !myCode.includes(needle));
  }
  ok("라이브 채팅(AI 요약) 조회가 없다", !myCode.includes("liveChatMessage"));
  for (const [needle, label] of [
    ["주문 내역", "주문 내역 메뉴"],
    ["내 주문서", "주문서 메뉴"],
    ["장바구니", "장바구니 메뉴"],
    ["배송지 관리", "배송지 관리 메뉴"],
    ["내정보 변경", "내정보 변경 메뉴"],
  ] as const) {
    ok(`${label}가 있다`, mySrc.includes(needle));
  }

  console.log("\n── 판정 규칙 자체 점검 ───────────────────────");

  ok("메인 마이페이지는 금지", isForbidden("/my"));
  ok("메인 주문내역은 금지", isForbidden("/my/orders"));
  ok("쿼리가 붙어도 금지", isForbidden("/my/orders?tab=forms"));
  ok("메인 장바구니는 금지", isForbidden("/cart"));
  ok("메인 홈은 금지", isForbidden("/"));
  ok("셀러샵 안은 허용", !isForbidden("/shop/haneul-pick/my"));
  ok("결제창은 허용", !isForbidden("/pay/form/abc123"));
  ok("결제 화면은 허용", !isForbidden("/checkout"));
  ok("로그인은 허용", !isForbidden("/auth/login?callbackUrl=/shop/x"));
  ok("주문서 단축주소는 허용", !isForbidden("/o/haneul-pick"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
