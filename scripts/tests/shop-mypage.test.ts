/**
 * 셀러샵 내정보 배선 검사
 *
 *   cd app && npx tsx ../scripts/tests/shop-mypage.test.ts
 *
 * 셀러샵 내정보를 마이페이지 형태로 새로 짜면서 두 가지가 걱정된다.
 *   1) 주문서(계좌·카드) 로직을 건드리지 않았는가 — 돈이 걸린 화면이라 조용히 어긋나면 안 된다.
 *   2) 내정보 기능(프로필·알림·배송지)이 실제로 연결돼 있는가 — 껍데기만 바뀌고
 *      저장이 안 되면 구매자는 바꾼 줄 알고 넘어간다.
 * 화면을 눈으로 보지 않아도 배선이 끊겼는지 파일에서 잡아낸다.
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

const SHOP_MY = "src/app/(public)/shop/[slug]/my/page.tsx";
const SHOP_SETTINGS = "src/app/(public)/shop/[slug]/settings/page.tsx";
const SHOP_ADDRESSES = "src/app/(public)/shop/[slug]/addresses/page.tsx";
const SHOP_ORDERS = "src/app/(public)/shop/[slug]/orders/page.tsx";
const MAIN_SETTINGS = "src/app/(public)/my/settings/page.tsx";

function main() {
  console.log("\n── 주문서 로직은 그대로인가 ──────────────────");

  // 주문서 판정·표시 규칙이 사는 파일들. 내정보 개편으로 여기를 건드릴 이유가 없다.
  for (const p of [
    "src/components/shared/BuyerShopOrders.tsx",
    "src/lib/shopOrderForm.ts",
    "src/lib/shopOrderFilter.ts",
    "src/lib/buyerOrderNotify.ts",
    "src/app/api/my/shop-orders/route.ts",
    "src/app/api/my/shop-orders/pending/route.ts",
    "src/app/api/social-orders/[id]/route.ts",
  ]) {
    ok(`${path.basename(p)} 존재`, exists(p));
  }

  // 구매자가 주문서를 보는 자리는 셀러샵 주문내역의 '주문서' 탭 하나로 모았다.
  const ordersSrc = read(SHOP_ORDERS);
  ok("주문내역에 주문서 화면(BuyerShopOrders)이 붙어 있다", ordersSrc.includes("BuyerShopOrders"));
  ok("주문서 탭은 이 셀러샵 것만 넘긴다(sellerId)", /sellerId=\{seller\.id\}/.test(ordersSrc));
  ok("앱 알림 딥링크용 focus 를 그대로 넘긴다", /focusId=\{focusId\}/.test(ordersSrc));
  ok("주문서 건수는 buyerUserId + sellerId 로 센다",
    /buyerUserId:\s*userId/.test(ordersSrc) && /sellerId:\s*seller\.id/.test(ordersSrc));

  // 앱 알림이 가리키는 주소가 살아 있어야 클릭 시 주문서로 간다.
  const notify = read("src/lib/buyerOrderNotify.ts");
  ok("알림 링크가 주문서 탭을 가리킨다", /tab=forms/.test(notify) && /focus=/.test(notify));

  const mySrc = read(SHOP_MY);
  ok("내정보에서 주문서로 가는 길이 있다", mySrc.includes("orders?tab=forms"));
  ok("주문서 건수를 socialOrder 로 센다", mySrc.includes("socialOrder.count"));

  console.log("\n── 내정보 기능이 실제로 연결돼 있는가 ─────────");

  const setSrc = read(SHOP_SETTINGS);
  const mainSetSrc = read(MAIN_SETTINGS);

  // 메인 설정과 '같은' 공용 폼을 쓴다 — 복제하면 한쪽만 고쳐지는 사고가 난다.
  for (const c of ["BuyerProfileEditForm", "AvatarPicker", "BuyerNotificationSettings"]) {
    ok(`내정보 변경 — ${c} 사용`, setSrc.includes(c));
    ok(`메인 설정도 같은 ${c} 사용(복제 아님)`, mainSetSrc.includes(c));
  }

  // 폼이 부르는 API 가 실제로 있어야 저장이 된다.
  const wiring: [string, string, string][] = [
    ["src/components/shared/BuyerProfileEditForm.tsx", "/api/user/profile", "src/app/api/user/profile/route.ts"],
    ["src/components/shared/BuyerNotificationSettings.tsx", "/api/buyer/notification-settings", "src/app/api/buyer/notification-settings/route.ts"],
    ["src/app/(public)/my/addresses/AddressesClient.tsx", "/api/addresses", "src/app/api/addresses/route.ts"],
  ];
  for (const [comp, url, route] of wiring) {
    ok(`${path.basename(comp)} → ${url} 호출`, read(comp).includes(url));
    ok(`${url} 라우트 존재`, exists(route));
  }

  // 이 API 들은 로그인만 보면 되고 경로(메인/셀러샵)를 가리지 않아야 셀러샵에서도 저장된다.
  for (const route of [
    "src/app/api/user/profile/route.ts",
    "src/app/api/buyer/notification-settings/route.ts",
    "src/app/api/addresses/route.ts",
  ]) {
    const s = read(route);
    ok(`${path.basename(path.dirname(route))} API — 세션만 확인(경로 제한 없음)`,
      s.includes("await auth()") && !s.includes("/shop/") && !s.includes("referer"));
  }

  console.log("\n── 배송지 화면은 한 벌을 나눠 쓴다 ────────────");

  const addrSrc = read(SHOP_ADDRESSES);
  ok("셀러샵 배송지 — 메인과 같은 AddressesClient 재사용", addrSrc.includes("AddressesClient"));
  ok("뒤로가기가 셀러샵 안을 가리킨다", /backHref=\{`\/shop\/\$\{slug\}\/my`\}/.test(addrSrc));
  ok("상단 바 높이에 맞춘 위치를 넘긴다", addrSrc.includes('stickyTopClass="top-14"'));

  const clientSrc = read("src/app/(public)/my/addresses/AddressesClient.tsx");
  ok("AddressesClient 가 backHref 를 받는다", /backHref\?:\s*string/.test(clientSrc));
  ok("AddressesClient 가 stickyTopClass 를 받는다", /stickyTopClass\?:\s*string/.test(clientSrc));
  ok("메인은 기본값(top-12)이 유지된다", /stickyTopClass\s*=\s*"top-12"/.test(clientSrc));
  ok("backHref 가 없으면 예전처럼 뒤로가기", clientSrc.includes("router.back()"));
  ok("메인 배송지 페이지는 그대로", !read("src/app/(public)/my/addresses/page.tsx").includes("backHref"));

  console.log("\n── 내정보에서 각 기능으로 갈 수 있는가 ────────");

  for (const [needle, label] of [
    ["/orders`", "주문 내역"],
    ["orders?tab=forms", "내 주문서"],
    ["/cart`", "장바구니"],
    ["/addresses`", "배송지 관리"],
    ["/settings`", "내정보 변경"],
  ] as const) {
    ok(`${label} 링크가 있다`, mySrc.includes(needle));
  }
  ok("로그아웃이 셀러샵 전용(ShopLogoutButton)", mySrc.includes("ShopLogoutButton"));
  const logoutSrc = read("src/components/shared/ShopLogoutButton.tsx");
  ok("로그아웃 후에도 셀러샵으로 돌아온다", /window\.location\.href\s*=\s*`\/shop\//.test(logoutSrc));

  console.log("\n── 숫자는 모두 이 셀러샵 기준인가 ─────────────");

  ok("상품 주문 수 — sellerId 로 제한", /order\.count\(\{ where: \{ userId, sellerId: seller\.id \} \}\)/.test(mySrc));
  ok("주문서 수 — sellerId 로 제한", /socialOrder\.count\(\{ where: \{ buyerUserId: userId, sellerId: seller\.id \} \}\)/.test(mySrc));
  ok("장바구니 수 — sellerId 로 제한", /cartItem\.count\(\{ where: \{ userId, sellerId: seller\.id \} \}\)/.test(mySrc));
  ok("전체 주문 수(_count.orders)를 쓰지 않는다", !mySrc.includes("_count"));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
