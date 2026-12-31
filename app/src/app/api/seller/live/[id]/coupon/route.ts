import { NextRequest, NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

// 해당 라이브가 요청 셀러의 소유인지 검증 후 셀러 프로필/라이브 반환
async function resolveOwnedLive(liveId: string) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return { error: __inf }; }
  if (!session || session.user?.role !== "SELLER") {
    return { error: NextResponse.json({ error: "라이브 셀러만 가능" }, { status: 403 }) };
  }
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
  if (!seller) {
    return { error: NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 }) };
  }
  const live = await prisma.liveStream.findUnique({ where: { id: liveId } });
  if (!live || live.sellerId !== seller.id) {
    return { error: NextResponse.json({ error: "권한 없음" }, { status: 403 }) };
  }
  return { seller, live };
}

function generateCouponCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// GET /api/seller/live/[id]/coupon — 해당 라이브의 쿠폰 목록
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const resolved = await resolveOwnedLive(params.id);
  if ("error" in resolved) return resolved.error;

  const coupons = await prisma.liveCoupon.findMany({
    where: { liveStreamId: params.id },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    coupons: coupons.map(c => ({
      ...c,
      discountValue: Number(c.discountValue),
      minOrderAmount: c.minOrderAmount ? Number(c.minOrderAmount) : null,
    })),
  });
}

// POST /api/seller/live/[id]/coupon — 쿠폰 생성
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const resolved = await resolveOwnedLive(params.id);
  if ("error" in resolved) return resolved.error;

  const body = await req.json();

  const discountType = body.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT";
  const discountValue = parseFloat(body.discountValue);
  if (!discountValue || discountValue <= 0) {
    return NextResponse.json({ error: "할인 값을 입력하세요." }, { status: 400 });
  }
  if (discountType === "PERCENT" && discountValue > 100) {
    return NextResponse.json({ error: "정률 할인은 100%를 초과할 수 없습니다." }, { status: 400 });
  }

  // 쿠폰 코드: 수동 입력 없으면 자동 생성. 중복 시 재생성.
  let code = typeof body.code === "string" && body.code.trim().length > 0
    ? body.code.trim().toUpperCase()
    : generateCouponCode();
  const manualCode = typeof body.code === "string" && body.code.trim().length > 0;
  let guard = 0;
  while (await prisma.liveCoupon.findUnique({ where: { code } })) {
    if (manualCode) {
      return NextResponse.json({ error: "이미 사용 중인 쿠폰 코드입니다." }, { status: 409 });
    }
    code = generateCouponCode();
    if (++guard > 10) break;
  }

  const coupon = await prisma.liveCoupon.create({
    data: {
      liveStreamId: params.id,
      code,
      discountType,
      discountValue,
      validDays: body.validDays != null && parseInt(body.validDays) > 0 ? parseInt(body.validDays) : 7,
      maxCount: body.maxCount != null && parseInt(body.maxCount) > 0 ? parseInt(body.maxCount) : null,
      minOrderAmount: body.minOrderAmount != null && parseFloat(body.minOrderAmount) > 0 ? parseFloat(body.minOrderAmount) : null,
    },
  });

  return NextResponse.json({
    coupon: {
      ...coupon,
      discountValue: Number(coupon.discountValue),
      minOrderAmount: coupon.minOrderAmount ? Number(coupon.minOrderAmount) : null,
    },
  });
}

/**
 * PATCH /api/seller/live/[id]/coupon — 쿠폰 고치기·종료 (2026-12-03)
 *  body: { couponId, action: "close" }            → 더 받지 못하게 종료(받은 사람은 기한까지 그대로 사용)
 *        { couponId, action: "edit", ... }        → 아무도 안 받았으면 모든 값, 받은 사람이 있으면 최대 수량만
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const resolved = await resolveOwnedLive(params.id);
  if ("error" in resolved) return resolved.error;
  const body = await req.json().catch(() => ({}));
  const coupon = await prisma.liveCoupon.findUnique({ where: { id: String(body.couponId ?? "") } });
  if (!coupon || coupon.liveStreamId !== params.id) return NextResponse.json({ error: "쿠폰을 찾을 수 없어요." }, { status: 404 });
  if (body.action === "close") {
    await prisma.liveCoupon.update({ where: { id: coupon.id }, data: { maxCount: coupon.issuedCount } });
    return NextResponse.json({ success: true });
  }
  if (body.action !== "edit") return NextResponse.json({ error: "알 수 없는 요청이에요." }, { status: 400 });
  const maxCount = body.maxCount === undefined || body.maxCount === null || String(body.maxCount).trim() === ""
    ? null
    : parseInt(String(body.maxCount));
  if (maxCount !== null && (!Number.isFinite(maxCount) || maxCount < 1)) return NextResponse.json({ error: "최대 수량은 1 이상으로 넣어 주세요." }, { status: 400 });
  if (maxCount !== null && maxCount < coupon.issuedCount) {
    return NextResponse.json({ error: `이미 ${coupon.issuedCount}명이 받았어요. 최대 수량은 ${coupon.issuedCount} 이상이어야 해요.` }, { status: 400 });
  }
  if (coupon.issuedCount > 0) {
    // 받은 사람이 있으면 할인 값·조건은 바꾸지 않는다(받은 사람에게 약속한 내용이 바뀌지 않게)
    await prisma.liveCoupon.update({ where: { id: coupon.id }, data: { maxCount } });
    return NextResponse.json({ success: true, limited: true });
  }
  const discountType = body.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT";
  const discountValue = parseFloat(body.discountValue);
  if (!discountValue || discountValue <= 0) return NextResponse.json({ error: "할인 값을 입력하세요." }, { status: 400 });
  if (discountType === "PERCENT" && discountValue > 100) return NextResponse.json({ error: "정률 할인은 100%를 초과할 수 없습니다." }, { status: 400 });
  await prisma.liveCoupon.update({
    where: { id: coupon.id },
    data: {
      discountType,
      discountValue,
      validDays: body.validDays != null && parseInt(body.validDays) > 0 ? parseInt(body.validDays) : coupon.validDays,
      maxCount,
      minOrderAmount: body.minOrderAmount != null && parseFloat(body.minOrderAmount) > 0 ? parseFloat(body.minOrderAmount) : null,
    },
  });
  return NextResponse.json({ success: true });
}

/** DELETE /api/seller/live/[id]/coupon?couponId= — 아무도 안 받은 쿠폰만 지운다. 받은 사람이 있으면 '종료'를 쓴다 (2026-12-03) */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const resolved = await resolveOwnedLive(params.id);
  if ("error" in resolved) return resolved.error;
  const couponId = new URL(req.url).searchParams.get("couponId") ?? "";
  const coupon = await prisma.liveCoupon.findUnique({ where: { id: couponId } });
  if (!coupon || coupon.liveStreamId !== params.id) return NextResponse.json({ error: "쿠폰을 찾을 수 없어요." }, { status: 404 });
  const claimed = await prisma.userCoupon.count({ where: { liveCouponId: coupon.id } });
  if (coupon.issuedCount > 0 || claimed > 0) {
    return NextResponse.json({ error: "받은 사람이 있는 쿠폰은 지울 수 없어요. '종료'를 누르면 더 받지 못하게 돼요." }, { status: 400 });
  }
  await prisma.liveCoupon.deleteMany({ where: { id: coupon.id } });
  return NextResponse.json({ success: true });
}
