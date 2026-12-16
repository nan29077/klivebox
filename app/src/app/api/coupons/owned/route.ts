import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkCoupon, parseCouponLines } from "@/lib/couponCheck";

export const dynamic = "force-dynamic";

// GET /api/coupons/owned?sellerId=&totalAmount=&lines=
// 보유 쿠폰 자동 적용(2026-12-16, 인수인계 B8) — 내가 받은(쓰지 않은) 라이브·게임 쿠폰 중 이 결제에 쓸 수 있는 것과 할인액.
// 확인 규칙은 코드 입력과 같은 lib/couponCheck.ts. 가장 많이 깎이는 쿠폰을 best 로 알려 준다.
const MAX_CHECK = 30;

export async function GET(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ coupons: [], best: null }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const sellerId = searchParams.get("sellerId")?.trim() || null;
  const totalAmount = Math.max(0, parseFloat(searchParams.get("totalAmount") || "0") || 0);
  const lines = parseCouponLines(searchParams.get("lines"));

  const [live, game] = await Promise.all([
    prisma.userCoupon.findMany({
      where: { userId, usedAt: null, ...(sellerId ? { liveCoupon: { liveStream: { sellerId } } } : {}) },
      orderBy: { claimedAt: "desc" },
      take: MAX_CHECK,
      select: { liveCoupon: { select: { code: true, liveStream: { select: { title: true } } } } },
    }),
    prisma.userGameCoupon.findMany({
      where: { userId, usedAt: null, expiresAt: { gt: new Date() }, ...(sellerId ? { sellerId } : {}) },
      orderBy: { createdAt: "desc" },
      take: MAX_CHECK,
      select: { code: true },
    }),
  ]);
  const candidates = [
    ...live.map((c) => ({ code: c.liveCoupon.code, label: c.liveCoupon.liveStream?.title ? `라이브 쿠폰 · ${c.liveCoupon.liveStream.title}` : "라이브 쿠폰" })),
    ...game.map((c) => ({ code: c.code, label: "게임 당첨 쿠폰" })),
  ].slice(0, MAX_CHECK);

  const checked = await Promise.all(candidates.map(async (c) => {
    const r = await checkCoupon({ code: c.code.trim().toUpperCase(), userId, totalAmount, sellerId, lines }).catch(() => null);
    if (!r) return { ...c, valid: false, discountAmount: 0, error: "확인하지 못했어요." };
    return r.valid
      ? { ...c, code: r.coupon.code, valid: true, discountAmount: r.discountAmount, discountType: r.coupon.discountType, discountValue: r.coupon.discountValue, error: null }
      : { ...c, valid: false, discountAmount: 0, error: r.error };
  }));
  const usable = checked.filter((c) => c.valid && c.discountAmount > 0).sort((a, b) => b.discountAmount - a.discountAmount);
  return NextResponse.json(
    { coupons: [...usable, ...checked.filter((c) => !c.valid)], best: usable[0] ?? null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
