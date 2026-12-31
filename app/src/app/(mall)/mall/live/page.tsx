import { firstParams } from "@/lib/firstParams";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MallShortsFull } from "@/components/mall/MallShorts";
import { getMallShortFeed } from "@/lib/shortform/feed";
import { getViewer } from "@/lib/mall/server";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "K 브랜드몰 LIVE · 지금 만나는 K 라이브 박스 라이브" },
  description:
    "K 라이브 박스 자체 송출로 진행 중인 라이브를 K 브랜드몰에서 만나보세요.",
  robots: { index: false, follow: false },
};
export default async function MallLivePage({
  searchParams,
}: {
  searchParams: { watch?: string; tab?: string };
}) {
  searchParams = firstParams(searchParams);
  // 숏폼 탭: 누구나 볼 수 있다(구매만 회원가). 라이브 전체 송출 화면과 달리 회원 제한 없음.
  if (searchParams.tab === "shorts") {
    const [shortFeed, v] = await Promise.all([getMallShortFeed(), getViewer()]);
    return (
      <MallShortsFull
        shorts={shortFeed.shorts}
        demo={shortFeed.demo}
        isMember={!!v.member}
        loggedIn={!!v.user}
        rate={v.discountRate}
        initialCode={(searchParams.watch ?? "").slice(0, 64)}
      />
    );
  }
  // 라이브 전체 송출 화면은 2026-11-23 본 사이트(K 라이브 박스) 라이브로 옮겼다. 숏폼(위)만 폐쇄몰에 남는다.
  // 2026-11-24 사이트 분리 — 본 사이트로 보내지 않고 몰 숏폼으로
  redirect("/mall/shorts");
}
