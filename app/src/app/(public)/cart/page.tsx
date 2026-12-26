import {lineStock} from "@/lib/purchaseStock";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { cartSessions } from "@/lib/cartLive";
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
      variant:true,
      product:{ select:{
        id:true,name:true,thumbnail:true,basePrice:true,shippingFee:true,freeShipping:true,freeShippingThreshold:true,
        totalStock:true,isActive:true,optionGroups:true,variants:{where:{isActive:true},orderBy:{sortOrder:"asc"},select:{id:true,name:true,stock:true,price:true}}
      }},
    },
    orderBy: { createdAt: "desc" },
  });

  // 판매 시간이 끝난 방송 전용 상품은 장바구니에서 미리 알려 준다
  const [closedIds, sessions] = await Promise.all([closedLiveOnlyIds(cartItems), cartSessions(cartItems)]);

  const baseItems = cartItems.map((item) => {
    const product = item.product;
    return {
      id: item.id,
      productId: item.productId,
      sellerId: item.sellerId,
      name: product?.name || "상품",
      thumbnail: product?.thumbnail || null,
      stock:lineStock(product,item.variantId),
      options:product.variants.map(v=>({...v,price:Number(v.price)})),
      variantId: item.variantId,
      variantName: item.variant?.name || null,
      price: Number(item.variant?.price || product?.basePrice || 0),
      quantity: item.quantity,
      liveStreamId: item.liveStreamId ?? null,
      session: sessions.get(item.id),
      saleClosed: closedIds.has(item.productId) || !!sessions.get(item.id)?.closed,
      shippingFee: product ? Number(product.shippingFee) : 0,
      freeShipping: product ? product.freeShipping : false,
      freeShippingThreshold:
        product?.freeShippingThreshold != null
          ? Number(product.freeShippingThreshold)
          : null,
    };
  });
  // 2026-12-09 방송에서 담은 상품은 지금 결제하면 적용되는 방송 특가로 보여 준다(확정은 주문 API)
  const sellers = new Map(
    (await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set(cartItems.map((i) => i.sellerId))] } }, select: { id: true, shopName: true, slug: true } }))
      .map((sp) => [sp.id, sp]),
  );
  const items = await Promise.all(
    baseItems.map(async (it) => {
      const lp = await cartLineLivePrice({ liveStreamId: it.liveStreamId, sellerId: it.sellerId, productId: it.productId, unitPrice: it.price });
      return { ...it, sellerName: sellers.get(it.sellerId)?.shopName ?? null, sellerSlug: sellers.get(it.sellerId)?.slug ?? null, listPrice: lp != null ? it.price : null, price: lp ?? it.price };
    }),
  );

  return (
    <div className="animate-fade-in pb-4">
      <CartClient initialItems={items} />
    </div>
  );
}
