import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { loadQuickProductFans } from "@/lib/quickProductFans";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * GET — 로그인한 셀러의 '지정 구매자' 후보 명단.
 *
 * 상품등록방식 화면이 팝업으로 열리면서 필요해졌다. 서버 페이지에서 미리 넘기던 것을
 * 팝업이 열릴 때만 부르게 해, 주문 관리 화면이 무거워지지 않게 한다.
 */
export async function GET() {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 });
    }
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id as string },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    const fans = await loadQuickProductFans(seller.id);
    return NextResponse.json({ fans });
  } catch (e: any) {
    console.error("[seller/quick-products/fans GET]", e?.message || e);
    return NextResponse.json({ error: "구매자 목록을 불러오지 못했습니다." }, { status: 500 });
  }
}
