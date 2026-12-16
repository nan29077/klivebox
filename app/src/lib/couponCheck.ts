import { liveCouponExpired } from "@/lib/live/couponExpiry";
import { prisma } from "@/lib/prisma";

// 쿠폰 확인 규칙 한 곳(2026-12-16) — 코드 입력 확인(/api/coupons/validate)과 보유 쿠폰 자동 적용(/api/coupons/owned)이 같이 쓴다.
// 주문 API(/api/orders)의 할인 계산과 같은 규칙이다.
export type CouponLine = { productId: string; price: number; qty: number };
export type CouponCheck =
  | { valid: false; error: string }
  | { valid: true; source?: string; coupon: { code: string } & Record<string, unknown>; discountAmount: number };

export function parseCouponLines(raw: string | null): CouponLine[] {
  return (raw || "")
    .split(",")
    .map((s) => s.split(":"))
    .filter((p) => p[0])
    .slice(0, 50)
    .map(([productId, price, qty]) => ({ productId, price: Math.max(0, Math.round(Number(price) || 0)), qty: Math.max(1, Math.round(Number(qty) || 1)) }));
}

export async function checkCoupon({ code, userId, totalAmount, sellerId, lines }: {
  code: string; userId: string; totalAmount: number; sellerId: string | null; lines: CouponLine[];
}): Promise<CouponCheck> {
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
    if (gameUserCoupon && gameUserCoupon.userId === userId) {
      if (gameUserCoupon.usedAt) {
        return ({ valid: false, error: "이미 사용한 쿠폰입니다." });
      }
      if (gameUserCoupon.expiresAt < new Date()) {
        return ({ valid: false, error: "만료된 쿠폰입니다." });
      }
      if (sellerId && gameUserCoupon.sellerId !== sellerId) {
        return ({ valid: false, error: "이 셀러 샵에서는 사용할 수 없는 쿠폰입니다." });
      }
      const gc = gameUserCoupon.gameCoupon;
      // 2026-12-09 상품 할인권 — 지정 상품을 살 때만, 그 상품 1개 값까지 1회 할인(주문 API 와 같은 규칙)
      if (gc?.discountType === "PURCHASE") {
        const product = gc.productId
          ? await prisma.product.findUnique({ where: { id: gc.productId }, select: { name: true } })
          : null;
        const line = lines.find((l) => l.productId === gc.productId);
        if (!line) {
          return ({ valid: false, error: `이 할인권은 '${product?.name ?? "지정 상품"}' 상품에만 쓸 수 있어요.` });
        }
        return ({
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
        return ({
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
      return ({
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
    return ({ valid: false, error: "유효하지 않은 쿠폰 코드입니다." });
  }

  // 2026-12-09 라이브 쿠폰은 그 방송을 한 셀러(방송실)의 주문에만 쓴다 — 주문 API(/api/orders)와 같은 규칙.
  // 예전에는 확인 단계가 셀러를 안 봐서, 다른 셀러 샵 결제 화면에 '사용 가능'으로 보이고 실제 주문엔 할인이 빠졌다.
  if (sellerId && coupon.liveStream.sellerId !== sellerId) {
    return ({ valid: false, error: "이 쿠폰은 쿠폰을 준 방송의 셀러 샵 상품에만 쓸 수 있어요." });
  }

  // 만료 여부: 라이브 종료 후 validDays 일 경과 시 만료
  if (liveCouponExpired(coupon.liveStream.endedAt, coupon.validDays)) {
    return ({ valid: false, error: "만료된 쿠폰입니다." });
  }

  // 이미 사용 여부
  const userCoupon = await prisma.userCoupon.findUnique({
    where: { liveCouponId_userId: { liveCouponId: coupon.id, userId: userId } },
  });

  if (userCoupon?.usedAt) {
    return ({ valid: false, error: "이미 사용한 쿠폰입니다." });
  }

  // 수량 체크 (이미 수령한 경우 수량 제한 무시)
  if (!userCoupon && coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount) {
    return ({ valid: false, error: "쿠폰 수량이 소진되었습니다." });
  }

  // 최소 주문금액 체크
  if (coupon.minOrderAmount !== null && totalAmount < Number(coupon.minOrderAmount)) {
    return ({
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

  return ({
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
