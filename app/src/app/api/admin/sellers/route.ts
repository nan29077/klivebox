import { NextResponse, NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
// PUT: 셀러 마진 정책 수정 (소속 파트너 + 판매가 마진율)
export async function PUT(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { sellerId, middleAdminId, middleAdminMarginRate, commissionRate } = body;

    if (!sellerId) {
      return NextResponse.json({ error: "라이브 셀러 ID가 필요합니다." }, { status: 400 });
    }

    for (const value of [middleAdminMarginRate, commissionRate]) {
      if (value === undefined) continue;
      if ((typeof value !== "string" && typeof value !== "number") || !String(value).trim() || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100)
        return NextResponse.json({ error: "비율은 0~100 사이 숫자로 입력해 주세요." }, { status: 400 });
    }
    if (middleAdminId != null && typeof middleAdminId !== "string")
      return NextResponse.json({ error: "파트너를 확인해 주세요." }, { status: 400 });
    const partnerId = middleAdminId || null;
    const seller = await prisma.$transaction(async (tx) => {
      if (partnerId && !await tx.middleAdminProfile.findFirst({
        where: { id: partnerId, isActive: true, isApproved: true, user: { isActive: true } }, select: { id: true },
      })) return null;
      const profile = await tx.sellerProfile.update({
        where: { id: sellerId },
        data: {
          ...(middleAdminId !== undefined ? { middleAdminId: partnerId } : {}),
          ...(middleAdminMarginRate !== undefined ? { middleAdminMarginRate: Number(middleAdminMarginRate) } : {}),
          ...(commissionRate !== undefined ? { commissionRate: Number(commissionRate) } : {}),
        },
      });
      if (middleAdminId !== undefined) {
        await tx.user.update({ where: { id: profile.userId }, data: { managedByMiddleAdminId: partnerId } });
        const tag = await tx.mallSellerTag.findUnique({ where: { userId: profile.userId }, select: { agencyId: true } });
        if (tag?.agencyId) {
          const links = await tx.kliveboxAgencyPartner.findMany({ where: { agencyId: tag.agencyId }, select: { middleAdminId: true, isHome: true, status: true } });
          if (links.some((l) => l.isHome) && !links.some((l) => l.status === "APPROVED" && l.middleAdminId === partnerId))
            await tx.mallSellerTag.update({ where: { userId: profile.userId }, data: { agencyId: null } });
        }
      }
      return profile;
    });
    if (!seller) return NextResponse.json({ error: "활동 중인 파트너를 선택해 주세요." }, { status: 400 });

    return NextResponse.json({ success: true, seller });
  } catch (error) {
    console.error("Seller margin update error:", error);
    return NextResponse.json(
      { error: "라이브 셀러 수정에 실패했습니다." },
      { status: 500 }
    );
  }
}
