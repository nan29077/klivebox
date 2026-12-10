import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getMySubscription, subscribeSeller, SubscriptionError } from "@/lib/subscription";
import { isAgencyAccount } from "@/lib/agencyAccount";

export const dynamic = "force-dynamic";

/** 내가 이 셀러의 라이브 알림을 켰는지(seller_followers) */
async function alertOn(userId: string, sellerId: string) {
  const bp = await prisma.buyerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!bp) return false;
  const f = await prisma.sellerFollower.findUnique({ where: { buyerId_sellerId: { buyerId: bp.id, sellerId } }, select: { id: true } });
  return !!f;
}

// GET /api/subscription?sellerId= — 이 셀러에 대한 내 구독·알림 상태
// GET /api/subscription — 내 구독 셀러
export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    const sellerId = req.nextUrl.searchParams.get("sellerId") ?? "";
    if (!userId) return NextResponse.json({ loggedIn: false, subscribed: false, alert: false });
    const role = (session!.user as { role?: string }).role;
    const mine = await getMySubscription(prisma, userId);
    const myShop = mine
      ? await prisma.sellerProfile.findUnique({ where: { id: mine.sellerId }, select: { id: true, shopName: true, slug: true } })
      : null;
    return NextResponse.json({
      loggedIn: true,
      // 2026-11-28 에이전시 로그인 계정(구매 회원 역할)은 구독 대상이 아니다
      canSubscribe: role === "BUYER" && !(await isAgencyAccount(userId).catch(() => false)),
      subscribed: !!sellerId && mine?.sellerId === sellerId,
      alert: sellerId ? await alertOn(userId, sellerId) : false,
      mySeller: myShop ? { id: myShop.id, shopName: myShop.shopName, slug: myShop.slug } : null,
      canChangeAt: mine ? mine.canChangeAt.toISOString() : null,
      canChangeNow: !mine || mine.canChangeAt.getTime() <= Date.now(),
    });
  } catch {
    return NextResponse.json({ loggedIn: false, subscribed: false, alert: false });
  }
}

// POST /api/subscription { sellerId } — 구독(다른 셀러를 구독 중이면 변경). 해지는 없다.
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const sellerId = typeof body.sellerId === "string" ? body.sellerId : "";
    if (!sellerId) return NextResponse.json({ error: "셀러를 선택해 주세요." }, { status: 400 });
    const r = await subscribeSeller(prisma, { userId, sellerId, actorUserId: userId });
    const shop = await prisma.sellerProfile.findUnique({ where: { id: r.sellerId }, select: { shopName: true } });
    return NextResponse.json({ ok: true, subscribed: true, changed: r.changed, captainMoved: r.captainMoved, shopName: shop?.shopName ?? "", canChangeAt: r.canChangeAt.toISOString() });
  } catch (e) {
    if (e instanceof SubscriptionError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("subscription error", e);
    return NextResponse.json({ error: "처리하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
