import { firstParams } from "@/lib/firstParams";
import SubscriptionSwitch from "@/components/buyer/SubscriptionSwitch";

export const dynamic = "force-dynamic";

// 메인 셀러(구독) 바꾸기 (2026-11-28) — ?seller=셀러ID(바로 확인) &return=/돌아갈곳
export default function ChangeMainSellerPage({ searchParams }: { searchParams: { seller?: string; return?: string } }) {
  searchParams = firstParams(searchParams);
  return <SubscriptionSwitch sellerId={searchParams.seller?.slice(0, 60) ?? null} returnTo={searchParams.return?.slice(0, 300) ?? null} fallback="/my" loginPath="/auth/login" />;
}
