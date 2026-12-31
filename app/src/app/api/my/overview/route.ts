import { preferredProfileImage } from "@/lib/defaults";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getFeatureFlags } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const userId = session.user.id;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      buyerProfile: {
        include: {
          referredBySeller: {
            select: { id: true, shopName: true, slug: true, referralDiscountRate: true, pickDiscountRate: true },
          },
          follows: {
            include: {
              seller: {
                select: {
                  id: true, shopName: true, slug: true, shopLogo: true, pickDiscountRate: true, isManualLive: true,
                  user: { select: { avatar: true } },
                  liveStreams: { where: { status: "LIVE" }, take: 1, select: { id: true, shareCode: true } },
                },
              },
            },
          },
        },
      },
      orders: {
        select: {
          id: true, orderNumber: true, status: true, paymentStatus: true, deliveryStatus: true, finalAmount: true, discountAmount: true, createdAt: true,
          // 셀러 줄을 통째로 보내면 유튜브 연결 정보·송출 키가 구매자에게 나간다(2026-12-31) — 화면에 쓰는 칸만
          seller: { select: { shopName: true, slug: true } },
          items: { select: { id: true, productName: true, variantName: true, quantity: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 3,
      },
      wishlists: {
        include: {
          product: {
            select: {
              id: true, name: true, thumbnail: true, basePrice: true, comparePrice: true, badges: true,
              brand: { select: { brandName: true } },
              sellerProducts: { where: { isActive: true }, select: { seller: { select: { shopName: true, slug: true } } }, take: 1 },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 6,
      },
      sellerProfile: { select: { id: true, isApproved: true } },
      _count: { select: { orders: true, reviews: true, cartItems: true, wishlists: true } },
    },
  });

  if (!user) return NextResponse.json({ error: "유저 없음" }, { status: 404 });

  const gameCouponCount = await prisma.userGameCoupon.count({
    where: { userId, usedAt: null, expiresAt: { gt: new Date() } },
  });

  const flags = await getFeatureFlags();

  // Decimal → number 직렬화
  const wishlists = user.wishlists.map((w) => ({
    ...w,
    product: {
      ...w.product,
      basePrice: Number(w.product.basePrice),
      comparePrice: w.product.comparePrice ? Number(w.product.comparePrice) : null,
    },
  }));

  const orders = user.orders.map((o) => ({
    ...o,
    finalAmount: Number(o.finalAmount),
    discountAmount: o.discountAmount ? Number(o.discountAmount) : null,
    createdAt: o.createdAt.toISOString(),
  }));

  const referredSeller = user.buyerProfile?.referredBySeller;
  const pickedSellers = user.buyerProfile?.follows || [];

  return NextResponse.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: preferredProfileImage(null, user.avatar, user.image),
    },
    counts: user._count,
    orders,
    wishlists,
    pickedSellers: pickedSellers.map((f) => ({
      seller: {
        ...f.seller,
        liveStreams: f.seller.liveStreams,
      },
    })),
    gameCouponCount,
    sellerApplied: !!user.sellerProfile && (user.sellerProfile.isApproved || !await prisma.sellerReview.count({ where: {heldSellerId:user.sellerProfile.id} })),
    referredSeller: referredSeller
      ? {
          ...referredSeller,
          referralDiscountRate: Number(referredSeller.referralDiscountRate),
          pickDiscountRate: Number(referredSeller.pickDiscountRate),
        }
      : null,
    flags,
  });
}
