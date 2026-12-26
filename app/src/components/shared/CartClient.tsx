"use client";

import {availableFor, requested, stockMessage,type SaleOption} from "@/lib/purchaseStock";
import {usePurchaseStock} from "@/lib/usePurchaseStock";
import { CART_CHECKOUT_LIMIT, CART_LIMIT_MESSAGE } from "@/lib/cartLimits";

import { NO_IMAGE } from "@/lib/defaults";
import { Icon } from '@/components/shared/Icon';
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {Minus} from 'lucide-react';
import { cn } from "@/lib/utils";
import SafeImage from "@/components/shared/SafeImage";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";
import { toShippingItem } from "@/lib/shipping";
import { planBundleShipping, type BundledOrder } from "@/lib/quickProductShipping";
import ShippingNotice from "@/components/shared/ShippingNotice";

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
  /** 방송 특가가 적용 중이면 정가(취소선 표시용) */
  listPrice?: number | null;
  /** 셀러 이름(여러 셀러 상품을 셀러별로 결제할 때 표시) */
  sellerName?: string | null;
  /** 상품을 다시 열 때 담았던 셀러의 구매 화면으로 보낸다 */
  sellerSlug?: string | null;
}

// 장바구니 할인 설정 (셀러별) — 소계가 threshold 이상이면 rate% 할인
interface CartDiscountInfo {
  threshold: number;
  rate: number;
  label: string;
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(initialItems.filter((i) => !i.saleClosed).map((i) => i.id)));
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [ordering, setOrdering] = useState(false);
  // 장바구니 할인 설정 per seller
  const [cartDiscounts, setCartDiscounts] = useState<Record<string, CartDiscountInfo | null>>({});

  // 셀러별로 방금 결제한 발송 전 주문 — 배송비를 한 번만 받는 계산용
  const [bundles, setBundles] = useState<Record<string, BundledOrder[]>>({});

  useEffect(()=>{setItems(initialItems)},[initialItems]);
  const inventory=usePurchaseStock(items.map(i=>i.productId));
  const available=(i:CartItem)=>{
    const fresh=inventory.get(i.productId);
    return fresh ? availableFor(fresh,i.variantId) : i.stock;
  };
  const room=(i:CartItem,variantId=i.variantId,stock=available(i))=>Math.max(0,stock-requested(items.filter(row=>row.id!==i.id),{...i,variantId}));
  const selectedItems = items.filter((i) => selectedIds.has(i.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  // Fetch discount info for each unique seller
  useEffect(() => {
    const sellerIds = [...new Set(items.map((i) => i.sellerId))];
    sellerIds.forEach(async (sellerId) => {
      try {
        const res = await fetch(`/api/buyer/discount-info?sellerId=${sellerId}`);
        const data = await res.json();
        setCartDiscounts((prev) => ({ ...prev, [sellerId]: data.cartDiscount || null }));
        setBundles((prev) => ({ ...prev, [sellerId]: Array.isArray(data.shippingBundle) ? data.shippingBundle : [] }));
      } catch {
        // ignore
      }
    });
  }, [items]);

  const totalPrice = selectedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  // Calculate total discount (selected items only)
  const sellerGroups = selectedItems.reduce((acc, item) => {
    if (!acc[item.sellerId]) acc[item.sellerId] = [];
    acc[item.sellerId].push(item);
    return acc;
  }, {} as Record<string, CartItem[]>);

  let totalDiscount = 0;
  const sellerDiscounts: Record<string, number> = {};
  const discountBreakdown: { label: string; amount: number; rate: number }[] = [];
  // 장바구니 할인 문턱 미달 넛지: "○○원 더 담으면 N% 할인"
  const cartDiscountNudges: { remaining: number; rate: number }[] = [];

  Object.entries(sellerGroups).forEach(([sellerId, sellerItems]) => {
    const sellerTotal = sellerItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const cartDiscount = cartDiscounts[sellerId];
    if (!cartDiscount) return;

    // 장바구니 할인 — 셀러별 소계가 기준금액 이상이면 적용 (확정 계산은 서버 api/orders)
    if (sellerTotal >= cartDiscount.threshold) {
      const cartAmount = Math.round(sellerTotal * cartDiscount.rate / 100);
      if (cartAmount > 0) {
        totalDiscount += cartAmount;
        sellerDiscounts[sellerId] = cartAmount;
        discountBreakdown.push({
          label: cartDiscount.label,
          amount: cartAmount,
          rate: cartDiscount.rate,
        });
      }
    } else {
      cartDiscountNudges.push({ remaining: cartDiscount.threshold - sellerTotal, rate: cartDiscount.rate });
    }
  });

  // 배송비: 셀러별로 주문이 생성되므로 셀러마다 계산해 더한다. 방금 결제한 주문이 있는 셀러는 배송비를 한 번만 받는다.
  const shippingPlans = Object.entries(sellerGroups).map(([sellerId, group]) => ({
    sellerId,
    plan: planBundleShipping(group.map(toShippingItem), bundles[sellerId] ?? [], { discount: sellerDiscounts[sellerId] ?? 0 }),
  }));
  const shippingFee = shippingPlans.reduce((sum, { plan }) => sum + plan.shippingFee, 0);
  const shippingRefund = shippingPlans.reduce((sum, { plan }) => sum + plan.shippingAdjust, 0);

  const finalTotal = totalPrice - totalDiscount + shippingFee - shippingRefund;

  const updateQuantity = async (itemId: string, newQuantity: number) => {
    if (newQuantity < 1) return;
    setLoading((prev) => ({ ...prev, [itemId]: true }));
    try {
      const res = await fetch("/api/cart", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, quantity: newQuantity }),
      });
      if (res.ok) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === itemId ? { ...item, quantity: newQuantity } : item
          )
        );
        router.refresh();
      } else {
        window.dispatchEvent(new Event("klb:stock"));
        void appAlert((await res.json()).error || "수량을 변경하지 못했어요.");
      }
    } catch {
      void appAlert("수량을 변경하지 못했어요.");
    } finally {
      setLoading((prev) => ({ ...prev, [itemId]: false }));
    }
  };

  const removeItem = async (itemId: string) => {
    setLoading((prev) => ({ ...prev, [itemId]: true }));
    try {
      const res = await fetch("/api/cart", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId }),
      });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== itemId));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(itemId);
          return next;
        });
        router.refresh();
      }
    } catch {
      // ignore
    } finally {
      setLoading((prev) => ({ ...prev, [itemId]: false }));
    }
  };

  // 2026-12-09 장바구니 결제 — 고른 상품을 결제 화면(/checkout?cart=…)으로 넘긴다.
  // 결제 화면이 방송 특가·쿠폰·결제수단·배송지를 받고 실제 결제(PG)까지 이어진다. 주문은 셀러마다 하나라
  // 여러 셀러 상품을 고르면 셀러를 골라 하나씩 결제한다. (예전에는 여기서 결제 없이 주문만 만들고
  // '주문 완료'로 끝나 30분 뒤 주문이 지워졌다)
  const [sellerPick, setSellerPick] = useState(false);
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
  const handleOrder = async () => {
    if (selectedItems.length === 0) {
      appAlert("주문할 상품을 선택해주세요.");
      return;
    }
    const groups = Object.values(sellerGroups);
    if (groups.length > 1) {
      setSellerPick(true);
      return;
    }
    goCheckout(selectedItems);
  };

  const cartHeader = (
    <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3">
      <div className="flex items-center gap-3">
        <button aria-label="뒤로 가기" onClick={() => router.back()} className="text-gray-500 hover:text-gray-900">
          <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
        </button>
        <h1 className="text-base font-bold text-gray-900">장바구니</h1>
        <span className="text-xs text-gray-400">{items.length}개</span>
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
      {/* Discount banner */}
      {discountBreakdown.length > 0 && (
        <div className="mx-4 mt-4">
          <div className="bg-gradient-to-r from-brand-50 to-purple-50 rounded-xl border border-brand-100 p-3">
            <div className="flex items-center gap-2 mb-1">
              <Icon name="Tag" size={14} className="text-brand-600" />
              <span className="text-xs font-bold text-brand-700">할인 혜택 적용 중!</span>
            </div>
            <div className="space-y-1">
              {discountBreakdown.map((d, i) => (
                <div key={i} className="flex items-center justify-between text-[11px]">
                  <span className="text-gray-600">
                    <Icon name="Cart" size={10} className="inline mr-0.5 text-brand-500" />{d.label} ({d.rate}%)
                  </span>
                  <span className="text-brand-600 font-semibold">-{formatPrice(d.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 장바구니 할인 문턱 미달 넛지 */}
      {cartDiscountNudges.length > 0 && (
        <div className="mx-4 mt-2">
          <div className="bg-brand-50 rounded-xl border border-brand-100 p-3 space-y-1">
            {cartDiscountNudges.map((n, i) => (
              <p key={i} className="text-[11px] text-brand-700">
                <Icon name="Cart" size={12} className="inline mr-1" />
                <b>{formatPrice(n.remaining)}</b> 더 담으면 <b>{n.rate}% 장바구니 할인</b>을 받을 수 있어요!
              </p>
            ))}
          </div>
        </div>
      )}

      {/* 전체 선택 */}
      <div className="px-4 pt-4">
        <label className="flex items-center gap-2 cursor-pointer">
          <button
            onClick={toggleSelectAll}
            className={cn(
              "w-5 h-5 rounded border-2 flex items-center justify-center transition-colors flex-shrink-0",
              selectedIds.size === items.length
                ? "bg-brand-500 border-brand-500 text-white tone-on"
                : "border-gray-300 text-transparent hover:border-gray-400"
            )}
          >
            <Icon name="Check" size={13} strokeWidth={3} />
          </button>
          <span className="text-sm text-gray-700">
            전체 선택 ({selectedIds.size}/{items.length})
          </span>
        </label>
      </div>

      <div className="px-4 pt-3 space-y-3">
        {items.map((item) => {
          const isSelected = selectedIds.has(item.id);
          const options=inventory.get(item.productId)?.variants ?? item.options;
          const left=available(item);
          const limit=room(item);
          return (
            <div key={item.id} className={cn("bg-white rounded-xl border p-3 transition-all", loading[item.id] && "opacity-60", isSelected ? "border-brand-200" : "border-gray-100 opacity-70")}>
              <div className="flex gap-3">
                {/* 체크박스 */}
                <button
                  onClick={() => toggleSelect(item.id)}
                  className={cn(
                    "w-5 h-5 rounded border-2 flex items-center justify-center transition-colors flex-shrink-0 mt-7",
                    isSelected
                      ? "bg-brand-500 border-brand-500 text-white tone-on"
                      : "border-gray-300 text-transparent hover:border-gray-400"
                  )}
                >
                  <Icon name="Check" size={13} strokeWidth={3} />
                </button>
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
                    <select className="my-1 min-h-10 w-full max-w-full rounded-lg border px-1 text-xs" aria-label={item.name + " 필수 옵션"} defaultValue="" onChange={async e => {
                      const select = e.currentTarget;
                      const v=options.find(o=>o.id===select.value);
                      if(!v) return;
                      const quantity=Math.min(item.quantity,room(item,v.id,v.stock));
                      select.disabled = true;
                      try {
                        const res = await fetch("/api/cart", { method: "PATCH", headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ itemId: item.id, variantId: select.value,quantity }) });
                        if (!res.ok) throw new Error((await res.json()).error);
                        window.location.reload();
                      } catch (error) {
                        window.dispatchEvent(new Event("klb:stock"));
                        select.disabled = false;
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
                  <div className="flex items-center gap-1.5 mt-1">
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
                  <div className="flex items-center justify-between mt-2">
                    <div className="flex items-center gap-2 bg-gray-50 rounded-lg">
                      <button
                        onClick={() => updateQuantity(item.id, limit<1 ? item.quantity - 1 : Math.min(limit,item.quantity - 1))}
                        disabled={left<1 || item.quantity <= 1 || loading[item.id]}
                        className="p-1.5 text-gray-400 hover:text-gray-600 disabled:opacity-30"
                      >
                        <Minus size={14} strokeWidth={1.5} />
                      </button>
                      <span className="text-sm font-medium w-6 text-center">{item.quantity}</span>
                      <button
                        onClick={() => updateQuantity(item.id, item.quantity + 1)}
                        disabled={loading[item.id] || item.quantity>=Math.min(limit,999)}
                        className="p-1.5 text-gray-400 hover:text-gray-600 disabled:opacity-30"
                      >
                        <Icon name="Plus" size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                    <button
                      onClick={() => removeItem(item.id)}
                      disabled={loading[item.id]}
                      className="p-1.5 text-gray-300 hover:text-red-500 transition-colors disabled:opacity-30"
                    >
                      <Icon name="Delete" size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 여러 셀러 상품을 골랐을 때 — 셀러마다 따로 결제 */}
      {sellerPick && Object.keys(sellerGroups).length > 1 && (
        <div className="px-4 mt-4" data-testid="cart-seller-pick">
          <div className="bg-white rounded-xl border border-brand-200 p-4">
            <p className="text-sm font-bold text-gray-900">셀러마다 따로 결제해요</p>
            <p className="text-[11px] text-gray-500 mt-1">주문·배송이 셀러별로 나뉘어서, 한 번에 한 셀러 상품만 결제할 수 있어요. 결제할 셀러를 골라 주세요.</p>
            <div className="mt-3 space-y-2">
              {Object.entries(sellerGroups).map(([sid, group]) => {
                const sub = group.reduce((s, i) => s + i.price * i.quantity, 0);
                return (
                  <button
                    key={sid}
                    type="button"
                    onClick={() => goCheckout(group)}
                    disabled={ordering}
                    className="w-full flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left hover:border-brand-300 disabled:opacity-50"
                  >
                    <span className="text-[13px] font-medium text-gray-800 truncate">{group[0].sellerName || "셀러"} · {group.length}개</span>
                    <span className="text-[13px] font-bold text-brand-600">{formatPrice(sub)} 결제</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 결제 요약 */}
      <div className="px-4 mt-4">
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <h3 className="text-sm font-bold text-gray-900 mb-3">결제 요약</h3>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">상품 금액</span>
              <span className="font-medium">{formatPrice(totalPrice)}</span>
            </div>
            {totalDiscount > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-brand-600 flex items-center gap-1">
                  <Icon name="Tag" size={12} />
                  할인
                </span>
                <span className="font-medium text-brand-600">-{formatPrice(totalDiscount)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">배송비</span>
              <span className="font-medium">
                {shippingFee === 0 ? (
                  <span className="text-brand-600">{shippingPlans.some(({ plan }) => plan.alreadyPaid > 0 && !plan.freeApplied) ? "0원" : "무료"}</span>
                ) : (
                  formatPrice(shippingFee)
                )}
              </span>
            </div>
            {shippingRefund > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-brand-600">앞서 낸 배송비 빼기</span>
                <span className="font-medium text-brand-600">-{formatPrice(shippingRefund)}</span>
              </div>
            )}
            {shippingPlans.map(({ sellerId, plan }) => <ShippingNotice key={sellerId} plan={plan} />)}
            <div className="border-t border-gray-100 pt-2 mt-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">총 결제금액</span>
                <div className="text-right">
                  {totalDiscount > 0 && (
                    <p className="text-[10px] text-gray-400 line-through">{formatPrice(totalPrice + shippingFee)}</p>
                  )}
                  <span className="text-lg font-bold text-brand-600">
                    {formatPrice(finalTotal)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 주문 버튼 */}
      <div className="px-4 mt-4 pb-4">
        <button data-strong
          onClick={handleOrder}
          disabled={ordering || selectedItems.length === 0}
          className="btn-primary w-full py-4 text-base disabled:opacity-50"
        >
          {ordering ? (
            <span className="flex items-center justify-center gap-2">
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              결제 화면으로 이동 중...
            </span>
          ) : (
            <>
              <Icon name="Cart" size={18} strokeWidth={1.5} className="mr-2" />
              {selectedItems.length > 0 ? `선택 상품 주문하기 (${selectedItems.length})` : "상품을 선택해주세요"}
            </>
          )}
        </button>
      </div>
    </>
  );
}
