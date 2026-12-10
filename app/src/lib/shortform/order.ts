import "server-only";
// 숏폼에서 바로 구매할 때의 할인 — 주문 API 와 체크아웃 화면이 같은 계산을 쓴다.
// 숏폼 테이블이 없거나 연결이 맞지 않으면 null(평소 가격으로 주문) — 주문 자체는 절대 막지 않는다.
import { prisma } from "@/lib/prisma";
import { discountedPrice, maxShortformDiscount } from "./pricing";
import { resolveLinkedProductsWithBasis } from "./server";

export type ShortformLinePrice = { shortFormId: string; shortFormItemId: string; rate: number; price: number };

export async function shortformUnitPrice(opts: {
  sellerId: string;
  itemType: "DIRECT" | "PRODUCT";
  productId: string;
  unitPrice: number;
  shortFormItemId: string;
}): Promise<ShortformLinePrice | null> {
  if (!opts.shortFormItemId || opts.unitPrice <= 0) return null;
  try {
    const link = await prisma.shortFormProduct.findUnique({
      where: { id: String(opts.shortFormItemId).slice(0, 64) },
      include: { shortForm: { select: { id: true, sellerId: true, isPublished: true, status: true } } },
    });
    if (!link || link.shortForm.sellerId !== opts.sellerId || !link.shortForm.isPublished || link.shortForm.status !== "READY") return null;
    if (link.productId !== opts.productId || link.kind !== opts.itemType) return null;
    const [view] = await resolveLinkedProductsWithBasis(opts.sellerId, [link]);
    if (!view || !view.available || view.discountRate <= 0) return null;
    // 옵션가 등 실제 단가 기준으로 마진 상한을 한 번 더 확인
    const cap = maxShortformDiscount({ ...view.basis, price: opts.unitPrice } as typeof view.basis).max;
    const rate = Math.min(view.discountRate, cap);
    if (rate <= 0) return null;
    return { shortFormId: link.shortFormId, shortFormItemId: link.id, rate, price: discountedPrice(opts.unitPrice, rate) };
  } catch {
    return null;
  }
}

/** 주문 생성 후 숏폼 구매 기록·성과 반영(실패해도 주문에는 영향 없음). */
export async function recordShortformOrders(
  order: { id: string; sellerId: string; items: { id: string; productId: string; itemType: string }[] },
  lines: (ShortformLinePrice & { productId: string; itemType: string; listPrice: number; quantity: number })[],
) {
  try {
    const { recordShortFormEvent } = await import("./server");
    for (const l of lines) {
      const item = order.items.find((i) => i.productId === l.productId && i.itemType === l.itemType);
      await prisma.shortFormOrder.create({
        data: {
          orderId: order.id,
          orderItemId: item?.id ?? null,
          shortFormId: l.shortFormId,
          shortFormItemId: l.shortFormItemId,
          sellerId: order.sellerId,
          discountRate: l.rate,
          listPrice: l.listPrice,
          salePrice: l.price,
          quantity: l.quantity,
        },
      });
    }
    for (const id of [...new Set(lines.map((l) => l.shortFormId))]) await recordShortFormEvent(id, { type: "order" });
  } catch (e) {
    console.error("[shortform] 숏폼 주문 기록 실패", (e as Error).message);
  }
}
