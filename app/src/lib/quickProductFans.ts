/**
 * 간편 상품의 '지정 구매자' 후보 명단.
 *
 * 셀러가 상품을 특정 구매자에게만 보이게 할 때 고르는 목록이다.
 * 예전에는 셀러 페이지(서버 컴포넌트) 안에만 있어서, 같은 명단이 필요한
 * 팝업에서는 쓸 수 없었다. 한 곳에 모아 페이지와 API 가 같은 결과를 쓰게 한다.
 *
 * 네 갈래에서 모은다 — 어느 하나만으로는 빠지는 사람이 생긴다.
 *   팔로워 · 추천으로 들어온 구매자 · 주력팬 · 이 셀러에게 주문서를 낸 구매자
 * 특히 마지막이 중요하다. 팔로우는 안 하고 주문서만 쓴 사람이 실제로 많다.
 *
 * (이름이 비슷한 lib/sellerFans.ts 는 '팬 수 집계' 용으로 쓰임이 다르다)
 */
import { prisma } from "@/lib/prisma";

export interface QuickProductFan {
  userId: string;
  name: string;
  email: string | null;
  phone: string | null;
}

/** 주문서를 낸 구매자를 몇 명까지 훑을지 */
const ORDER_BUYER_LIMIT = 1000;

export async function loadQuickProductFans(sellerProfileId: string): Promise<QuickProductFan[]> {
  const seller = await prisma.sellerProfile.findUnique({
    where: { id: sellerProfileId },
    select: {
      id: true,
      followers: {
        select: { buyer: { select: { user: { select: { id: true, name: true, email: true, phone: true } } } } },
      },
      referredBuyers: {
        select: { user: { select: { id: true, name: true, email: true, phone: true } } },
      },
      fans: {
        select: { user: { select: { id: true, name: true, email: true, phone: true } } },
      },
    },
  });
  if (!seller) return [];

  const orderBuyers = await prisma.socialOrder.findMany({
    where: { sellerId: seller.id, buyerUserId: { not: null } },
    select: { buyerUserId: true },
    distinct: ["buyerUserId"],
    take: ORDER_BUYER_LIMIT,
  });
  const orderBuyerIds = orderBuyers
    .map((o) => o.buyerUserId)
    .filter((v): v is string => !!v);
  const orderBuyerUsers = orderBuyerIds.length
    ? await prisma.user.findMany({
        where: { id: { in: orderBuyerIds } },
        select: { id: true, name: true, email: true, phone: true },
      })
    : [];

  // userId 로 중복을 없앤다 — 여러 갈래에 같은 사람이 들어 있다
  const map = new Map<string, QuickProductFan>();
  const push = (u: { id: string; name: string; email: string | null; phone: string | null } | null | undefined) => {
    if (!u?.id || map.has(u.id)) return;
    map.set(u.id, { userId: u.id, name: u.name, email: u.email, phone: u.phone });
  };
  seller.followers.forEach((f) => push(f.buyer?.user));
  seller.referredBuyers.forEach((b) => push(b.user));
  seller.fans.forEach((b) => push(b.user));
  orderBuyerUsers.forEach((u) => push(u));

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "ko-KR"));
}
