import { liveCouponExpired } from "@/lib/live/couponExpiry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// GET /api/coupons/validate?code=XXX&totalAmount=NNN
// 라이브 쿠폰 유효성 검사 — 로그인 사용자가 결제 전 쿠폰 코드를 확인할 때 호출
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ valid: false, error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code")?.trim().toUpperCase();
  const totalAmount = parseFloat(searchParams.get("totalAmount") || "0");
  const sellerId = searchParams.get("sellerId")?.trim() || null;
  // 2026-12-09 결제할 상품 줄 — "상품id:단가:수량,…" (상품 할인권 확인용)
  const lines = (searchParams.get("lines") || "")
    .split(",")
    .map((s) => s.split(":"))
    .filter((p) => p[0])
    .slice(0, 50)
    .map(([productId, price, qty]) => ({ productId, price: Math.max(0, Math.round(Number(price) || 0)), qty: Math.max(1, Math.round(Number(qty) || 1)) }));

  if (!code) {
    return NextResponse.json({ valid: false, error: "쿠폰 코드를 입력해주세요." });
  }

  const coupon = await prisma.liveCoupon.findUnique({
    where: { code },
    include: { liveStream: { select: { endedAt: true, status: true, sellerId: true } } },
  });

  if (!coupon) {
    // 라이브 쿠폰이 아니면 게임 당첨 쿠폰인지 확인
    const gameUserCoupon = await prisma.userGameCoupon.findUnique({
      where: { code },
      include: { gameCoupon: { select: { discountType: true, discountValue: true, minOrderAmount: true, productId: true } } },
    });
    if (gameUserCoupon && gameUserCoupon.userId === session.user!.id) {
      if (gameUserCoupon.usedAt) {
        return NextResponse.json({ valid: false, error: "이미 사용한 쿠폰입니다." });
      }
      if (gameUserCoupon.expiresAt < new Date()) {
        return NextResponse.json({ valid: false, error: "만료된 쿠폰입니다." });
      }
      if (sellerId && gameUserCoupon.sellerId !== sellerId) {
        return NextResponse.json({ valid: false, error: "이 셀러 샵에서는 사용할 수 없는 쿠폰입니다." });
      }
      const gc = gameUserCoupon.gameCoupon;
      // 2026-12-09 상품 할인권 — 지정 상품을 살 때만, 그 상품 1개 값까지 1회 할인(주문 API 와 같은 규칙)
      if (gc?.discountType === "PURCHASE") {
        const product = gc.productId
          ? await prisma.product.findUnique({ where: { id: gc.productId }, select: { name: true } })
          : null;
        const line = lines.find((l) => l.productId === gc.productId);
        if (!line) {
          return NextResponse.json({ valid: false, error: `이 할인권은 '${product?.name ?? "지정 상품"}' 상품에만 쓸 수 있어요.` });
        }
        return NextResponse.json({
          valid: true,
          source: "game",
          coupon: {
            code: gameUserCoupon.code,
            discountType: "PURCHASE",
            discountValue: Number(gc.discountValue ?? 0),
            minOrderAmount: null,
            productId: gc.productId,
            productName: product?.name ?? null,
          },
          discountAmount: Math.min(Number(gc.discountValue ?? 0), line.price),
        });
      }
      const minOrder = Number(gc?.minOrderAmount ?? 0);
      if (minOrder > 0 && totalAmount < minOrder) {
        return NextResponse.json({
          valid: false,
          error: `최소 주문금액 ${minOrder.toLocaleString()}원 이상 주문 시 사용 가능합니다.`,
        });
      }
      let gDiscount = 0;
      if (gc?.discountType === "PERCENT") {
        gDiscount = Math.round((totalAmount * Number(gc.discountValue)) / 100);
      } else {
        gDiscount = Math.min(Number(gc?.discountValue ?? 0), totalAmount);
      }
      return NextResponse.json({
        valid: true,
        source: "game",
        coupon: {
          code: gameUserCoupon.code,
          discountType: gc?.discountType ?? "PERCENT",
          discountValue: Number(gc?.discountValue ?? 0),
          minOrderAmount: minOrder || null,
        },
        discountAmount: gDiscount,
      });
    }
    return NextResponse.json({ valid: false, error: "유효하지 않은 쿠폰 코드입니다." });
  }

  // 2026-12-09 라이브 쿠폰은 그 방송을 한 셀러(방송실)의 주문에만 쓴다 — 주문 API(/api/orders)와 같은 규칙.
  // 예전에는 확인 단계가 셀러를 안 봐서, 다른 셀러 샵 결제 화면에 '사용 가능'으로 보이고 실제 주문엔 할인이 빠졌다.
  if (sellerId && coupon.liveStream.sellerId !== sellerId) {
    return NextResponse.json({ valid: false, error: "이 쿠폰은 쿠폰을 준 방송의 셀러 샵 상품에만 쓸 수 있어요." });
  }

  // 만료 여부: 라이브 종료 후 validDays 일 경과 시 만료
  if (liveCouponExpired(coupon.liveStream.endedAt, coupon.validDays)) {
    return NextResponse.json({ valid: false, error: "만료된 쿠폰입니다." });
  }

  // 이미 사용 여부
  const userCoupon = await prisma.userCoupon.findUnique({
    where: { liveCouponId_userId: { liveCouponId: coupon.id, userId: session.user!.id } },
  });

  if (userCoupon?.usedAt) {
    return NextResponse.json({ valid: false, error: "이미 사용한 쿠폰입니다." });
  }

  // 수량 체크 (이미 수령한 경우 수량 제한 무시)
  if (!userCoupon && coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount) {
    return NextResponse.json({ valid: false, error: "쿠폰 수량이 소진되었습니다." });
  }

  // 최소 주문금액 체크
  if (coupon.minOrderAmount !== null && totalAmount < Number(coupon.minOrderAmount)) {
    return NextResponse.json({
      valid: false,
      error: `최소 주문금액 ${Number(coupon.minOrderAmount).toLocaleString()}원 이상 주문 시 사용 가능합니다.`,
    });
  }

  // 할인 금액 계산
  let discountAmount = 0;
  if (coupon.discountType === "PERCENT") {
    discountAmount = Math.round(totalAmount * Number(coupon.discountValue) / 100);
  } else {
    discountAmount = Math.min(Number(coupon.discountValue), totalAmount);
  }

  return NextResponse.json({
    valid: true,
    coupon: {
      id: coupon.id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: Number(coupon.discountValue),
      minOrderAmount: coupon.minOrderAmount ? Number(coupon.minOrderAmount) : null,
      validDays: coupon.validDays,
    },
    discountAmount,
  });
}
