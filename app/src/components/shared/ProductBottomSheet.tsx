"use client";

import {usePurchaseStock} from "@/lib/usePurchaseStock";
import {canSelect,stockMessage} from "@/lib/purchaseStock";
import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import {X, Loader2} from 'lucide-react';
import { useSession } from "next-auth/react";
import SafeImage from "@/components/shared/SafeImage";
import AddToCartButton from "@/components/shared/AddToCartButton";
import BuyNowButton from "@/components/shared/BuyNowButton";
import GuestPurchaseModal from "@/components/shared/GuestPurchaseModal";
import { useAppDialog } from "@/components/shared/AppDialog";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";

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

interface ProductData {
  stock:number;
  id: string;
  name: string;
  description: string | null;
  basePrice: number;
  comparePrice: number | null;
  thumbnail: string | null;
  images: string[];
  shippingFee: number;
  freeShipping: boolean;
  freeShippingThreshold: number | null;
  remoteAreaFee: number;
  brandName: string | null;
  avgRating: number;
  reviewCount: number;
  optionGroups: OptionGroup[] | null;
  variants: Variant[];
  defaultSellerId: string | null;
}

interface Props {
  productId: string | null;
  sellerId?: string | null;
  sellerSlug?: string;
  themeColor?: string;
  onClose: () => void;
  /** 숏폼에서 연 경우 숏폼 연결 상품 ID — '구매하기'에 숏폼 전용 할인가를 적용한다 */
  shortFormItemId?: string | null;
}

const formatPrice = (n: number) => n.toLocaleString("ko-KR") + "원";

export default function ProductBottomSheet({
  productId,
  sellerId,
  sellerSlug,
  themeColor = "#1f66d6",
  onClose,
  shortFormItemId = null,
}: Props) {
  const { status } = useSession();
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const [initialProduct, setProduct] = useState<ProductData | null>(null);
  const [loading, setLoading] = useState(false);
  const [imgIdx, setImgIdx] = useState(0);
  // 단일 flat 선택
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  // 다차원 그룹 선택: groupIndex → selectedOption
  const [groupSelections, setGroupSelections] = useState<(string | null)[]>([]);
  const [guestModalOpen, setGuestModalOpen] = useState(false);

  // 드래그로 닫기
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [visible, setVisible] = useState(false);

  // 열릴 때 슬라이드업 애니메이션
  useEffect(() => {
    if (productId) {
      setDragOffset(0);
      setSelectedVariantId(null);
      setGroupSelections([]);
      setImgIdx(0);
      setTimeout(() => setVisible(true), 10);
    } else {
      setVisible(false);
    }
  }, [productId]);

  const inventory=usePurchaseStock(productId ? [productId] : []).get(productId ?? "");
  const product=initialProduct?.id===productId && initialProduct ? inventory ?
    {...initialProduct,...inventory,basePrice:inventory.basePrice || initialProduct.basePrice} : initialProduct : null;
  // 상품 데이터 fetch
  useEffect(() => {
    if (!productId) { setProduct(null); return; }
    setLoading(true);
    const controller=new AbortController();
    const params = new URLSearchParams({ id: productId });
    if (sellerId) params.set("sellerId", sellerId);
    if (sellerSlug) params.set("ref", sellerSlug);
    fetch(`/api/products/public-detail?${params}`,{signal:controller.signal,cache:"no-store"})
      .then((r) => r.json())
      .then((d) => {
        if(controller.signal.aborted) return;
        setProduct(d.error ? null : d);
        // 그룹 선택 배열 초기화
        if (d.optionGroups?.length) {
          setGroupSelections(new Array(d.optionGroups.length).fill(null));
        }
      })
      .catch(() => {if(!controller.signal.aborted) setProduct(null)})
      .finally(() => {if(!controller.signal.aborted) setLoading(false)});
    return ()=>controller.abort();
  }, [productId, sellerId, sellerSlug]);

  const handleClose = useCallback(() => {
    setVisible(false);
    setTimeout(onClose, 280);
  }, [onClose]);

  // 터치 드래그 핸들러
  const onTouchStart = (e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0) setDragOffset(dy);
  };
  const onTouchEnd = () => {
    if (dragOffset > 100) { handleClose(); }
    else setDragOffset(0);
    dragStartY.current = null;
  };

  if (!productId) return null;

  // 다차원 그룹 모드: 선택된 조합에서 variant 찾기
  const isGroupMode = product?.optionGroups && product.optionGroups.length > 0;
  const allGroupsSelected = isGroupMode
    ? groupSelections.every((s) => s !== null)
    : false;

  let effectiveVariant: Variant | null = null;
  if (isGroupMode && allGroupsSelected) {
    const combinedName = groupSelections.join("/");
    effectiveVariant = product!.variants.find((v) => v.name === combinedName) || null;
  } else if (!isGroupMode && selectedVariantId) {
    effectiveVariant = product?.variants.find((v) => v.id === selectedVariantId) || null;
  }

  const requireVariant = product
    ? isGroupMode
      ? product.optionGroups!.length > 0
      : product.variants.length > 0
    : false;

  const ready = requireVariant
    ? isGroupMode
      ? allGroupsSelected && !!effectiveVariant
      : !!effectiveVariant
    : true;

  const left=effectiveVariant?.stock ?? product?.stock ?? 0;
  const notifySelectOption = () =>
    appAlert({ title: "옵션 선택", message: "옵션을 선택해 주세요.", type: "highlight" });

  // 바로구매 체크아웃 이동 — 회원/비회원 공통 URL.
  // 비회원은 체크아웃·주문 API 가 세션 없이 게스트 주문으로 처리한다.
  const goCheckout = () => {
    setGuestModalOpen(false);
    if (!product || !effectiveSellerId || !ready || left<=0) return;
    const params = new URLSearchParams({
      productId: product.id,
      sellerId: effectiveSellerId,
      quantity: "1",
    });
    if (effectiveVariant) params.set("variantId", effectiveVariant.id);
    if (shortFormItemId) params.set("sf", shortFormItemId);
    router.push(`/checkout?${params.toString()}`);
  };

  const displayPrice = effectiveVariant
    ? effectiveVariant.price
    : product?.basePrice || 0;

  const discountPct =
    product?.comparePrice && product.comparePrice > displayPrice
      ? Math.round((1 - displayPrice / product.comparePrice) * 100)
      : 0;

  const shippingLabel = product
    ? product.freeShipping
      ? "무료배송"
      : product.freeShippingThreshold
        ? `배송비 ${formatPrice(product.shippingFee)} · ${formatPrice(product.freeShippingThreshold)} 이상 무료`
        : product.shippingFee > 0
          ? `배송비 ${formatPrice(product.shippingFee)}`
          : "무료배송"
    : "";

  const isFreeShipping = product
    ? product.freeShipping || product.shippingFee === 0
    : false;

  const effectiveSellerId = product?.defaultSellerId || sellerId || null;

  const cartClass =
    "flex-1 h-12 border border-brand-400 text-brand-700 bg-brand-50 font-semibold text-sm rounded-xl hover:bg-brand-100 transition-colors flex items-center justify-center";
  const buyClass =
    "flex-1 h-12 text-white font-semibold text-sm rounded-xl hover:opacity-90 transition-all flex items-center justify-center gap-1.5";

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 z-[70] bg-black/50 transition-opacity duration-300 ${
          visible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onClick={handleClose}
      />

      {/* Bottom Sheet */}
      <div
        ref={sheetRef}
        className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[var(--app-w)] z-[71] bg-white rounded-t-3xl shadow-2xl flex flex-col"
        style={{
          maxHeight: "90dvh",
          transform: `translateX(-50%) translateY(${visible ? dragOffset : "100%"}px)`,
          transition: dragOffset > 0 ? "none" : "transform 0.3s cubic-bezier(0.32,0.72,0,1)",
        }}
      >
        {/* 드래그 핸들 + 헤더 (amber-50 배경) */}
        <div
          className="flex-shrink-0 bg-brand-50 rounded-t-3xl px-4 pt-3 pb-3 touch-none select-none"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          {/* 드래그 바 */}
          <div className="w-10 h-1 bg-brand-300 rounded-full mx-auto mb-3" />
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-gray-900 truncate pr-3 max-w-[85%]">
              {loading ? "불러오는 중..." : (product?.name || "상품 상세")}
            </h2>
            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 flex items-center justify-center rounded-full bg-brand-100 text-brand-600 hover:bg-brand-200 transition-colors flex-shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 콘텐츠 영역 */}
        <div className="flex-1 overflow-y-auto overscroll-contain pb-4">
          {loading && (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={32} className="animate-spin text-brand-300" />
            </div>
          )}

          {!loading && !product && (
            <div className="text-center py-16 text-gray-400">
              <Icon name="Cart" size={36} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">상품 정보를 불러올 수 없습니다</p>
            </div>
          )}

          {!loading && product && (
            <>
              {/* 이미지 갤러리 */}
              {product.images.length > 0 && (
                <div className="relative bg-gray-100">
                  <div className="aspect-square overflow-hidden">
                    <SafeImage
                      src={product.images[imgIdx] || product.thumbnail}
                      placeholder={DEFAULT_PRODUCT_IMAGE}
                      alt={product.name}
                      width={480}
                      height={480}
                      fallbackText={product.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {/* 점 네비게이션 */}
                  {product.images.length > 1 && (
                    <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
                      {product.images.map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setImgIdx(i)}
                          className={`rounded-full transition-all ${
                            i === imgIdx
                              ? "w-3 h-1.5 bg-brand-400 tone-on"
                              : "w-1.5 h-1.5 bg-white/60"
                          }`}
                        />
                      ))}
                    </div>
                  )}
                  {/* 썸네일 스트립 */}
                  {product.images.length > 1 && (
                    <div className="flex gap-1.5 px-3 py-2 bg-white border-b border-brand-100 overflow-x-auto scrollbar-hide">
                      {product.images.map((img, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setImgIdx(i)}
                          className={`w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 border-2 transition-all ${
                            i === imgIdx ? "border-brand-400" : "border-transparent"
                          }`}
                        >
                          <SafeImage
                            src={img}
                            placeholder={DEFAULT_PRODUCT_IMAGE}
                            alt=""
                            width={48}
                            height={48}
                            fallbackText=""
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 가격/정보 영역 */}
              <div className="px-4 pt-4 pb-2">
                {/* 브랜드 뱃지 */}
                {product.brandName && (
                  <span className="inline-block text-[11px] font-semibold text-brand-700 bg-brand-100 px-2 py-0.5 rounded-full mb-2 tracking-wide">
                    {product.brandName}
                  </span>
                )}
                <div className="flex items-baseline gap-2 flex-wrap">
                  {discountPct > 0 && (
                    <span className="text-xl font-bold text-red-500">{discountPct}%</span>
                  )}
                  <span className="text-2xl font-bold text-gray-900">
                    {formatPrice(displayPrice)}
                  </span>
                  {discountPct > 0 && product.comparePrice && (
                    <span className="text-sm text-gray-400 line-through">
                      {formatPrice(product.comparePrice)}
                    </span>
                  )}
                </div>

                {/* 평점 */}
                {product.avgRating > 0 && (
                  <div className="flex items-center gap-1 mt-1.5">
                    <div className="flex gap-0.5">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Icon name="Star"
                          key={i}
                          size={11}
                          className={
                            i < Math.round(product.avgRating)
                              ? "fill-brand-400 text-brand-400"
                              : "text-gray-200"
                          }
                        />
                      ))}
                    </div>
                    <span className="text-xs text-gray-500">{product.avgRating}</span>
                    <span className="text-xs text-gray-300">·</span>
                    <span className="text-xs text-gray-400">리뷰 {product.reviewCount}</span>
                  </div>
                )}
              </div>

              {/* 배송 */}
              <div className="px-4 py-2">
                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <Icon name="Truck" size={13} strokeWidth={1.5} className="text-brand-400" />
                  <span>{shippingLabel} · 3~5일 이내 배송</span>
                  {isFreeShipping && (
                    <span className="inline-block text-[10px] font-bold text-brand-700 bg-brand-100 px-1.5 py-0.5 rounded-full leading-none">
                      무료
                    </span>
                  )}
                  {product.remoteAreaFee > 0 && (
                    <span className="text-gray-400">
                      (도서산간 +{formatPrice(product.remoteAreaFee)})
                    </span>
                  )}
                </div>
              </div>

              <div className="h-px bg-brand-100 mx-4 my-2" />

              {/* 옵션 선택 — 다차원 그룹 모드 */}
              {isGroupMode && product.optionGroups!.map((group, gi) => (
                <div key={gi} className="px-4 pb-3">
                  <p className="text-xs font-semibold text-brand-700 mb-2">
                    {group.groupName}
                    {groupSelections[gi] === null && (
                      <span className="text-gray-400 font-normal ml-1">(선택해주세요)</span>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {group.options.map((opt) => {
                      const selected = groupSelections[gi] === opt;
                      // 이 옵션을 선택했을 때 조합되는 variant 재고 확인
                      const outOfStock = !canSelect(product.variants,groupSelections,gi,opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            if (outOfStock && !selected) return;
                            const ns = [...groupSelections];
                            ns[gi] = selected ? null : opt;
                            setGroupSelections(ns);
                          }}
                          disabled={outOfStock && !selected}
                          className={`px-3.5 py-2 text-sm border rounded-xl transition-all ${
                            outOfStock
                              ? "border-gray-100 text-gray-300 bg-gray-50 cursor-not-allowed line-through"
                              : selected
                                ? "border-brand-500 bg-brand-50 text-brand-800 font-semibold shadow-sm"
                                : "border-gray-200 text-gray-800 hover:border-brand-400 hover:bg-brand-50/50 active:bg-brand-50"
                          }`}
                          style={selected ? { borderColor: themeColor } : {}}
                        >
                          {opt}{outOfStock && " (품절)"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* 옵션 선택 — 단순(flat) 모드 */}
              {!isGroupMode && product.variants.length > 0 && (
                <div className="px-4 pb-3">
                  <p className="text-xs font-semibold text-brand-700 mb-2">옵션 선택</p>
                  <div className="flex flex-wrap gap-2">
                    {product.variants.map((v) => {
                      const selected = v.id === selectedVariantId;
                      const outOfStock = v.stock <= 0;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            if (outOfStock) return;
                            setSelectedVariantId(selected ? null : v.id);
                          }}
                          disabled={outOfStock}
                          className={`px-3.5 py-2 text-sm border rounded-xl transition-all ${
                            outOfStock
                              ? "border-gray-100 text-gray-300 bg-gray-50 cursor-not-allowed line-through"
                              : selected
                                ? "border-brand-500 bg-brand-50 text-brand-800 font-semibold shadow-sm"
                                : "border-gray-200 text-gray-800 hover:border-brand-400 hover:bg-brand-50/50 active:bg-brand-50"
                          }`}
                          style={selected ? { borderColor: themeColor } : {}}
                        >
                          {v.name}{outOfStock && " (품절)"}
                          {v.price !== product.basePrice && (
                            <span
                              className={`text-xs ml-1 ${selected ? "text-brand-600" : "text-gray-400"}`}
                            >
                              (
                              {formatPrice(v.price)})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 선택된 옵션 표시 */}
              {effectiveVariant && (
                <div className="mx-4 mb-3 bg-brand-50 border border-brand-200 rounded-xl p-3">
                  <p className="text-xs font-semibold text-brand-800">
                    선택: {effectiveVariant.name}
                  </p>
                  <p className="text-xs text-brand-700 mt-0.5">
                    {formatPrice(effectiveVariant.price)} · 재고 {effectiveVariant.stock.toLocaleString()}개
                  </p>
                </div>
              )}

              {/* 상품 간단 설명 */}
              {product.description && (
                <div className="px-4 pb-3">
                  <p className="text-xs text-gray-500 leading-relaxed">{product.description}</p>
                </div>
              )}

              {/* 상세페이지 바로가기 */}
              <div className="px-4 pb-4">
                <a
                  href={`/products/${product.id}${sellerSlug ? `?ref=${sellerSlug}` : ""}${sellerId ? `${sellerSlug ? "&" : "?"}sellerId=${sellerId}` : ""}`}
                  className="flex items-center justify-center gap-1.5 w-full py-2.5 text-xs text-brand-600 hover:text-brand-700 transition-colors border border-brand-100 rounded-xl hover:bg-brand-50"
                >
                  <Icon name="Package" size={12} strokeWidth={1.5} />
                  상세페이지 전체 보기
                </a>
              </div>
            </>
          )}
        </div>

        {/* 하단 고정 구매 버튼 영역 */}
        {!loading && product && (
          <div
            className="flex-shrink-0 border-t border-brand-100 bg-white px-4 pt-3"
            style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
          >
            <p role="status" className="mb-2 text-sm font-bold">{ready && formatPrice(displayPrice)+" · "}{stockMessage(left)}
              {inventory && inventory.stock!==initialProduct?.stock && " · 재고 변경"}
            </p>
            {left<=0 && requireVariant && <button className="min-h-10 underline" onClick={()=>{setSelectedVariantId(null);setGroupSelections(product.optionGroups?.map(()=>null)??[])}}>다른 옵션 선택</button>}
            {/* 옵션 미선택 안내 */}
            {requireVariant && !ready && (
              <p className="text-[11px] text-brand-500 mb-2">옵션을 선택해 주세요.</p>
            )}
            {shortFormItemId && (
              <p className="text-[11px] text-rose-600 mb-2">숏폼 할인가는 &apos;구매하기&apos;에서 적용돼요. (장바구니는 평소 가격)</p>
            )}

            <div className="flex items-center gap-2">
              {left<=0 ? <button type="button" disabled className={buyClass}>품절</button> : effectiveSellerId ? (
                !ready ? (
                  <>
                    <button
                      type="button"
                      onClick={notifySelectOption}
                      className={cartClass}
                    >
                      장바구니
                    </button>
                    <button
                      type="button"
                      onClick={notifySelectOption}
                      className={buyClass}
                      style={{ backgroundColor: themeColor, flex: "1 1 0%" }}
                    >
                      구매하기
                    </button>
                  </>
                ) : status === "loading" ? (
                  <>
                    <button type="button" disabled className={`${cartClass} opacity-50 cursor-not-allowed`}>
                      장바구니
                    </button>
                    <button
                      type="button"
                      disabled
                      className={`${buyClass} opacity-50 cursor-not-allowed`}
                      style={{ backgroundColor: themeColor, flex: "1 1 0%" }}
                    >
                      구매하기
                    </button>
                  </>
                ) : status === "unauthenticated" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setGuestModalOpen(true)}
                      className={cartClass}
                    >
                      장바구니
                    </button>
                    <button
                      type="button"
                      onClick={() => setGuestModalOpen(true)}
                      className={buyClass}
                      style={{ backgroundColor: themeColor, flex: "1 1 0%" }}
                    >
                      구매하기
                    </button>
                  </>
                ) : (
                  // 로그인 회원 — 장바구니 담기 + 바로구매
                  <>
                    <AddToCartButton
                      productId={product.id}
                      variantId={effectiveVariant?.id ?? null}
                      sellerId={effectiveSellerId}
                      className={cartClass}
                      label="장바구니"
                      hideIcon
                    />
                    <button
                      type="button"
                      onClick={goCheckout}
                      className={buyClass}
                      style={{ backgroundColor: themeColor, flex: "1 1 0%" }}
                    >
                      구매하기
                    </button>
                  </>
                )
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* 비회원 구매 모달 */}
      <GuestPurchaseModal
        open={guestModalOpen}
        onClose={() => setGuestModalOpen(false)}
        onGuestPurchase={goCheckout}
        returnUrl={typeof window !== "undefined" ? window.location.href : `/products/${productId}`}
      />
    </>
  );
}
