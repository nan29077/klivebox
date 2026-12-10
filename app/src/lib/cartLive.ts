import "server-only";
import { prisma } from "@/lib/prisma";
import { liveUnitPrice } from "@/lib/live/priceServer";

// 2026-12-09 장바구니 ↔ 방송 연결
//  · 방송 화면에서 담은 상품은 그 방송 id 를 장바구니에 기억한다(cart_items.liveStreamId)
//  · 장바구니로 결제할 때 그 방송 id 를 주문 상품에 실어 보내 방송 특가·출연 수수료·라방 구매 기록이 그대로 이어진다
//    (가격 확정은 언제나 주문 API 가 liveUnitPrice 로 다시 한다 — 여기 값은 화면 표시용)
//  · 결제가 끝나면 그 주문에 들어간 상품을 장바구니에서 지운다

/** 담을 때 넘어온 방송 id 가 정말 그 셀러의 방송이고 그 상품을 올린 방송인지 — 아니면 null(그냥 일반 담기) */
export async function cartLiveOrigin(liveStreamId: unknown, sellerId: string, productId: string): Promise<string | null> {
  const id = typeof liveStreamId === "string" ? liveStreamId.trim().slice(0, 64) : "";
  if (!id || !sellerId || !productId) return null;
  try {
    const row = await prisma.liveStreamProduct.findUnique({
      where: { liveStreamId_productId: { liveStreamId: id, productId } },
      select: { isVisible: true, liveStream: { select: { id: true, sellerId: true } } },
    });
    if (!row || row.isVisible === false || row.liveStream.sellerId !== sellerId) return null;
    return row.liveStream.id;
  } catch {
    return null;
  }
}

/** 장바구니 줄의 방송 특가(지금 결제하면 적용되는 값). 없으면 null */
export async function cartLineLivePrice(line: { liveStreamId?: string | null; sellerId: string; productId: string; unitPrice: number }): Promise<number | null> {
  if (!line.liveStreamId) return null;
  const lp = await liveUnitPrice({ sellerId: line.sellerId, productId: line.productId, unitPrice: line.unitPrice, liveStreamId: line.liveStreamId });
  return lp ? lp.price : null;
}

/** 결제한 장바구니 줄만 차감한다. 같은 결제 콜백이 재전송돼도 한 번만 처리한다. */
export async function clearPaidCartItems(orderId: string): Promise<number> {
  return prisma.$transaction(async tx => {
    // 중복 콜백은 첫 처리가 커밋된 뒤 원본 줄을 읽는다.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: { id: orderId, paymentStatus: "COMPLETED" },
      select: { userId: true, sellerId: true, items: { where: { sourceCartItemId: { not: null } }, orderBy: { id: "asc" },
        select: { id: true, sourceCartItemId: true, quantity: true, productId: true, variantId: true } } },
    });
    if (!order?.userId || !order.items.length) return 0;
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${order.userId} FOR UPDATE`;
    let changed = 0;
    for (const item of order.items) {
      const id = item.sourceCartItemId!;
      const once = await tx.orderItem.updateMany({ where: { id: item.id, sourceCartItemId: id }, data: { sourceCartItemId: null } });
      if (!once.count) continue;
      const row = { id, userId: order.userId, sellerId: order.sellerId, productId: item.productId, variantId: item.variantId };
      const removed = await tx.cartItem.deleteMany({ where: { ...row, quantity: { lte: item.quantity } } });
      if (removed.count) changed++;
      else changed += (await tx.cartItem.updateMany({ where: row, data: { quantity: { decrement: item.quantity } } })).count;
    }
    return changed;
  }, { isolationLevel: "ReadCommitted" }).catch(error => {
    console.error("[cart] 결제 후 장바구니 정리 실패", orderId, error);
    return 0;
  });
}
