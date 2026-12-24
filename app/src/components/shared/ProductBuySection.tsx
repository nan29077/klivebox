"use client";

import { Icon } from '@/components/shared/Icon';
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { formatPrice } from "@/lib/utils";
import AddToCartButton from "@/components/shared/AddToCartButton";
import BuyNowButton from "@/components/shared/BuyNowButton";
import WishlistButton from "@/components/shared/WishlistButton";
import GuestPurchaseModal from "@/components/shared/GuestPurchaseModal";
import { useAppDialog } from "@/components/shared/AppDialog";
import { LIVE_CART_ENABLED } from "@/lib/live/price";

interface Variant {
  id: string;
  name: string;
  price: number;
  stock: number;
}

interface OptionGroup {
  groupName: string;
  options: string[];
}

interface ProductBuySectionProps {
  productId: string;
  basePrice: number;
  variants: Variant[];
  optionGroups?: OptionGroup[];
  defaultSellerId: string | null;
  children: React.ReactNode;
  fromLive?: boolean;
  productName?: string;
  productPrice?: number;
  /** 방송 특가가 적용된 화면이면 방송 ID·특가 — 결제 화면으로 넘긴다 */
  liveStreamId?: string | null;
  livePrice?: number | null;
  /** 결제 화면에 넘길 수량(기본 1개) */
  quantity?: number;
  /** 판매가 중지됐거나 판매 시간이 지난 경우 */
  saleClosed?: boolean;
  stock: number;
  isVoice?: boolean;
}

export default function ProductBuySection({
  productId,
  basePrice,
  variants,
  optionGroups = [],
  defaultSellerId,
  children,
  fromLive = false,
  productName,
  productPrice,
  liveStreamId = null,
  livePrice = null,
  quantity = 1,
  saleClosed = false,
  stock,
  isVoice = false,
}: ProductBuySectionProps) {
  const { status } = useSession();
  const buyBar = useRef<HTMLDivElement>(null);
  // 옵션 선택과 기기 안전 영역에 따라 달라지는 구매 바 높이만 페이지 끝에 한 번 확보한다.
  useEffect(() => {
    const bar = buyBar.current;
    const surface = bar?.closest<HTMLElement>(".public-app-surface, .hq-legacy");
    if (!bar || !surface) return;
    const syncHeight = () => surface.style.setProperty("--product-buy-height", bar.offsetHeight + "px");
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      surface.style.removeProperty("--product-buy-height");
    };
  }, []);
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [groupSelections, setGroupSelections] = useState<(string | null)[]>(
    () => optionGroups.map(() => null)
  );
  const [guestModalOpen, setGuestModalOpen] = useState(false);

  const isGroupMode = optionGroups.length > 0;
  const allGroupsSelected = isGroupMode && groupSelections.every((s) => s !== null);
  const combinedName = groupSelections.filter(Boolean).join("/");
  const selectedVariantByGroup = allGroupsSelected
    ? variants.find((v) => v.name === combinedName) ?? null
    : null;

  const effectiveVariant = isGroupMode
    ? selectedVariantByGroup
    : selectedVariantId
    ? variants.find((v) => v.id === selectedVariantId) ?? null
    : null;

  const requireVariant = variants.length > 0;
  const ready = !requireVariant || !!effectiveVariant;
  const finalVariantId = effectiveVariant?.id ?? null;

  const sellerId = defaultSellerId || null;
  const available = effectiveVariant?.stock ?? stock;
  const blockedLabel = saleClosed ? "판매 종료"
    : available <= 0 ? "품절"
    : quantity > available ? `재고 부족 (남은 수량 ${available}개)`
    : !sellerId ? "판매 준비 중" : null;
  // 방송에서 들어온 상세도 장바구니에 담을 수 있다(2026-12-09) — 담은 방송을 기억해 장바구니로 살 때도 방송 특가가 이어진다
  const showCart = (!liveStreamId && !fromLive) || LIVE_CART_ENABLED;

  const notifySelectOption = () =>
    appAlert({ title: "옵션 선택", message: "옵션을 선택해 주세요.", type: "highlight" });

  // 비회원 구매 — 회원 바로구매(BuyNowButton)와 동일한 체크아웃 URL 로 이동.
  // 체크아웃·주문 API 가 세션 없이 게스트 주문으로 처리한다.
  const goGuestCheckout = () => {
    setGuestModalOpen(false);
    if (!sellerId || !ready || blockedLabel) return;
    const params = new URLSearchParams({ productId, sellerId, quantity: String(Math.max(1, Math.floor(quantity) || 1)) });
    if (finalVariantId) params.set("variantId", finalVariantId);
    if (fromLive) params.set("from", "live");
    if (liveStreamId) params.set("live", liveStreamId);
    router.push(`/checkout?${params.toString()}`);
  };

  const selectGroup = (gi: number, opt: string) => {
    setGroupSelections((prev) => {
      const next = [...prev];
      next[gi] = next[gi] === opt ? null : opt;
      return next;
    });
  };

  // 이미 선택한 값과 함께 살 수 있는 조합이 하나라도 있어야 한다.
  const canSelectGroup = (gi: number, opt: string) => {
    const next = [...groupSelections];
    next[gi] = opt;
    if (next.every((s) => s !== null)) {
      const name = next.join("/");
      return variants.some((v) => v.name === name && v.stock > 0);
    }
    return variants.some((v) => {
      if (v.stock <= 0) return false;
      const parts = v.name.split("/");
      // 옵션값 자체에 /가 있으면 조합을 모두 선택할 때 이름 전체로 확인한다.
      return parts.length !== next.length || next.every((s, i) => s === null || s === parts[i]);
    });
  };

  const renderButtons = (layout: "row" | "col") => {
    const rowClass = layout === "row";
    const notReady = requireVariant && !ready;
    const cartClass = isVoice
      ? "flex h-12 flex-1 items-center justify-center rounded-xl border border-brand-200 bg-brand-50 text-[15px] font-bold text-brand-700 transition-colors hover:bg-brand-100"
      : `${rowClass ? "flex-1 h-12" : "w-full h-10"} border border-gray-900 text-gray-900 font-semibold text-sm rounded-lg hover:bg-gray-50 transition-colors flex items-center justify-center`;
    const buyClass = isVoice
      ? "flex h-12 flex-1 items-center justify-center rounded-xl bg-brand-600 text-[15px] font-bold text-white transition-colors hover:bg-brand-700"
      : `${rowClass ? "flex-1 h-12" : "w-full h-10"} bg-black text-white font-semibold text-sm rounded-lg hover:bg-gray-800 transition-colors flex items-center justify-center gap-1.5`;
    return (
      <>
        <WishlistButton
          productId={productId}
          className={`${rowClass ? "w-12 h-12" : "w-full h-10"} flex items-center justify-center border border-gray-200 rounded-lg text-gray-500 hover:text-black transition-colors`}
          size={20}
        />
        {sellerId && !blockedLabel ? (
          notReady ? (
            <>
              {showCart && (
              <button type="button" onClick={notifySelectOption} className={cartClass}>
                장바구니
              </button>
              )}
              <button data-strong type="button" onClick={notifySelectOption} className={buyClass}>
                구매하기
              </button>
            </>
          ) : status === "loading" ? (
            <>
              {showCart && (
              <button type="button" disabled className={`${cartClass} opacity-50 cursor-not-allowed`}>
                장바구니
              </button>
              )}
              <button data-strong type="button" disabled className={`${buyClass} opacity-50 cursor-not-allowed`}>
                구매하기
              </button>
            </>
          ) : status === "unauthenticated" ? (
            <>
              {showCart && (
              <button type="button" onClick={() => setGuestModalOpen(true)} className={cartClass}>
                장바구니
              </button>
              )}
              <button data-strong type="button" onClick={() => setGuestModalOpen(true)} className={buyClass}>
                구매하기
              </button>
            </>
          ) : (
            <>
              {showCart && (
              <AddToCartButton
                productId={productId}
                liveSelection={fromLive ? { name: productName || "선택한 상품", option: effectiveVariant?.name } : undefined}
                variantId={finalVariantId}
                sellerId={sellerId}
                liveStreamId={liveStreamId}
                quantity={quantity}
                className={cartClass}
                label="장바구니"
                hideIcon
              />
              )}
              <BuyNowButton
                productId={productId}
                variantId={finalVariantId}
                sellerId={sellerId}
                fromLive={fromLive}
                liveStreamId={liveStreamId}
                quantity={quantity}
                price={liveStreamId && livePrice != null ? `방송 특가 ${formatPrice(livePrice)}` : undefined}
                label="구매하기"
                className={buyClass}
                hideIcon
              />
            </>
          )
        ) : (
          <button
            type="button"
            disabled
            className={isVoice
              ? "flex h-12 flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-[15px] font-bold text-slate-600"
              : `${rowClass ? "flex-1 h-12" : "w-full h-10"} bg-gray-200 text-gray-500 font-semibold text-sm rounded-lg flex items-center justify-center gap-1.5 cursor-not-allowed`}
          >
            <Icon name="Cart" size={16} strokeWidth={1.5} />
            {blockedLabel}
          </button>
        )}
      </>
    );
  };

  return (
    <>
      {variants.length > 0 && (
        <>
          <div className="px-4 py-4">
            <h2 className="text-[15px] font-bold text-gray-900 mb-3">옵션 선택</h2>

            {isGroupMode ? (
              <div className="space-y-4">
                {optionGroups.map((group, gi) => (
                  <div key={gi}>
                    <p className="text-xs font-semibold text-gray-500 mb-2">{group.groupName}</p>
                    <div className="flex flex-wrap gap-2">
                      {group.options.map((opt) => {
                        const selected = groupSelections[gi] === opt;
                        const unavailable = !canSelectGroup(gi, opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={saleClosed || (unavailable && !selected)}
                            onClick={() => selectGroup(gi, opt)}
                            className={`px-4 py-2.5 text-sm border rounded-lg transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                              selected
                                ? "border-black bg-black text-white tone-on"
                                : "border-gray-200 text-gray-900 hover:border-black active:bg-gray-50"
                            }`}
                          >
                            {opt}{unavailable && " (품절)"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {allGroupsSelected && (!selectedVariantByGroup || selectedVariantByGroup.stock <= 0) && (
                  <p className="text-xs text-red-500">선택한 조합은 품절이거나 존재하지 않습니다.</p>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                  const selected = v.id === selectedVariantId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={saleClosed || v.stock <= 0}
                      onClick={() => setSelectedVariantId(selected ? null : v.id)}
                      className={`px-4 py-2.5 text-sm border rounded-lg transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected
                          ? "border-black bg-black text-white tone-on"
                          : "border-gray-200 text-gray-900 hover:border-black active:bg-gray-50"
                      }`}
                    >
                      {v.name}{v.stock <= 0 && " (품절)"}
                      {v.price !== basePrice && (
                        <span className={`text-xs ml-1 ${selected ? "text-gray-300" : "text-gray-400"}`}>
                          ({formatPrice(v.price)})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="h-2 bg-gray-50" />
        </>
      )}

      {children}

      <div ref={buyBar} data-product-buy-bar className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[var(--app-w)] bg-white border-t border-gray-200 z-[65] safe-area-bottom">
        {requireVariant && !ready && !blockedLabel && (
          <p className="px-4 pt-2 text-[11px] text-gray-500">옵션을 선택해 주세요.</p>
        )}
        {effectiveVariant && (
          <div className="mx-3 mt-3 bg-brand-50 border border-brand-200 rounded-lg p-3">
            <p className="text-sm font-medium text-brand-800">
              선택된 옵션: {effectiveVariant.name}
            </p>
            <p className="text-xs text-brand-700 mt-0.5">수량: {Math.max(1, Math.floor(quantity) || 1)}개</p>
          </div>
        )}
        <div className="flex items-center gap-2 p-3">
          {renderButtons("row")}
        </div>
      </div>

      {/* 비회원 구매 모달 */}
      <GuestPurchaseModal
        open={guestModalOpen && ready && !blockedLabel}
        onClose={() => setGuestModalOpen(false)}
        onGuestPurchase={goGuestCheckout}
        returnUrl={typeof window !== "undefined" ? window.location.href : `/products/${productId}`}
      />
    </>
  );
}
