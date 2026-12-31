import { firstParams } from "@/lib/firstParams";
import SubscriptionSwitch from "@/components/buyer/SubscriptionSwitch";

export const dynamic = "force-dynamic";

// K 브랜드몰 쿠폰·추천 링크 → "구독한 셀러가 아니에요" → 구독 바꾸기 (2026-11-28). 바꾼 뒤 쿠폰 화면(?return=)으로 돌아간다.
// 폐쇄몰로 로그인한 계정이 폐쇄몰 밖으로 나가지 않도록 몰 주소 안에 둔다.
export default function MallSubscribeSwitchPage({ searchParams }: { searchParams: { seller?: string; return?: string } }) {
  searchParams = firstParams(searchParams);
  const ret = searchParams.return && /^\/mall(?:[/?#]|$)/.test(searchParams.return) ? searchParams.return.slice(0, 300) : null;
  return (
    <div className="mall-container">
      <SubscriptionSwitch sellerId={searchParams.seller?.slice(0, 60) ?? null} returnTo={ret} fallback="/mall" loginPath="/mall/login" layout="mall" />
    </div>
  );
}
