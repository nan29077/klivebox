import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { maskPhone } from "@/lib/moProvider";
import { formatPhone } from "@/lib/moTemplate";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// GET: 셀러 본인이 받은 MO 문자 목록 (모아보기 탭)
export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const take = Math.min(Number(searchParams.get("take")) || 100, 300);

  const rows = await prisma.moMessage.findMany({
    where: { sellerId: seller.id },
    orderBy: { receivedAt: "desc" },
    take,
  });

  return NextResponse.json({
    messages: rows.map((m) => ({
      id: m.id,
      // 셀러 본인이 받은 문자이므로 전체 번호를 보여준다(응대 목적).
      // 방송(유튜브·오버레이)에는 끝 4자리만 나간다 — moInbound 에서 maskPhone 사용.
      fromPhone: formatPhone(m.fromPhone),
      fromMasked: maskPhone(m.fromPhone),
      body: m.body,
      blocked: m.blocked,
      blockReason: m.blockReason,
      ytPosted: m.ytPosted,
      ytSkipReason: m.ytSkipReason,
      mtSent: m.mtSent,
      // 구매링크가 나간 건이면 그 상품 번호 ("3" / "3,5")
      linkNos: m.linkNos ?? null,
      mtSkipReason: m.mtSkipReason,
      receivedAt: m.receivedAt.toISOString(),
    })),
  });
}
