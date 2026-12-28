"use client";

import { useState } from "react";
import { Loader2, Search, ShoppingCart, X } from "lucide-react";
import { nameCardDisplaySrc } from "@/lib/live/nameCardShared";
import type { LiveSaleState } from "@/lib/productAccess";
import { shippingLabel, type ProductShipping } from "@/lib/shipping";

type Actions = {
  onAddToCart?: (productId: string) => void;
  onBuyClick?: (productId: string) => void;
  cartLoading?: string | null;
};

type LiveItem = {
  id: string;
  sortOrder: number;
  isActive: boolean;
  pastRank?: number;
  saleState?: LiveSaleState;
  livePrice: number | null;
  upcomingLivePrice?: number | null;
  product: ProductShipping & { id: string; name: string; thumbnail: string | null; basePrice: number };
};

/** 시청 화면의 소개 바, 상품 목록과 장바구니에 같은 판매 상태를 표시한다. */
export function liveSaleLabel(state?: LiveSaleState) {
  if (state === "SOLD_OUT") return "품절";
  if (state === "WAIT") return "방송 시작 후 구매";
  if (state === "ENDED") return "판매 종료";
  return null;
}

export function LiveProductActions({
  productId, saleState, onAddToCart, onBuyClick, cartLoading, list = false, dark = false,
}: Actions & {
  productId: string; saleState?: LiveSaleState; list?: boolean; dark?: boolean;
}) {
  const blocked = !!liveSaleLabel(saleState);
  const size = list ? "h-10 px-4 text-[13px]" : "h-11 px-3 text-xs lg:px-4 lg:text-sm";
  const button = `inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${size}`;
  return (
    <div className="flex shrink-0 items-center gap-1.5" onClick={e => e.stopPropagation()}>
      {onAddToCart && (
        <button
          type="button"
          aria-label="장바구니 담기"
          title="장바구니 담기"
          data-testid={list ? "live-list-cart" : undefined}
          disabled={blocked || !!cartLoading}
          onClick={() => onAddToCart(productId)}
          className={`${button} !px-0 w-11 ${dark ? "bg-brand-100 text-brand-800 enabled:hover:bg-brand-200" : "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200 enabled:hover:bg-brand-100"}`}
        >
          {cartLoading === productId ? <Loader2 size={18} className="animate-spin" /> : <ShoppingCart size={18} />}
        </button>
      )}
      <button
        type="button"
        data-testid={list ? "live-list-buy" : undefined}
        disabled={blocked || !onBuyClick}
        onClick={() => onBuyClick?.(productId)}
        className={`${button} bg-brand-600 text-white enabled:hover:bg-brand-700`}
      >
        구매하기
      </button>
    </div>
  );
}

function productSections(products: LiveItem[], query: string, hideSoldOut: boolean) {
  const term = query.trim().toLowerCase();
  const number = term.match(/^#?\s*(\d+)\s*번?$/);
  const current: LiveItem[] = [];
  const past: LiveItem[] = [];
  const other: LiveItem[] = [];
  for (const item of products) {
    if (hideSoldOut && item.saleState === "SOLD_OUT") continue;
    if (number ? item.sortOrder + 1 !== Number(number[1]) : !item.product.name.toLowerCase().includes(term)) continue;
    if (item.isActive) current.push(item);
    else if (item.pastRank != null) past.push(item);
    else other.push(item);
  }
  past.sort((a, b) => a.pastRank! - b.pastRank!);
  return [
    { title: "지금 소개 중", items: current },
    { title: "지난 상품", items: past },
    { title: "기타 공개 상품", items: other },
  ];
}

export default function LiveProductList({ products, dark = false, ...actions }: Actions & {
  products: LiveItem[];
  dark?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [hideSoldOut, setHideSoldOut] = useState(false);
  const sections = productSections(products, query, hideSoldOut);
  const count = sections.reduce((sum, section) => sum + section.items.length, 0);
  const muted = dark ? "text-white/70" : "text-gray-500";
  const border = dark ? "border-white/10" : "border-gray-100";

  return (
    <div className={dark ? "text-white" : "flex min-h-0 flex-1 flex-col text-gray-900"}>
      <div className={`shrink-0 border-b px-4 pt-2 ${border}`}>
        <div className={`flex h-10 items-center gap-2 rounded-xl border px-3 focus-within:border-brand-500 ${dark ? "border-white/15 bg-white/5" : "border-gray-200 bg-gray-50"}`}>
          <Search size={17} className={muted} aria-hidden />
          <input aria-label="상품명 또는 상품번호 검색" placeholder="상품명 또는 상품번호 검색"
            className="min-w-0 flex-1 bg-transparent text-sm text-inherit outline-none placeholder:text-gray-400"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query && <button type="button" aria-label="검색어 지우기" onClick={() => setQuery("")} className="p-1"><X size={16} /></button>}
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className={muted} role="status">{query.trim() ? "검색 결과" : "전체"} {count}개</span>
          <button type="button" role="switch" aria-checked={hideSoldOut} onClick={() => setHideSoldOut(!hideSoldOut)}
            className="flex h-10 items-center gap-2 font-medium">
            품절 제외
            <span className={`flex h-5 w-9 rounded-full p-0.5 transition-colors ${hideSoldOut ? "bg-brand-600" : dark ? "bg-white/30" : "bg-gray-300"}`}>
              <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${hideSoldOut ? "translate-x-4" : ""}`} />
            </span>
          </button>
        </div>
      </div>
      <div data-testid="live-product-results" className={dark ? "" : "min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]"}>
        {!count && <p className={`px-4 py-10 text-center text-sm ${muted}`}>
          {query.trim() ? "검색 결과가 없습니다." : products.length ? "품절 상품을 제외하면 표시할 상품이 없습니다." : "등록된 상품이 없습니다."}
        </p>}
        {sections.map(({ title, items }) => items.length > 0 && (
          <section key={title} aria-label={title}>
            <h3 className={`px-4 pt-3 text-[13px] font-bold ${items[0].isActive ? dark ? "bg-brand-500/15 text-brand-200" : "bg-brand-50 text-brand-700" : ""}`}>
              {title}
            </h3>
            {items.map(item => {
              const { product, livePrice } = item;
              const price = livePrice ?? product.basePrice;
              const discount = product.basePrice > price ? Math.round(100 * (1 - price / product.basePrice)) : 0;
              const unavailable = liveSaleLabel(item.saleState);
              return (
                <div key={item.id} data-product-id={product.id}
                  className={`border-b px-4 py-3 ${border} ${item.isActive ? dark ? "bg-brand-500/15" : "bg-brand-50" : ""}`}>
                  <button type="button" className="flex w-full items-center gap-3 text-left" disabled={!!unavailable}
                    onClick={() => actions.onBuyClick?.(product.id)}>
                    <span className="relative h-16 w-16 shrink-0 rounded-xl bg-gray-100">
                      <img src={product.thumbnail ? nameCardDisplaySrc(product.thumbnail) : "/no-image.png"} alt=""
                        className="h-full w-full rounded-xl object-cover" onError={e => { e.currentTarget.src = "/no-image.png"; }} />
                      <span className="absolute -left-1 -top-1 rounded-md bg-brand-600 px-1.5 py-0.5 text-[11px] font-bold text-white">#{item.sortOrder + 1}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words text-sm font-medium">{product.name}</span>
                      <span className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-[15px] font-bold">
                        {discount > 0 && <span className="text-[#ff3b5c]">{discount}%</span>}
                        {price.toLocaleString()}원
                        {product.basePrice > price && <del className={`text-[11px] font-normal ${muted}`}>{product.basePrice.toLocaleString()}원</del>}
                      </span>
                      {item.upcomingLivePrice != null && <span className="text-xs text-[#ff3b5c]">방송 중 특가 {item.upcomingLivePrice.toLocaleString()}원 예정</span>}
                    </span>
                  </button>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {unavailable
                      ? <span className={`text-xs font-bold ${dark ? "text-rose-200" : "text-rose-700"}`}>{unavailable}</span>
                      : <span className={`break-keep text-[11px] ${muted}`}>{shippingLabel(product, price)}</span>}
                    <LiveProductActions list dark={dark} productId={product.id} saleState={item.saleState} {...actions} />
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
