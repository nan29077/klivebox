import type { Metadata } from "next";
import { Suspense } from "react";
import { MallShortGrid } from "@/components/mall/MallShorts";
import { getViewer } from "@/lib/mall/server";
import { getMallShortFeed } from "@/lib/shortform/feed";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "숏폼 · K 브랜드몰" },
  description: "셀러가 추천하는 상품을 짧은 영상으로 만나보세요.",
  robots: { index: false, follow: false },
};
// 카테고리·라이브 화면의 "숏폼" — 관리자가 승인한 몰 숏폼을 카드로 모아 보여준다(누구나 시청, 구매는 회원가).
export default async function MallShortsPage() {
  const [feed, viewer] = await Promise.all([getMallShortFeed(), getViewer()]);
  return (
    <Suspense>
      <MallShortGrid shorts={feed.shorts} demo={feed.demo} isMember={!!viewer.member} loggedIn={!!viewer.user} rate={viewer.discountRate} />
    </Suspense>
  );
}
