import type { Metadata } from "next";
import { redirect } from "next/navigation";
import CouponLanding from "@/components/mall/CouponLanding";
import { getViewer } from "@/lib/mall/server";
import { prisma } from "@/lib/prisma";
import { subscriptionMismatchForCode } from "@/lib/mall/subscriptionMatch";
import SubscriptionMismatchView from "@/components/buyer/SubscriptionMismatchView";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "나를 위한 전용 쿠폰",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function CouponPage({ params }: { params: { token: string } }) {
  // 이미 등록된 계정(셀러·크루)으로 쿠폰 링크를 열면 몰 홈으로 (2026-11-25)
  const { member, user } = await getViewer().catch(() => ({ member: null, user: null }));
  // 2026-11-28 구독한 셀러가 아닌 셀러의 쿠폰이면 안내 → 구독을 바꾸면 이 쿠폰 화면으로 돌아온다
  const token = params.token.slice(0, 64);
  const mismatch = user && member?.entryType !== "SELF" ? await subscriptionMismatchForCode(prisma, user.id, token) : null;
  if (mismatch) return <SubscriptionMismatchView info={mismatch} returnTo={`/mall/coupon/${encodeURIComponent(token)}`} switchBase="/mall/subscribe/switch" browseHref="/mall" />;
  if (member && member.entryType !== "NONE") redirect("/mall?crew=" + (member.entryType === "SELF" ? "seller" : "member"));
  return <CouponLanding token={params.token} />;
}
