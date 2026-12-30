import "server-only";
import { inLiveWindow } from "@/lib/shippingBundle";
import { prisma } from "@/lib/prisma";
import { liveUnitPrice } from "@/lib/live/priceServer";

// 2026-12-09 장바구니 ↔ 방송 연결
//  · 방송 화면에서 담은 상품은 그 방송 id 를 장바구니에 기억한다(cart_items.liveStreamId)
//  · 장바구니로 결제할 때 그 방송 id 를 주문 상품에 실어 보내 방송 특가·출연 수수료·라방 구매 기록이 그대로 이어진다
//    (가격 확정은 언제나 주문 API 가 liveUnitPrice 로 다시 한다 — 여기 값은 화면 표시용)
//  · 결제가 끝나면 그 주문에 들어간 상품을 장바구니에서 지운다

/** 담을 때 넘어온 방송 id 가 정말 그 셀러의 방송이고 그 상품을 올린 방송인지 — 닫힌 회차는 담기 불가 */
export async function cartLiveOrigin(liveStreamId: unknown, sellerId: string, productId: string): Promise<string | null> {
  const id = typeof liveStreamId === "string" ? liveStreamId.trim().slice(0, 64) : "";
  if (!id || !sellerId || !productId) return null;
  try {
    const row = await prisma.liveStreamProduct.findUnique({
      where: { liveStreamId_productId: { liveStreamId: id, productId } },
      select: { isVisible: true, liveStream: { select: { id: true, sellerId: true, status: true, startedAt: true, endedAt: true } } },
    });
    if (!row || row.isVisible === false || row.liveStream.sellerId !== sellerId || !inLiveWindow(row.liveStream, new Date())) return null;
    return row.liveStream.id;
  } catch {
    return null;
  }
}

/**
 * 방송 판매 기간(방송 중 + 종료 후 24시간)이 아닌 방송 링크를 평소 상품으로 이어 줄 수 있는지 확인한다(2026-12-30).
 *  · 예정 방송과 끝난 지 24시간이 지난 방송은 방송 특가·방송 묶음 배송 없이 평소 가격으로 판다
 *  · 방송 전용 상품, 셀러가 방송에서 숨긴 상품, 다른 셀러의 방송은 해당하지 않는다
 * 돌려주는 값: 이어 줄 수 없으면 null, 있으면 특가가 끝난 방송인지(안내용)
 */
export async function outsideLiveWindow(liveStreamId: unknown, sellerId: string, productIds: string[]): Promise<{ priceEnded: boolean } | null> {
  const id = typeof liveStreamId === "string" ? liveStreamId.trim() : "";
  const ids = [...new Set(productIds)];
  if (!id || !sellerId || !ids.length) return null;
  const live = await prisma.liveStream.findFirst({
    where: { id, sellerId },
    select: {
      status: true, startedAt: true, endedAt: true,
      products: { where: { isVisible: true, productId: { in: ids } }, select: { livePrice: true, product: { select: { isLiveOnly: true } } } },
    },
  }).catch(() => null);
  if (!live || inLiveWindow(live, new Date())) return null;
  if (live.products.length !== ids.length || live.products.some(p => p.product.isLiveOnly)) return null;
  return { priceEnded: live.status === "ENDED" && live.products.some(p => p.livePrice != null) };
}

/** 같은 상품이 다른 방송에 다시 등장해도 원래 담은 회차만 확인한다. */
export async function cartSessions(rows: { id:string; sellerId:string; productId:string; liveStreamId:string|null }[]) {
  const ids = [...new Set(rows.flatMap(row => row.liveStreamId ? [row.liveStreamId] : []))];
  const lives = ids.length ? await prisma.liveStream.findMany({
    where: { id: { in: ids } },
    select: {
      id:true, title:true, sellerId:true, startedAt:true, endedAt:true, status:true,
      products:{ where:{ isVisible:true, productId:{ in:rows.map(row => row.productId) } }, select:{productId:true} },
    },
  }) : [];
  const byId = new Map(lives.map(l => [l.id,l]));
  const now = new Date();
  return new Map(rows.map(row => {
    const source = row.liveStreamId && byId.get(row.liveStreamId);
    const live = source && source.sellerId === row.sellerId ? source : null;
    return [row.id, row.liveStreamId ? {
      title:live?.title || "지난 방송",
      startedAt:live?.startedAt?.toISOString() ?? null,
      expiresAt:live?.endedAt ? live.endedAt.getTime()+86_400_000 : null,
      closed:!live || !inLiveWindow(live,now) || !live.products.some(p => p.productId === row.productId),
    } : null] as const;
  }));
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
      select: { userId: true, sellerId: true, liveStreamId: true, items: { where: { sourceCartItemId: { not: null } }, orderBy: { id: "asc" },
        select: { id: true, sourceCartItemId: true, quantity: true, productId: true, variantId: true } } },
    });
    if (!order?.userId || !order.items.length) return 0;
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${order.userId} FOR UPDATE`;
    let changed = 0;
    for (const item of order.items) {
      const id = item.sourceCartItemId!;
      if (id.startsWith("paid:")) continue;
      const row = { id, userId: order.userId, sellerId: order.sellerId, liveStreamId: order.liveStreamId,
        productId: item.productId, variantId: item.variantId };
      const found = await tx.cartItem.findFirst({ where: row, select: { quantity: true } });
      const taken = Math.min(found?.quantity ?? 0, item.quantity);
      // 원본 줄에 실제로 차감한 개수를 함께 기록해 중복 통지와 전체 취소를 구분한다.
      await tx.orderItem.update({ where: { id: item.id }, data: { sourceCartItemId: taken ? "paid:"+taken+":"+id : null } });
      if (!found || !taken) continue;
      if (found.quantity === taken) await tx.cartItem.delete({ where: { id } });
      else await tx.cartItem.update({ where: { id }, data: { quantity: { decrement: taken } } });
      changed++;
    }
    return changed;
  }, { isolationLevel: "ReadCommitted" }).catch(error => {
    console.error("[cart] 결제 후 장바구니 정리 실패", orderId, error);
    return 0;
  });
}
