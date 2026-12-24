"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronRight } from "lucide-react";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";
import type { LiveSaleState } from "@/lib/productAccess";
import AddToCartButton from "./AddToCartButton";
import BuyNowButton from "./BuyNowButton";
import HexNumBadge from "./HexNumBadge";
import SafeImage from "./SafeImage";

export interface ShopLiveProduct {
  id: string;
  name: string;
  thumbnail: string | null;
  basePrice: number;
  comparePrice?: number | null;
  /** 채널 공식 샵과 실제 방송실의 판매자가 다를 수 있다. */
  buySellerId?: string | null;
  saleState?: LiveSaleState;
  hasVariants?: boolean;
}

interface Props {
  product: ShopLiveProduct;
  number: number;
  sellerId?: string;
  sellerSlug: string;
  liveId?: string;
  livePrice?: number | null;
}

const buttonClass = "inline-flex min-h-11 min-w-0 items-center justify-center whitespace-nowrap rounded-xl text-xs font-bold tracking-tight transition-colors min-[375px]:text-[13px]";
const cartClass = `${buttonClass} border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100`;
const buyClass = `${buttonClass} bg-brand-600 text-white hover:bg-brand-700`;

export default function ShopLiveProductCard({ product, number, sellerId, sellerSlug, liveId, livePrice }: Props) {
  const router = useRouter();
  const { status } = useSession();
  const seller = product.buySellerId || sellerId;
  // 셀러샵에서는 특가 상품만 방송 주문으로 이어진다.
  const dealId = livePrice ? liveId : undefined;
  const params = new URLSearchParams();
  if (seller) params.set("sellerId", seller);
  if (dealId) params.set("live", dealId);
  params.set("ref", sellerSlug);
  const detailHref = `/products/${product.id}?${params}`;
  const price = livePrice || product.basePrice;
  const discount = price < product.basePrice ? Math.round((1 - price / product.basePrice) * 100) : 0;
  const available = seller && product.saleState === "ON";
  const unavailableLabel = product.saleState === "SOLD_OUT" ? "품절"
    : product.saleState === "ENDED" ? "판매 종료"
    : product.saleState === "WAIT" ? "방송 시작 후 구매 가능" : "판매 준비 중";

  // 비회원은 셀러샵의 기존 로그인 안내를 따른다. 옵션은 상세에서 고른다.
  const selectOptions = () => router.push(detailHref);

  return (
    <article
      data-testid="shop-live-product"
      data-product-id={product.id}
      data-live-id={liveId ?? "shop"}
      aria-label={`${number}번 ${product.name}`}
      className="relative grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-2.5 min-[340px]:grid-cols-[5.5rem_minmax(0,1fr)] min-[390px]:grid-cols-[6.25rem_minmax(0,1fr)] min-[390px]:gap-x-3 min-[390px]:p-3"
    >
      <div className="relative min-[340px]:row-span-2">
        <SafeImage src={product.thumbnail} alt="" fallbackText={product.name} placeholder={DEFAULT_PRODUCT_IMAGE}
          width={100} height={100} className="aspect-square h-auto w-full rounded-xl bg-slate-50 object-cover" />
        <HexNumBadge size={23} fontSize={11} className="absolute -left-1 -top-1 ring-2 ring-white">{number}</HexNumBadge>
      </div>
      <Link href={detailHref} prefetch={false}
        className="flex min-w-0 items-center gap-1 after:absolute after:inset-0 after:rounded-2xl hover:text-brand-700 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-500">
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 break-words text-sm font-bold leading-snug text-slate-900">{product.name}</h3>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
            {discount > 0 && <span className="text-sm font-bold text-rose-600">{discount}%</span>}
            <strong className="text-base font-extrabold tracking-tight text-brand-700">{price.toLocaleString("ko-KR")}원</strong>
            {price < product.basePrice && <s className="text-[11px] text-slate-500">{product.basePrice.toLocaleString("ko-KR")}원</s>}
          </div>
          {available && product.hasVariants && <p className="text-xs text-slate-600">상세에서 옵션 선택</p>}
        </div>
        <ChevronRight className="shrink-0 text-slate-400" size={16} aria-hidden="true" />
      </Link>
      <div className="relative col-span-2 grid grid-cols-[1.15fr_1fr] gap-1.5 min-[340px]:col-span-1">
        {!available || !seller ? (
          <button type="button" disabled className={`${buttonClass} col-span-2 bg-slate-100 text-slate-600`}>{unavailableLabel}</button>
        ) : product.hasVariants || status !== "authenticated" ? (
          <>
            <button type="button" className={cartClass} onClick={selectOptions} disabled={status !== "authenticated"}>장바구니 담기</button>
            <button type="button" className={buyClass} onClick={selectOptions} disabled={status !== "authenticated"}>구매하기</button>
          </>
        ) : (
          <>
            <AddToCartButton productId={product.id} sellerId={seller} liveStreamId={dealId} label="장바구니 담기" className={cartClass} />
            <BuyNowButton productId={product.id} sellerId={seller} liveStreamId={dealId} label="구매하기" className={buyClass} />
          </>
        )}
      </div>
    </article>
  );
}
