import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { maskPhone } from "@/lib/moProvider";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * GET /api/seller/mt/logs
 * 셀러 본인의 MT 능동 발송 이력 최근 200건.
 * 전화번호는 끝 4자리만 노출한다.
 */
export async function GET() {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 접근할 수 있습니다." }, { status: 403 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    const logs = await prisma.mtSendLog.findMany({
      where: { sellerId: seller.id },
      orderBy: { sentAt: "desc" },
      take: 200,
      select: {
        id: true,
        toPhone: true,
        body: true,
        ok: true,
        errorMessage: true,
        sentAt: true,
      },
    });

    return NextResponse.json({
      logs: logs.map((l) => ({
        id: l.id,
        phoneMasked: maskPhone(l.toPhone),
        body: l.body,
        ok: l.ok,
        errorMessage: l.errorMessage,
        sentAt: l.sentAt,
      })),
    });
  } catch (e) {
    console.error("[mt/logs]", (e as Error)?.message || e);
    return NextResponse.json({ error: "이력 조회 중 오류가 발생했습니다." }, { status: 500 });
  }
}
