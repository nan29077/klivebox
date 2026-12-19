import { channelSlotIds } from "@/lib/liveChannel";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import MiddleSellerManagementClient from "@/components/middle/MiddleSellerManagementClient";
import PartnerCodeCard from "@/components/middle/PartnerCodeCard";
import { partnerCodeOf } from "@/lib/partnerLink";

export const dynamic = "force-dynamic";

export default async function MiddleSellersPage() {
  const session = await auth();
  if (session?.user?.role !== "MIDDLE_ADMIN") redirect("/");

  const middleAdminId = session!.user.middleAdminId as string | undefined;
  if (!middleAdminId) redirect("/");

  // 본인 소속 셀러만 조회
  const sellers = await prisma.sellerProfile.findMany({
    // 2026-12-08 파트너 채널 방송실(라이브 커머스 메뉴에서 관리)은 소속 셀러 목록에 넣지 않는다
    where: { middleAdminId, isApproved: true, id: { notIn: await channelSlotIds().catch(() => [] as string[]) } },
    include: {
      user: { select: { name: true, email: true, isActive: true, createdAt: true, accounts: { select: { provider: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  const serialized = sellers.map((s) => ({
    id: s.id,
    slug: s.slug,
    shopName: s.shopName,
    isApproved: s.isApproved,
    // 마진율은 읽기 전용 표시용 (최고관리자 전용 설정)
    middleAdminMarginRate: Number(s.middleAdminMarginRate),
    userName: s.user.name,
    userEmail: s.user.email,
    userIsActive: s.user.isActive,
    authProviders: [...new Set(s.user.accounts.map((a) => a.provider))],
    createdAt: s.createdAt.toISOString(),
  }));

  // 셀러 가입용 내 파트너 코드(K 라이브 박스, 2026-11-26)
  const partnerCode = await partnerCodeOf(prisma, session!.user.id).catch(() => null);

  return (
    <div className="animate-fade-in">
      <PartnerCodeCard code={partnerCode} />
      <MiddleSellerManagementClient sellers={serialized} />
    </div>
  );
}
