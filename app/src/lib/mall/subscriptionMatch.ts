// 쿠폰·추천 링크의 셀러 ↔ 내 구독 셀러 확인 (2026-11-28, K 라이브 박스·K 브랜드몰)
// 구독한 셀러(A)가 아닌 다른 셀러(B)의 쿠폰·추천 링크를 열면, 바로 쓰지 않고 "구독한 셀러가 아니에요"라고 안내한 뒤
// 회원이 B로 구독을 바꾸면(30일에 1번) 그때 쿠폰을 쓸 수 있다. 바꾸지 않으면 상시 판매 가격으로 둘러본다.
// 서버 전용.
import type { PrismaClient } from "@/generated/prisma";
import { lookupCode } from "@/lib/mall/core";
import { getMySubscription, subscriptionReady } from "@/lib/subscription";

export type SubscriptionMismatch = {
  current: { id: string; shopName: string };
  target: { id: string; shopName: string; slug: string };
  canChangeNow: boolean;
  canChangeAt: string; // ISO
};

/** 이 쿠폰·코드의 셀러가 내 구독 셀러와 다르면 그 정보를, 같거나(또는 구독이 없거나) 확인할 수 없으면 null */
export async function subscriptionMismatchForCode(db: PrismaClient, userId: string | null | undefined, rawCode: string | null | undefined): Promise<SubscriptionMismatch | null> {
  if (!userId || !rawCode) return null;
  try {
    if (!(await subscriptionReady(db))) return null;
    const found = await lookupCode(db, rawCode);
    if (found.kind !== "SELLER") return null;
    const mine = await getMySubscription(db, userId);
    if (!mine || mine.sellerId === found.sellerId) return null;
    const [cur, tgt] = await Promise.all([
      db.sellerProfile.findUnique({ where: { id: mine.sellerId }, select: { id: true, shopName: true } }),
      db.sellerProfile.findUnique({ where: { id: found.sellerId }, select: { id: true, shopName: true, slug: true } }),
    ]);
    if (!cur || !tgt) return null;
    return { current: cur, target: tgt, canChangeNow: mine.canChangeAt.getTime() <= Date.now(), canChangeAt: mine.canChangeAt.toISOString() };
  } catch {
    return null;
  }
}

/** 한국 날짜로 "12월 28일" */
export function kstMonthDay(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}
