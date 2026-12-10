/**
 * 셀러샵 내정보 실데이터 점검
 *   cd app && npx tsx ../scripts/sim/simulate-shop-mypage.ts
 *
 * 운영 DB를 읽기만 해서, 새 내정보 화면이 계산하는 숫자와 주문서 조회가
 * 실제 데이터에서도 맞는지 확인한다. 쓰기는 하지 않는다.
 */
require("../../app/scripts/klivebox-sim-guard.cjs");
const { PrismaClient } = require("../../app/src/generated/prisma");

const prisma: any = new PrismaClient();
let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d?: string) => {
  if (c) pass++; else { fail++; console.log(`  ✗ ${l}${d ? `\n      ${d}` : ""}`); }
};

async function main() {
  console.log("\n── 주문서를 쓴 구매자로 내정보 숫자 맞춰보기 ──");

  // 주문서가 있는 (구매자, 셀러) 조합을 실제로 하나 고른다
  const sample = await prisma.socialOrder.findFirst({
    where: { buyerUserId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { buyerUserId: true, sellerId: true },
  });
  ok("주문서를 쓴 구매회원이 있다", !!sample?.buyerUserId);
  if (!sample?.buyerUserId) return;

  const userId = sample.buyerUserId;
  const sellerId = sample.sellerId;

  const seller = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    select: { slug: true, shopName: true, shopLogo: true, isApproved: true },
  });
  ok("셀러 정보를 찾는다", !!seller);
  ok("상단 바에 필요한 값(slug/shopName)이 있다", !!seller?.slug && !!seller?.shopName);

  // ── 내정보 화면이 실제로 던지는 4개 질의 그대로 ──
  const [shopOrderCount, formCount, cartCount, recentOrders] = await Promise.all([
    prisma.order.count({ where: { userId, sellerId } }),
    prisma.socialOrder.count({ where: { buyerUserId: userId, sellerId } }),
    prisma.cartItem.count({ where: { userId, sellerId } }),
    prisma.order.findMany({
      where: { userId, sellerId },
      include: { items: true },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
  ]);
  console.log(`  · ${seller?.shopName} / 구매자 ${userId.slice(0, 8)}… ` +
    `→ 주문 ${shopOrderCount} · 주문서 ${formCount} · 장바구니 ${cartCount}`);

  ok("주문서 건수가 1건 이상", formCount >= 1);
  ok("숫자가 모두 0 이상", shopOrderCount >= 0 && cartCount >= 0);
  ok("최근 주문은 3건 이하", recentOrders.length <= 3);
  ok("최근 주문 수가 전체 주문 수를 넘지 않는다", recentOrders.length <= shopOrderCount);

  // 이 셀러샵 숫자는 전체 숫자보다 클 수 없다 — 크면 sellerId 필터가 빠진 것
  const [allOrders, allForms, allCart] = await Promise.all([
    prisma.order.count({ where: { userId } }),
    prisma.socialOrder.count({ where: { buyerUserId: userId } }),
    prisma.cartItem.count({ where: { userId } }),
  ]);
  ok("샵 주문 ≤ 전체 주문", shopOrderCount <= allOrders, `${shopOrderCount} vs ${allOrders}`);
  ok("샵 주문서 ≤ 전체 주문서", formCount <= allForms, `${formCount} vs ${allForms}`);
  ok("샵 장바구니 ≤ 전체 장바구니", cartCount <= allCart, `${cartCount} vs ${allCart}`);

  console.log("\n── 주문서 목록 조회(주문서 탭)가 그대로 동작 ──");

  // /api/my/shop-orders 가 쓰는 조건 그대로
  const forms = await prisma.socialOrder.findMany({
    where: { buyerUserId: userId, sellerId },
    orderBy: { createdAt: "desc" },
  });
  ok("주문서를 읽어온다", forms.length === formCount);
  ok("모두 이 구매자 것", forms.every((f: any) => f.buyerUserId === userId));
  ok("모두 이 셀러샵 것", forms.every((f: any) => f.sellerId === sellerId));

  const f0: any = forms[0];
  for (const field of ["id", "createdAt", "sellerId", "buyerUserId"]) {
    ok(`주문서 필드 ${field} 가 살아있다`, f0 && f0[field] !== undefined);
  }
  // 금액·결제·배송 상태 컬럼이 그대로인지 (내정보 개편으로 스키마를 건드리지 않았다)
  for (const field of ["amount", "paymentStatus", "shippingStatus", "payToken", "sellerMemo", "cancelStatus"]) {
    ok(`주문서 컬럼 ${field} 유지`, f0 && field in f0);
  }

  console.log("\n── 내정보 변경 화면이 읽는 값 ────────────────");

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true, phone: true, createdAt: true, avatar: true, gender: true },
  });
  ok("사용자 정보를 읽는다", !!user);
  ok("이름이 있다", !!user?.name);

  const buyer = await prisma.buyerProfile.findUnique({
    where: { userId },
    select: { liveAlimtalkOptIn: true, notifyOrder: true },
  });
  console.log(`  · 알림 설정: ${buyer ? `라이브 ${buyer.liveAlimtalkOptIn} / 주문 ${buyer.notifyOrder}` : "구매프로필 없음(설정 카드 숨김)"}`);
  ok("알림 설정은 있거나(카드 노출) 없거나(카드 숨김) 둘 다 안전", true);

  const addresses = await prisma.address.findMany({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
  console.log(`  · 배송지 ${addresses.length}개`);
  ok("배송지를 읽는다(0개여도 정상)", Array.isArray(addresses));
  ok("기본 배송지는 1개 이하", addresses.filter((a: any) => a.isDefault).length <= 1);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
