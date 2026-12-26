"use client";

import {availableFor, requested, stockMessage,type SaleOption} from "@/lib/purchaseStock";
import {usePurchaseStock} from "@/lib/usePurchaseStock";
import { CART_CHECKOUT_LIMIT, CART_LIMIT_MESSAGE } from "@/lib/cartLimits";

import { NO_IMAGE } from "@/lib/defaults";
import { Icon } from '@/components/shared/Icon';
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import CartItemActions from "@/components/shared/CartItemActions";
import { notifyCartChange, saveCartItem } from "@/lib/cartItemClient";
import CartGroups, {type CartSession} from "./CartGroups";
import SafeImage from "@/components/shared/SafeImage";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";

interface CartItem {
  id: string;
  productId: string;
  sellerId: string;
  name: string;
  thumbnail: string | null;
  stock:number;
  options:SaleOption[];
  variantId: string | null;
  variantName: string | null;
  price: number;
  quantity: number;
  shippingFee: number;
  freeShipping: boolean;
  freeShippingThreshold: number | null;
  /** 방송에서 담은 상품 — 그 방송 id(결제 화면이 방송 특가로 다시 계산한다) */
  liveStreamId?: string | null;
  /** 판매 시간이 끝난 방송 전용 상품 */
  saleClosed?: boolean;
  session?:CartSession|null;
  /** 방송 특가가 적용 중이면 정가(취소선 표시용) */
  listPrice?: number | null;
  /** 셀러 이름(여러 셀러 상품을 셀러별로 결제할 때 표시) */
  sellerName?: string | null;
  /** 상품을 다시 열 때 담았던 셀러의 구매 화면으로 보낸다 */
  sellerSlug?: string | null;
}

interface CartClientProps {
  initialItems: CartItem[];
}

// 셀러 정보 없이 열면 구매 버튼이 없는 본사 상품 화면이 된다.
function productHref(item: CartItem) {
  const query = new URLSearchParams();
  if (item.sellerSlug) query.set("ref", item.sellerSlug);
  query.set("sellerId", item.sellerId);
  if (item.liveStreamId) query.set("live", item.liveStreamId);
  return `/products/${item.productId}?${query}`;
}

const formatPrice = (n: number) => n.toLocaleString("ko-KR") + "원";

export default function CartClient({ initialItems }: CartClientProps) {
  const router = useRouter();
  const { appAlert } = useAppDialog();
  // 셀러샵 컨텍스트면 "쇼핑 둘러보기/계속하기"는 메인이 아닌 해당 셀러샵 홈으로 보낸다.
  const { shop } = useShopChrome();
  const shoppingHref = shop ? `/shop/${shop.slug}` : "/";
  const [items, setItems] = useState<CartItem[]>(initialItems);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ordering, setOrdering] = useState(false);
  useEffect(()=>{setItems(initialItems)},[initialItems]);
  const inventory=usePurchaseStock(items.map(i=>i.productId));
  const available=(i:CartItem)=>{
    const fresh=inventory.get(i.productId);
    return fresh ? availableFor(fresh,i.variantId) : i.stock;
  };
  const room=(i:CartItem,variantId=i.variantId,stock=available(i))=>Math.max(0,stock-requested(items.filter(row=>row.id!==i.id && row.sellerId===i.sellerId && row.liveStreamId===i.liveStreamId),{...i,variantId}));
  const changeItem = async (itemId: string, quantity: number | null) => {
    if (busyId || ordering) return;
    setBusyId(itemId);
    try {
      await saveCartItem(itemId, quantity);
      if (quantity === null) {
        setItems(prev => prev.filter(item => item.id !== itemId));
      } else {
        setItems(prev => prev.map(item => item.id === itemId ? { ...item, quantity } : item));
      }
      router.refresh();
    } catch (error) {
      window.dispatchEvent(new Event("klb:stock"));
      void appAlert(error instanceof Error ? error.message : "장바구니를 변경하지 못했어요.");
    } finally {
      setBusyId(null);
    }
  };

  // 2026-12-09 장바구니 결제 — 고른 상품을 결제 화면(/checkout?cart=…)으로 넘긴다.
  // 셀러와 방송이 같은 상품끼리 결제 화면으로 이동한다.
  const goCheckout = (lines: CartItem[]) => {
    if (lines.length === 0) return;
    if (lines.length > CART_CHECKOUT_LIMIT) { void appAlert(CART_LIMIT_MESSAGE); return; }
    if (lines.some(line => line.saleClosed)) {
      void appAlert("판매가 끝난 방송 상품이 있어요. 장바구니에서 빼고 주문해 주세요.");
      return;
    }
    if (lines.some(line => requested(lines,line)>available(line))) {
      void appAlert("재고가 부족하거나 옵션 선택이 필요해요. 수량과 옵션을 확인해 주세요.");
      return;
    }
    setOrdering(true);
    router.push(`/checkout?cart=${encodeURIComponent(lines.map((l) => l.id).join(","))}`);
  };
  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const cartHeader = (
    <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3">
      <div className="flex items-center gap-3">
        <button aria-label="뒤로 가기" onClick={() => router.back()} className="text-gray-500 hover:text-gray-900">
          <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
        </button>
        <h1 className="text-base font-bold text-gray-900">장바구니</h1>
        <span className="text-xs text-gray-600" aria-live="polite">{items.length}종 · 총 {totalQuantity}개</span>
      </div>
    </div>
  );

  if (items.length === 0) {
    return (
      <>{cartHeader}
      <div className="text-center py-20 px-4">
        <Icon name="Cart" size={48} strokeWidth={1.5} className="mx-auto mb-3 text-gray-300" />
        <p className="text-sm text-gray-500">장바구니가 비어있습니다.</p>
        <Link
          href={shoppingHref}
          className="inline-block mt-4 text-sm text-brand-600 hover:underline"
        >
          쇼핑 둘러보기
        </Link>
      </div></>
    );
  }

  return (
    <>
      {cartHeader}
      <div className="bg-white px-4 pb-20">
      <CartGroups items={items} disabled={ordering || !!busyId} checkout={goCheckout}
        blocked={item=> item.saleClosed ? "판매 종료" : !available(item) ? "품절 또는 옵션 선택 필요"
          : item.quantity>room(item) ? "수량 조정 필요" : null}
        renderRow={(item, reason)=>{
          const options=inventory.get(item.productId)?.variants ?? item.options;
          const left=available(item);
          const limit=room(item);
          return (
            <div className="py-3">
              <div className="flex gap-3">
                <Link href={productHref(item)} className="flex-shrink-0">
                  <div className="w-20 h-20 rounded-lg overflow-hidden bg-gray-100">
                    <SafeImage placeholder={NO_IMAGE}
                      src={item.thumbnail}
                      alt={item.name}
                      width={80}
                      height={80}
                      fallbackText="No Img"
                    />
                  </div>
                </Link>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-1">
                    <p className="text-sm font-medium text-gray-900 truncate flex-1">{item.name}</p>
                  </div>
                  {item.saleClosed && (
                    <p className="mt-1 text-xs font-semibold text-red-600">방송 전용 상품 판매가 끝났어요</p>
                  )}
                  <p role="status" className="mt-1 text-xs text-gray-700">
                    {options.length && !item.variantId ? "옵션을 선택해 주세요" : stockMessage(left)}
                    {left!==item.stock && " · 재고 변경"}
                    {limit<item.quantity && left>0 && " · 수량 조정 필요"}
                  </p>
                  {options.length>0 && (
                    <select disabled={!!busyId || ordering} className="my-1 min-h-10 w-full max-w-full rounded-lg border px-1 text-xs" aria-label={item.name + " 필수 옵션"} defaultValue="" onChange={async e => {
                      const select = e.currentTarget;
                      const v=options.find(o=>o.id===select.value);
                      if(!v) return;
                      const quantity=Math.min(item.quantity,room(item,v.id,v.stock));
                      setBusyId(item.id);
                      try {
                        const res = await fetch("/api/cart", { method: "PATCH", headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ itemId: item.id, variantId: select.value,quantity }) });
                        if (!res.ok) throw new Error((await res.json()).error);
                        notifyCartChange();
                        window.location.reload();
                      } catch (error) {
                        window.dispatchEvent(new Event("klb:stock"));
                        setBusyId(null);
                        select.value = "";
                        void appAlert(error instanceof Error ? error.message : "옵션을 다시 선택해 주세요.");
                      }
                    }}>
                      <option value="" disabled>{item.variantId?"옵션 다시 선택":"필수 옵션 선택"}</option>
                      {options.map(v=>{
                        const max=room(item,v.id,v.stock);
                        const qty=Math.min(item.quantity,max);
                        return <option key={v.id} value={v.id} disabled={!qty || v.id===item.variantId}>
                          {v.name} · {(item.listPrice && item.listPrice===v.price ? item.price : v.price).toLocaleString()}원 · {stockMessage(v.stock)}{qty>0 && qty<item.quantity ? " · "+qty+"개로 변경":""}
                        </option>
                      })}
                    </select>
                  )}
                  {item.variantName && (
                    <p className="text-[11px] text-gray-400 mt-0.5">{item.variantName}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {item.listPrice != null && item.listPrice > item.price && (
                      <>
                        <span className="text-[11px] text-gray-400 line-through">{formatPrice(item.listPrice)}</span>
                        <span className="text-[10px] bg-rose-50 text-rose-600 px-1.5 py-0.5 rounded-full font-bold">방송 특가</span>
                      </>
                    )}
                    <p className="text-sm font-bold text-gray-900">
                      {formatPrice(item.price)}
                    </p>
                  </div>
                  {item.quantity > 1 && (
                    <p className="mt-1 text-xs font-semibold text-brand-700">합계 {formatPrice(item.price * item.quantity)}</p>
                  )}
                </div>
              </div>
              <CartItemActions
                name={item.name} quantity={item.quantity} canDecrease={!item.saleClosed && left > 0}
                canIncrease={!reason && item.quantity < limit}
                disabled={!!busyId || ordering} pending={busyId === item.id}
                onChange={quantity => changeItem(item.id, quantity)}
              />
            </div>
          );
        }}/>
      </div>
    </>
  );
}
