import BackLink from "@/components/shared/BackLink";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { closedLiveOnlyIds } from "@/lib/productAccess";
import { prisma } from "@/lib/prisma";
import CartClient from "@/components/shared/CartClient";
import { cartLineLivePrice } from "@/lib/cartLive";
import { shopRoomSellerIds } from "@/lib/liveChannel";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import { Icon } from "@/components/shared/Icon";
import { getShopSalesPresentation } from "@/lib/shopSalesModeServer";
import { SHOP_SALES_MODE } from "@/lib/shopSalesMode";
import { isInfluencerShop } from "@/lib/kliveboxGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러샵 장바구니 — 이 셀러샵 상품만 담아 보여준다.
 *
 * 예전에는 셀러샵 하단 메뉴의 장바구니가 메인 사이트(/cart)로 나가서
 * 구매자가 셀러샵 밖으로 빠져나갔다. 셀러샵은 그 셀러만의 공간이어야 한다.
 *
 * 다른 셀러샵에 담아 둔 상품은 여기서 보여주지 않는다(언급도 하지 않는다).
 * 담기·수량·결제 흐름은 기존 장바구니 화면(CartClient)을 그대로 쓴다.
 */
export default async function ShopCartPage({
  params,
}: {
  params: Promise<{ slug: string }> | { slug: string };
}) {
  const { slug } = await Promise.resolve(params);

  const seller = await prisma.sellerProfile.findUnique({
    where: { slug },
    select: { id: true, slug: true, shopName: true, shopLogo: true },
  });
  if (!seller) notFound();
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 (2026-11-22)
  if (await isInfluencerShop(seller.id)) notFound();

  const session = await auth();
  if (!session?.user) {
    redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/cart`)}`);
  }

  // 셀러샵 판매 방식 — "주문서로 받기" 셀러샵은 장바구니 메뉴가 없다.
  // 그 전에 담아 둔 상품은 그대로 결제할 수 있게 두고, 주문서로 가는 길만 안내한다.
  const { orderFormVisible, displayMode: salesMode } = await getShopSalesPresentation({ id: seller.id });
  const orderOnly = salesMode === SHOP_SALES_MODE.ORDER_FORM;
  const showOrderFormLink = orderOnly && orderFormVisible;

  // 채널 공식 샵 한 곳에서 여러 방송실이 판매한다. 결제는 실제 판매자별로 구분한다.
  const roomIds = await shopRoomSellerIds(seller.id);
  const roomNames = new Map([[seller.id, seller.shopName]]);
  if (roomIds.length > 1) {
    const rooms = await prisma.sellerProfile.findMany({
      where: { id: { in: roomIds } }, select: { id: true, shopName: true },
    });
    rooms.forEach((room) => roomNames.set(room.id, room.shopName));
  }
  const cartItems = await prisma.cartItem.findMany({
    where: { userId: session.user.id as string, sellerId: { in: roomIds } },
    include: {
      variant: {
        include: {
          product: {
            select: {
              name: true, thumbnail: true, basePrice: true,
              shippingFee: true, freeShipping: true, freeShippingThreshold: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const productIds = cartItems.map((i) => i.productId);
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: {
          id: true, name: true, thumbnail: true, basePrice: true,
          shippingFee: true, freeShipping: true, freeShippingThreshold: true,
        },
      })
    : [];
  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));
  // 판매 시간이 끝난 방송 전용 상품은 장바구니에서 미리 알려 준다
  const closedIds = await closedLiveOnlyIds(cartItems);

  const baseItems = cartItems.map((item) => {
    const product = item.variant?.product || productMap[item.productId];
    return {
      id: item.id,
      productId: item.productId,
      sellerId: item.sellerId,
      sellerName: roomNames.get(item.sellerId),
      name: product?.name || "상품",
      thumbnail: product?.thumbnail || null,
      variantId: item.variantId,
      variantName: item.variant?.name || null,
      price: Number(item.variant?.price || product?.basePrice || 0),
      quantity: item.quantity,
      liveStreamId: item.liveStreamId ?? null,
      saleClosed: closedIds.has(item.productId),
      shippingFee: product ? Number(product.shippingFee) : 0,
      freeShipping: product ? product.freeShipping : false,
      freeShippingThreshold:
        product?.freeShippingThreshold != null ? Number(product.freeShippingThreshold) : null,
    };
  });
  // 2026-12-09 방송에서 담은 상품은 지금 결제하면 적용되는 방송 특가로 보여 준다(확정은 주문 API)
  const items = await Promise.all(
    baseItems.map(async (it) => {
      const lp = await cartLineLivePrice({ liveStreamId: it.liveStreamId, sellerId: it.sellerId, productId: it.productId, unitPrice: it.price });
      return { ...it, listPrice: lp != null ? it.price : null, price: lp ?? it.price };
    }),
  );

  return (
    <div className="animate-fade-in pb-24">
      {/* 셀러샵 전용 상단 바 — 화면 맨 위에 고정 */}
      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        mode={salesMode}
      />

      {/* 제목 — 상단 바(h-14) 바로 아래에 붙는다 */}
      <div className="sticky top-14 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback={`/shop/${slug}`} className="text-gray-500 hover:text-gray-900">
            <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">{seller.shopName} 장바구니</h1>
        </div>
      </div>

      {showOrderFormLink && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
          <p className="text-[12.5px] leading-relaxed text-brand-800">
            {seller.shopName}은(는) 지금 주문서로 주문받고 있어요.
            {items.length > 0 ? " 담아 두신 상품은 그대로 결제하실 수 있어요." : ""}
          </p>
          <Link
            href={`/shop/${slug}`}
            className="flex-none rounded-lg bg-brand-500 hover:bg-brand-600 px-3 py-2 text-[12px] font-bold text-white transition-colors"
          >
            주문서 쓰기
          </Link>
        </div>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-brand-50 flex items-center justify-center mb-3">
            <Icon name="Cart" size={30} className="text-brand-300" />
          </div>
          <p className="text-sm font-semibold text-gray-500">장바구니가 비어 있습니다</p>
          <p className="text-xs text-gray-400 mt-1">
            {seller.shopName}의 상품을 담으면 여기에서 확인하실 수 있습니다
          </p>
          <Link
            href={`/shop/${slug}`}
            className="mt-5 px-5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[13px] font-bold transition-colors"
          >
            {!orderOnly ? "쇼핑하러 가기" : showOrderFormLink ? "주문서 작성하러 가기" : "셀러샵으로 돌아가기"}
          </Link>
        </div>
      ) : (
        <CartClient initialItems={items} />
      )}

      <SellerShopBottomNav sellerSlug={slug} mode={salesMode} orderFormVisible={orderFormVisible} />
    </div>
  );
}
