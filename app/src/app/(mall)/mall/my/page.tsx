import { redirect } from "next/navigation";
import { Suspense } from "react";
import MyView from "@/components/mall/MyView";
import MallAccountCard, { type MallAccountKind } from "@/components/mall/MallAccountCard";
import { prisma } from "@/lib/prisma";
import { getMallAccount } from "@/lib/mall/accounts";
import { getMallRates, getSessionUser, mallReady } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

export default async function MallMy() {
  const user = await getSessionUser();
  if (!user) redirect("/mall/login?callbackUrl=/mall/my");
  // 셀러: 위쪽 '마이' 버튼은 관리 대시보드로 가지만, 이 화면에서는 본인 구매 주문·포인트·문의를 본다 (2026-11-25)
  // (예전에는 대시보드로 돌려보내서 셀러 본인 주문·고객센터를 볼 곳이 없었다)
  const [rates, ready, acc] = await Promise.all([getMallRates(), mallReady(), getMallAccount(prisma, user.id).catch(() => null)]);
  // 계정 유형별 바로가기 (2026-11-23)
  const kind: MallAccountKind =
    user.role === "SUPER_ADMIN" ? "ADMIN"
    : user.role === "NODE" ? "DISTRIBUTOR"
    : user.role === "MIDDLE_ADMIN" ? "PARTNER"
    : user.role === "BRAND_ADMIN" ? "BRAND"
    : user.role === "SELLER" ? (acc?.type === "INFLUENCER" && !acc.kliveboxEnabled ? "INFLUENCER" : "SELLER")
    : "MEMBER";
  return (
    <div className="mall-container mall-my-page pt-8">
      <MallAccountCard kind={kind} sellerRequested={!!acc?.sellerRequestedAt} />
      <Suspense>
        <MyView
          userName={user.name}
          crewPointRate={rates.crewPointRate}
          crewDiscountRate={rates.crewDiscountRate}
          demo={!ready}
        />
      </Suspense>
    </div>
  );
}
