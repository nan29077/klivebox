import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { closedLiveOnlyIds } from "@/lib/productAccess";
import { prisma } from "@/lib/prisma";
import { getShopAwareLoginPath } from "@/lib/shopLoginRedirect";
import CartClient from "@/components/shared/CartClient";
import { cartLineLivePrice } from "@/lib/cartLive";

export const dynamic = "force-dynamic";

export default async function CartPage() {
  const session = await auth();
  if (!session) redirect(getShopAwareLoginPath());

  const cartItems = await prisma.cartItem.findMany({
    where: { userId: session.user!.id },
    include: {
      variant: {
        include: {
          product: {
            select: {
              name: true,
              thumbnail: true,
              basePrice: true,
              shippingFee: true,
              freeShipping: true,
              freeShippingThreshold: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Load product info separately for items without variants
  const productIds = cartItems.map((item) => item.productId);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      variants: { where: { isActive: true }, select: { id: true, name: true, stock: true } },
      name: true,
      thumbnail: true,
      basePrice: true,
      shippingFee: true,
      freeShipping: true,
      freeShippingThreshold: true,
    },
  });
  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));
  // 판매 시간이 끝난 방송 전용 상품은 장바구니에서 미리 알려 준다
  const closedIds = await closedLiveOnlyIds(cartItems);

  const baseItems = cartItems.map((item) => {
    const product = item.variant?.product || productMap[item.productId];
    return {
      id: item.id,
      productId: item.productId,
      sellerId: item.sellerId,
      name: product?.name || "상품",
      thumbnail: product?.thumbnail || null,
      missingOptions: !item.variantId ? productMap[item.productId]?.variants : undefined,
      variantId: item.variantId,
      variantName: item.variant?.name || null,
      price: Number(item.variant?.price || product?.basePrice || 0),
      quantity: item.quantity,
      liveStreamId: item.liveStreamId ?? null,
      saleClosed: closedIds.has(item.productId),
      shippingFee: product ? Number(product.shippingFee) : 0,
      freeShipping: product ? product.freeShipping : false,
      freeShippingThreshold:
        product?.freeShippingThreshold != null
          ? Number(product.freeShippingThreshold)
          : null,
    };
  });
  // 2026-12-09 방송에서 담은 상품은 지금 결제하면 적용되는 방송 특가로 보여 준다(확정은 주문 API)
  const sellerNames = new Map(
    (await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set(cartItems.map((i) => i.sellerId))] } }, select: { id: true, shopName: true } }))
      .map((sp) => [sp.id, sp.shopName]),
  );
  const items = await Promise.all(
    baseItems.map(async (it) => {
      const lp = await cartLineLivePrice({ liveStreamId: it.liveStreamId, sellerId: it.sellerId, productId: it.productId, unitPrice: it.price });
      return { ...it, sellerName: sellerNames.get(it.sellerId) ?? null, listPrice: lp != null ? it.price : null, price: lp ?? it.price };
    }),
  );

  return (
    <div className="animate-fade-in pb-4">
      <CartClient initialItems={items} />
    </div>
  );
}
