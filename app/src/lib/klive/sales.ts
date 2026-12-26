import { prisma } from "@/lib/prisma";
import {
  getOverlayPurchases,
  purchaseDesign,
} from "@/lib/purchaseOverlay";
import { getPurchaseSticker } from "@/lib/purchaseOverlayDesign";
import { viewerLivePrices } from "@/lib/live/priceServer";
import { liveSaleStates } from "@/lib/productAccess";
import { hotCached } from "@/lib/hotCache";
import { digest } from "./auth";

// 한 방송에서 연결된 앱만 요청한다. 결제 원장·재고·쿠폰은 읽기 전용이다.
export async function salesSnapshot(sellerId: string, id: string, start: Date) {
  return hotCached("klive:sales:" + id, 2000, async () => {
    const scope = { sellerId, liveStreamId: id };
    const [orders, card, rows, shown, coupons, design] = await Promise.all([
      prisma.order.aggregate({
        where: {
          ...scope,
          paymentStatus: "COMPLETED",
          paidAt: { gte: start },
          status: { notIn: ["CANCELLED", "REFUND_REQUESTED", "REFUNDED"] },
        },
        _count: true,
        _sum: { finalAmount: true },
      }),
      prisma.socialOrder.aggregate({
        where: {
          ...scope,
          orderType: "CARD",
          paymentStatus: "PAID",
          paidAt: { gte: start },
          isWaiting: false,
          OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }],
        },
        _count: true,
        _sum: { paymentAmount: true, partialCancelledAmount: true },
      }),
      getOverlayPurchases(
        sellerId,
        new Date(Math.max(start.getTime(), Date.now() - 90000)),
        id,
      ),
      prisma.liveStreamProduct.findFirst({
        where: { liveStreamId: id, isActive: true, isVisible: true },
        select: {
          productId: true,
          livePrice: true,
          product: {
            select: {
              name: true,
              totalStock: true,
              variants: { where: { isActive: true }, select: { stock: true } },
            },
          },
        },
      }),
      prisma.liveCoupon.aggregate({
        where: { liveStreamId: id },
        _sum: { issuedCount: true },
      }),
      purchaseDesign(sellerId),
    ]);
    let product = null;
    if (shown) {
      const [prices, states] = await Promise.all([
        viewerLivePrices({ sellerId, status: "LIVE" }, [shown]),
        liveSaleStates(sellerId, [shown.productId]),
      ]);
      const p = shown.product,
        stock = p.variants.length
          ? p.variants.reduce((s, x) => s + x.stock, 0)
          : p.totalStock;
      const state = states.get(shown.productId);
      if (state !== "ENDED")
        product = {
          id: shown.productId,
          name: p.name,
          stock: state === "SOLD_OUT" ? 0 : stock > 0 ? stock : null,
          price:
            state === "ON" && stock > 0
              ? (prices.get(shown.productId)?.livePrice ?? null)
              : null,
        };
    }
    return {
      count: orders._count + card._count,
      amount:
        Number(orders._sum.finalAmount) +
        Math.max(
          0,
          Number(card._sum.paymentAmount) -
            Number(card._sum.partialCancelledAmount),
        ),
      coupons: coupons._sum.issuedCount ?? 0,
      product,
      sticker: getPurchaseSticker(design.stickerId).src.split("?")[0],
      motion: design.motion,
      items: rows.map((r) => ({
        id: digest(id + ":" + r.id).slice(0, 24),
        name: r.name, // 이미 닉네임이거나 가린 이름이다 — 닉네임을 다시 가리지 않는다(2026-12-26)
        receipt: r.id.startsWith("s_"),
        at: Date.parse(r.at),
      })),
    };
  });
}
