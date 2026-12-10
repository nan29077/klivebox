// 인플루언서(K 라이브 박스 사용 OFF)는 셀러 기능 화면 대신 폐쇄몰 화면으로 보낸다 (2026-11-22)
// 데이터는 지우지 않는다 — 최고관리자가 'K 라이브 박스 사용'을 켜면 바로 다시 보인다.
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getMallAccount } from "@/lib/mall/accounts";
import { SELLER_NO_APPROVAL } from "@/lib/accountLabels";

export async function isInfluencerOnly(userId: string | null | undefined): Promise<boolean> {
  // 2026-11-24 인플루언서도 셀러로 통합 — 셀러 기능 제한 없음
  if (SELLER_NO_APPROVAL) return false;
  const acc = await getMallAccount(prisma, userId);
  return acc?.type === "INFLUENCER" && !acc.kliveboxEnabled;
}

export async function guardKlivebox() {
  const session = await auth();
  if (session?.user?.role === "SELLER" && (await isInfluencerOnly(session.user.id))) redirect("/seller/mall");
}

/** 셀러샵(SellerProfile.id)이 인플루언서(셀러 승인 전) 것인지 — 공개 셀러샵을 막을 때 쓴다 */
export async function isInfluencerShop(sellerId: string | null | undefined): Promise<boolean> {
  if (!sellerId) return false;
  const sp = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true } }).catch(() => null);
  return sp ? isInfluencerOnly(sp.userId) : false;
}
