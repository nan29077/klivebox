import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// 폐쇄몰 '방송 알림 받기' 상태 (2026-11-23)
// - 구독(=셀러 팔로우·PICK, seller_followers)은 폐쇄몰 소속(캡틴, mall_members)과 완전히 별개다. 여러 셀러를 구독해도 소속은 바뀌지 않는다.
// - 셀러가 방송을 시작하면 구독자 중 알림톡 수신 동의(liveAlimtalkOptIn) 회원에게 알림톡 + 앱 알림이 간다(lib/liveNotify.ts).
// - 켜기/끄기는 기존 /api/sellers/pick(POST) 를 그대로 쓴다.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ loggedIn: false, sellerIds: [], optIn: true, selfSellerId: null });
    const [buyer, self] = await Promise.all([
      prisma.buyerProfile.findUnique({ where: { userId }, select: { id: true, liveAlimtalkOptIn: true } }),
      prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } }),
    ]);
    const rows = buyer
      ? await prisma.sellerFollower.findMany({ where: { buyerId: buyer.id }, select: { sellerId: true }, take: 2000 })
      : [];
    return NextResponse.json({
      loggedIn: true,
      sellerIds: rows.map((r) => r.sellerId),
      optIn: buyer?.liveAlimtalkOptIn ?? true,
      selfSellerId: self?.id ?? null,
    });
  } catch (e) {
    console.error("[mall/live-alerts] 조회 오류:", e);
    return NextResponse.json({ loggedIn: false, sellerIds: [], optIn: true, selfSellerId: null, unavailable: true });
  }
}
