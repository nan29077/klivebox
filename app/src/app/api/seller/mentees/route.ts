import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

/**
 * GET /api/seller/mentees
 * 내 멘티 셀러 목록 + 이번달 커미션 정보
 */
export async function GET(request: Request) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session?.user) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  if ((session.user as any).role !== "SELLER")
    return NextResponse.json({ error: "라이브 셀러만 접근 가능" }, { status: 403 });

  const mentorId = session.user.id;

  // 멘티가 늘어나도 한 번에 다 내려받지 않도록 끊어서 준다 ("더 보기" 방식)
  const { searchParams } = new URL(request.url);
  const limitParam = parseInt(searchParams.get("limit") || "50", 10);
  const offsetParam = parseInt(searchParams.get("offset") || "0", 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 50;
  const offset = Number.isFinite(offsetParam) ? Math.max(offsetParam, 0) : 0;

  // 이번달 시작일
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  // 멘티 목록 조회
  const mentees = await (prisma as any).user.findMany({
    where: { mentorId },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      sellerProfile: { select: { shopName: true, isApproved: true, slug: true } },
      // 이 멘티로부터 발생한 커미션
      menteeCommissions: {
        where: { createdAt: { gte: monthStart } },
        select: { commissionAmount: true, baseAmount: true },
      },
    },
    orderBy: { createdAt: "desc" },
    skip: offset,
    take: limit,
  });

  const total = await (prisma as any).user.count({ where: { mentorId } });

  const result = mentees.map((mentee: any) => {
    const thisMonthCommission = mentee.menteeCommissions.reduce(
      (sum: number, c: any) => sum + Number(c.commissionAmount),
      0
    );
    const thisMonthBase = mentee.menteeCommissions.reduce(
      (sum: number, c: any) => sum + Number(c.baseAmount),
      0
    );
    return {
      id: mentee.id,
      name: mentee.name,
      email: mentee.email,
      createdAt: mentee.createdAt.toISOString(),
      shopName: mentee.sellerProfile?.shopName ?? null,
      isApproved: mentee.sellerProfile?.isApproved ?? false,
      slug: mentee.sellerProfile?.slug ?? null,
      thisMonthCommission,
      thisMonthBase,
    };
  });

  return NextResponse.json({
    mentees: result,
    total,
    limit,
    offset,
    hasMore: offset + result.length < total,
  });
}
