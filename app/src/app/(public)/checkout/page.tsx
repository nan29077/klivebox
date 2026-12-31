import { firstParams } from "@/lib/firstParams";
import {lineStock, requested} from "@/lib/purchaseStock";
import Link from "next/link";
import { cartSessions, outsideLiveWindow } from "@/lib/cartLive";
import { CART_CHECKOUT_LIMIT, CART_LIMIT_MESSAGE } from "@/lib/cartLimits";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import { visiblePayMethods } from "@/lib/payMethods";
import { getAronUsableRates } from "@/lib/aron";
import { parseQuickProductOptions, resolveSelectedOptions } from "@/lib/quickProduct";
import CheckoutClient from "./CheckoutClient";
import { shortformUnitPrice } from "@/lib/shortform/order";
import { liveUnitPrice } from "@/lib/live/priceServer";

export const dynamic = "force-dynamic";

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: {
    type?: string;
    productId?: string;
    variantId?: string;
    sellerId?: string;
    quantity?: string;
    /** 일반상품 옵션 선택값 JSON — [{ name, label }] */
    options?: string;
    /** 숏폼에서 바로 구매한 경우 숏폼 연결 상품 ID — 숏폼 전용 할인 적용 */
    sf?: string;
    /** 방송 화면에서 구매한 경우 방송 ID — 방송 특가 적용(방송 중 + 종료 후 24시간) */
    live?: string;
    /** 2026-12-09 장바구니 결제 — 장바구니 줄 id 목록(쉼표). 같은 셀러 상품만, 회원만 */
    cart?: string;
  };
}) {
  searchParams = firstParams(searchParams);
  // 비회원 주문 지원 — 세션이 없어도 진행하고, 클라이언트에 isGuest 로 전달한다.
  const session = await auth();
  const isGuest = !session;

  const { type, productId, variantId, sellerId, quantity, options, sf, live: liveParam, cart } = searchParams;
  // 알리·유니온 결제 가능한 통화별 환율 (키·SID·환율이 다 있는 통화만)
  const foreignRates = await getAronUsableRates();
  const foreignReady = Object.keys(foreignRates).length > 0;

  // ── 장바구니 결제(2026-12-09) ──
  // 장바구니에서 고른 줄(같은 셀러)을 한 주문으로 결제한다. 방송에서 담은 줄은 그 방송 특가로 보여 주고
  // 주문 API 에 방송 id 를 실어 보낸다(가격 확정·출연 수수료 기록은 주문 API 가 다시 한다).
  if (cart) {
    if (!session?.user?.id) redirect("/auth/login?callbackUrl=/cart");
    const ids = cart.split(",").map(s => s.trim());
    const invalidCart = (message: string) => (
      <div className="mx-auto max-w-md px-5 py-20 text-center" role="alert">
        <p className="mb-5 text-sm">{message}</p>
        <Link href="/cart" className="font-semibold text-brand-700 underline">장바구니에서 다시 선택하기</Link>
      </div>
    );
    if (ids.length > CART_CHECKOUT_LIMIT) return invalidCart(CART_LIMIT_MESSAGE);
    const rows = ids.length
      ? await prisma.cartItem.findMany({
          where: { id: { in: ids }, userId: session.user.id },
          include: {
            product: { select: { id: true, name: true, thumbnail: true, basePrice: true,isActive:true,totalStock:true,optionGroups:true,variants:{where:{isActive:true},select:{id:true,stock:true}}, shippingFee: true, freeShipping: true, freeShippingThreshold: true } },
            variant: { select: { id: true, name: true, price: true } },
          },
          orderBy: { createdAt: "asc" },
        })
      : [];
    if (!rows.length || rows.length !== ids.length) return invalidCart("장바구니가 변경됐어요. 상품을 다시 확인해 주세요.");
    const sessions = await cartSessions(rows);
    for (const row of rows) {
      if (sessions.get(row.id)?.closed) return invalidCart("해당 방송의 판매 기간이 끝났거나 판매가 중지됐어요.");
      const left=lineStock(row.product,row.variantId);
      if(requested(rows,row)>left) return invalidCart(row.product.name+" · "+(left?"남은 수량 "+left+"개":"품절 또는 옵션 변경")+" · 수량이나 옵션을 다시 선택해 주세요.");
    }
    const cartSellerId = rows[0].sellerId;
    // 여러 셀러 상품은 셀러마다 따로 결제한다(장바구니 화면이 셀러별로 나눠 보낸다)
    if (rows.some((r) => r.sellerId !== cartSellerId || r.liveStreamId !== rows[0].liveStreamId)) redirect("/cart");
    const cartSeller = await prisma.sellerProfile.findUnique({
      where: { id: cartSellerId },
      select: { id: true, shopName: true, enabledPayMethods: true },
    });
    if (!cartSeller) redirect("/cart");
    const cartLines = await Promise.all(
      rows.map(async (r) => {
        const unit = r.variant ? Number(r.variant.price) : Number(r.product.basePrice);
        const lp = r.liveStreamId
          ? await liveUnitPrice({ sellerId: cartSeller.id, productId: r.product.id, unitPrice: unit, liveStreamId: r.liveStreamId })
          : null;
        return {
          itemType: "PRODUCT" as const,
          sessionInfo: sessions.get(r.id),
          cartItemId: r.id, stock:lineStock(r.product,r.variantId),
          productId: r.product.id,
          name: r.product.name,
          thumbnail: r.product.thumbnail,
          sellerId: cartSeller.id,
          sellerName: cartSeller.shopName,
          variantId: r.variant?.id ?? null,
          variantName: r.variant?.name ?? null,
          price: lp ? lp.price : unit,
          listPrice: lp ? unit : null,
          // 방송에서 담은 줄은 특가가 끝났어도 방송 id 를 보낸다 — 라방 구매 기록·출연 수수료용(가격은 정가로 확정)
          liveStreamId: r.liveStreamId ?? null,
          livePrice: lp ? lp.price : null,
          quantity: Math.max(1, r.quantity),
          shippingFee: Number(r.product.shippingFee || 0),
          freeShipping: r.product.freeShipping,
          freeShippingThreshold: r.product.freeShippingThreshold != null ? Number(r.product.freeShippingThreshold) : null,
        };
      }),
    );
    return (
      <CheckoutClient
        items={cartLines}
        isGuest={false}
        payMethods={visiblePayMethods(cartSeller.enabledPayMethods, foreignReady)}
        foreignRates={foreignRates}
      />
    );
  }

  if (!productId || !sellerId) redirect("/");

  const qty = Math.max(1, parseInt(quantity || "1", 10) || 1);

  // ── 셀러 일반상품(DirectProduct) 결제 ──
  // 카탈로그 Product 가 아닌 별도 모델이라 조회 경로가 다르다.
  // 카탈로그 옵션(variant) 대신 상품에 담긴 옵션 JSON 을 쓴다 — 고른 값은 options 파라미터로 온다.
  if (type === "direct") {
    const [direct, directSeller] = await Promise.all([
      prisma.directProduct.findUnique({
        where: { id: productId },
        select: { id: true, name: true, images: true, price: true, shippingFee: true, stock: true, options: true, isActive: true, sellerId: true },
      }),
      prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { id: true, slug: true, shopName: true, enabledPayMethods: true } }),
    ]);
    // 상품이 없거나 비활성/품절이거나, 다른 셀러의 상품을 이 셀러 이름으로 사려는 경우 차단
    if (!direct || !direct.isActive || !directSeller || direct.sellerId !== directSeller.id) redirect("/");
    if (direct.stock < qty) redirect(directSeller.slug ? `/shop/${encodeURIComponent(directSeller.slug)}` : "/");

    // 옵션 확인 — 옵션을 안 골랐거나 그사이 품절됐으면 셀러샵으로 돌려보내 다시 고르게 한다
    let selectedRaw: unknown = [];
    try {
      selectedRaw = options ? JSON.parse(options) : [];
    } catch {}
    const resolved = resolveSelectedOptions(parseQuickProductOptions(direct.options), selectedRaw);
    if ("error" in resolved) redirect(`/shop/${directSeller.slug}`);

    const images = parseJsonArray(direct.images);
    const directShippingFee = Number(direct.shippingFee || 0);
    const directUnit = Number(direct.price) + resolved.addPrice;
    const directSf = sf
      ? await shortformUnitPrice({ sellerId: directSeller.id, itemType: "DIRECT", productId: direct.id, unitPrice: directUnit, shortFormItemId: sf })
      : null;

    return (
      <CheckoutClient
        item={{
          itemType: "DIRECT",
          productId: direct.id,
          name: direct.name,
          thumbnail: images[0] || null,
          sellerId: directSeller.id,
          sellerName: directSeller.shopName,
          variantId: null,
          variantName: resolved.label,
          selectedOptions: resolved.selected,
          // 옵션 추가금 포함 단가 (주문 생성 시 서버가 다시 계산한다) — 숏폼 구매면 숏폼 할인가
          price: directSf ? directSf.price : directUnit,
          shortFormItemId: directSf?.shortFormItemId ?? null,
          shortformRate: directSf?.rate ?? null,
          listPrice: directSf ? directUnit : null,
          quantity: qty, stock:direct.stock,
          shippingFee: directShippingFee,
          // DirectProduct 에는 무료배송 기준금액 개념이 없다 — 배송비 0원이면 무료배송.
          freeShipping: directShippingFee === 0,
          freeShippingThreshold: null,
        }}
        isGuest={isGuest}
        payMethods={visiblePayMethods(directSeller.enabledPayMethods, foreignReady)}
        foreignRates={foreignRates}
      />
    );
  }

  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      name: true,
      thumbnail: true,
      basePrice: true, isActive:true,totalStock:true,optionGroups:true,
      variants:{where:{isActive:true},select:{id:true,stock:true,price:true,name:true}},
      shippingFee: true,
      freeShipping: true,
      freeShippingThreshold: true,
    },
  });
  if (!product) redirect("/");

  // 예정 방송·끝난 지 24시간이 지난 방송 링크는 평소 상품으로 결제한다(2026-12-30)
  const live = liveParam && !(await outsideLiveWindow(liveParam, sellerId, [product.id])) ? liveParam : null;
  const stock=lineStock(product,variantId);
  const selected=product.variants.find(v=>v.id===variantId);
  const variantInfo=selected && {...selected,price:Number(selected.price)};
  if(stock<qty || (variantId && !selected) || (product.variants.length && !selected)){
    const params=new URLSearchParams({sellerId});
    if(live){params.set("live",live);params.set("from","live");}
    return <div className="mx-auto max-w-md px-5 py-20 text-center" role="alert">
      <p className="mb-5">{stock ? "남은 수량 "+stock+"개입니다." : "품절이거나 선택할 수 없는 옵션입니다."}</p>
      <Link href={"/products/"+encodeURIComponent(product.id)+"?"+params} className="text-brand-700 underline">수량이나 옵션 다시 선택하기</Link>
    </div>;
  }

  const seller = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    select: { id: true, slug: true, shopName: true, enabledPayMethods: true },
  });
  if (!seller) redirect("/");

  const unitPrice =
    variantInfo?.price ??
    Number(product.basePrice);
  const productSf = sf
    ? await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: product.id, unitPrice, shortFormItemId: sf })
    : null;
  // 방송 특가 — 방송 화면에서 들어온 구매만(숏폼 할인과는 겹치지 않음). 주문 API 가 같은 함수로 다시 계산한다.
  const productLive = !productSf && live
    ? await liveUnitPrice({ sellerId: seller.id, productId: product.id, unitPrice, liveStreamId: live })
    : null;
  const origin = !productSf && live ? live : null;
  const sessionInfo = origin ? (await cartSessions([{
    id:product.id, sellerId:seller.id, productId:product.id, liveStreamId:origin,
  }])).get(product.id) : null;
  if (origin && (!sessionInfo || sessionInfo.closed)) {
    return <div role="alert" className="mx-auto max-w-md px-5 py-20 text-center">
      <p className="mb-5 text-sm">이 방송의 판매 기간이 끝났거나 판매가 중지된 상품이에요.</p>
      <Link href={seller.slug ? "/shop/"+encodeURIComponent(seller.slug) : "/"} className="font-semibold text-brand-700 underline">셀러샵에서 다른 상품 보기</Link>
    </div>;
  }
  const price = productSf ? productSf.price : productLive ? productLive.price : unitPrice;

  const item = {
    itemType: "PRODUCT" as const,
    productId: product.id,
    name: product.name,
    thumbnail: product.thumbnail,
    sellerId: seller.id,
    sellerName: seller.shopName,
    variantId: variantInfo?.id || null, stock,
    variantName: variantInfo?.name || null,
    price,
    shortFormItemId: productSf?.shortFormItemId ?? null,
    shortformRate: productSf?.rate ?? null,
    listPrice: productSf || productLive ? unitPrice : null,
    sessionInfo,
    liveStreamId: origin,
    livePrice: productLive?.price ?? null,
    quantity: qty,
    // 배송 설정 (상품 기준)
    shippingFee: Number(product.shippingFee || 0),
    freeShipping: product.freeShipping,
    freeShippingThreshold:
      product.freeShippingThreshold != null
        ? Number(product.freeShippingThreshold)
        : null,
  };

  return (
    <CheckoutClient
      item={item}
      isGuest={isGuest}
      payMethods={visiblePayMethods(seller.enabledPayMethods, foreignReady)}
      foreignRates={foreignRates}
    />
  );
}
