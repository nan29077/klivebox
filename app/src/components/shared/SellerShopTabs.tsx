"use client";

import { BrandSymbol } from "@/components/shared/BrandProvider";
import { Icon } from '@/components/shared/Icon';
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveProductEvents } from "@/lib/live/useLiveProductEvents";
import type { LiveSaleState } from "@/lib/productAccess";
import type { GeneralProducts } from "@/lib/shopGeneralProducts";
import DirectProductOptionSheet from "@/components/shared/DirectProductOptionSheet";
import ShopProductCard from "@/components/shared/ShopProductCard";

interface ShopLiveProduct {
  id: string;
  name: string;
  thumbnail: string | null;
  basePrice: number;
  /** 채널 공식 샵과 실제 방송실의 판매자가 다를 수 있다. */
  buySellerId?: string | null;
  saleState?: LiveSaleState;
}

interface LiveProduct {
  id: string;
  livePrice: number | null;
  sortOrder?: number;
  product: ShopLiveProduct;
}

interface LiveInfo {
  id: string;
  title: string;
  description: string | null;
  thumbnailImage: string | null;
  shareCode: string;
  viewerCount?: number;
  peakViewerCount?: number;
  likeCount?: number;
  isVodSaved?: boolean;
  startedAt?: string | null;
  endedAt?: string | null;
  /** 방송 전용 상품을 살 수 있는 마감 시각(종료 후 24시간) */
  buyableUntil?: string | null;
  products: LiveProduct[];
}

interface ManualProduct extends ShopLiveProduct {
  /** YouTube만 방송이 끝난 방송 전용 상품의 구매 마감 시각 */
  buyableUntil?: string | null;
}

type ShopTab = "live" | "past" | "general";

interface TabData {
  generalProducts: GeneralProducts;
  currentLives: LiveInfo[];
  endedLives: LiveInfo[];
  currentCount: number;
  pastCount: number;
  themeColor: string;
  isLive: boolean;
  manualLiveProducts: ManualProduct[];
  manualPastProducts: ManualProduct[];
}

/** 방송 대표 가격(최저가) */
function liveMinPrice(live: LiveInfo): number | null {
  const prices = live.products.map((p) => p.livePrice ?? p.product.basePrice).filter((n) => n > 0);
  if (prices.length === 0) return null;
  return Math.min(...prices);
}

function formatBroadcastDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "방송일 미정";
  return new Date(dateStr).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
}

/** 방송 전용 상품 구매 마감 표시 — 예: 12월 25일 오후 9:30 */
function formatUntil(dateStr: string): string {
  return new Date(dateStr).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatThumbnailDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "라이브";
  const d = new Date(dateStr);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 라이브`;
}

export default function SellerShopTabs({
  data, sellerSlug, sellerId,
}: {
  data: TabData; sellerSlug: string; sellerId: string;
}) {
  const { currentLives, endedLives, currentCount, pastCount, themeColor, isLive, manualLiveProducts, manualPastProducts } = data;
  const { generalProducts } = data;
  const generalCount = generalProducts ? generalProducts.regular.length + generalProducts.simple.length : 0;
  const tabs: { id: ShopTab; label: string; count: number }[] = [
    { id: "live", label: "현재 라이브 중 상품", count: currentCount },
    { id: "past", label: "지난 방송 상품", count: pastCount },
  ];
  if (generalProducts) tabs.push({ id: "general", label: "일반상품", count: generalCount });
  const [selected, setSelected] = useState<ShopTab | null>(null);
  const defaultTab = isLive ? "live" : pastCount > 0 ? "past" : generalProducts ? "general" : "live";
  const activeTab = selected && tabs.some((tab) => tab.id === selected) ? selected : defaultTab;
  const [directId, setDirectId] = useState<string | null>(null);
  const directDetail = generalProducts?.simple.find((p) => p.id === directId);
  // 방송 도중 말로 등록한 새 상품과 품절을 열어 둔 샵에서도 반영한다.
  // 수동 방송에는 상품 알림이 없고, 동시 방송에서는 브라우저 연결을 방송실 수만큼 열지 않는다.
  const router = useRouter();
  const watching = activeTab === "live" && isLive;
  const refreshLive = useCallback(() => {
    if (!document.hidden) router.refresh();
  }, [router]);
  useLiveProductEvents(watching && currentLives.length === 1 ? currentLives[0].shareCode : undefined, refreshLive);
  useEffect(() => {
    if (!watching) return;
    const timer = window.setInterval(refreshLive, 30000);
    document.addEventListener("visibilitychange", refreshLive);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshLive);
    };
  }, [watching, refreshLive]);
  const [openLiveId, setOpenLiveId] = useState<string | null>(null);

  function productLink(product: ShopLiveProduct, liveId?: string) {
    const params = new URLSearchParams();
    const seller = product.buySellerId || sellerId;
    if (seller) params.set("sellerId", seller);
    if (liveId) params.set("live", liveId);
    params.set("ref", sellerSlug);
    return "/products/" + product.id + "?" + params;
  }

  function liveCard(product: ShopLiveProduct, number: number, liveId?: string, livePrice?: number | null) {
    const state = product.saleState;
    const status = state === "SOLD_OUT" ? "품절" : state === "ENDED" ? "판매 종료"
      : state === "WAIT" ? "방송 시작 후 구매 가능" : state === "ON" ? undefined : "판매 준비 중";
    // 셀러샵에서는 방송 특가인 경우에만 방송 주문으로 연결한다.
    return (
      <ShopProductCard
        key={product.id}
        id={product.id}
        name={product.name}
        thumbnail={product.thumbnail}
        number={number}
        status={status}
        liveId={liveId ?? "shop"}
        price={livePrice || product.basePrice}
        comparePrice={product.basePrice}
        href={productLink(product, livePrice ? liveId : undefined)}
      />
    );
  }

  return (
    <div className="mt-4">
      <div data-testid="shop-product-tabs" className={`sticky top-14 z-20 grid border-b border-gray-100 bg-white ${generalProducts ? "grid-cols-[1.3fr_1.05fr_0.85fr]" : "grid-cols-2"}`}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab === tab.id}
            onClick={() => setSelected(tab.id)}
            className={`flex min-h-12 flex-wrap items-center justify-center gap-x-1 border-b-2 px-1 py-2 text-xs tracking-tight min-[360px]:text-[13px] ${
              activeTab === tab.id ? "border-current font-bold" : "border-transparent font-medium text-slate-500 hover:text-slate-700"
            }`}
            style={activeTab === tab.id ? { color: themeColor } : undefined}
          >
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              {tab.id === "live" && isLive && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500 motion-safe:animate-pulse" />}
              {tab.label}
            </span>
            {tab.count > 0 && <span className="text-[11px] font-bold tabular-nums">{tab.count}</span>}
          </button>
        ))}
      </div>

      {/* ───── 탭 콘텐츠 ───── */}
      <div className="px-4 py-5">
        {activeTab === "general" && generalProducts && (
          <section aria-label="일반상품" className="animate-fade-in">
            {generalCount === 0 ? (
              <p className="rounded-2xl bg-white px-3 py-12 text-center text-sm text-slate-500">판매 중인 일반상품이 없습니다</p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {generalProducts.regular.map((p) => (
                  <ShopProductCard
                    key={p.id} id={p.id} name={p.name} thumbnail={p.thumbnail} number={p.number}
                    price={p.basePrice} comparePrice={p.comparePrice} status={p.soldOut ? "품절" : undefined}
                    href={productLink(p)}
                  />
                ))}
                {generalProducts.simple.map((p) => (
                  <ShopProductCard
                    key={`direct-${p.id}`} id={p.id} name={p.name} thumbnail={p.images[0] || null}
                    price={p.price} status={p.stock <= 0 ? "품절" : undefined}
                    note={p.shippingFee ? `배송비 ${p.shippingFee.toLocaleString("ko-KR")}원` : "무료배송"}
                    onOpen={() => setDirectId(p.id)}
                  />
                ))}
              </div>
            )}
            {directDetail && (
              <DirectProductOptionSheet
                key={directDetail.id} product={directDetail}
                checkoutHref={`/checkout?type=direct&productId=${directDetail.id}&sellerId=${sellerId}&quantity=1`}
                themeColor={themeColor} onClose={() => setDirectId(null)}
              />
            )}
          </section>
        )}

        {/* ── 현재 라이브 중 상품 탭 ── */}
        {activeTab === "live" && (
          <div className="space-y-6 animate-fade-in">
            {/* YouTube만 방송은 셀러샵에서 직접 고른 순서를 사용한다. */}
            {manualLiveProducts.length > 0 && (
              <section>
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-red-500 motion-safe:animate-pulse" />
                  <h2 className="text-[15px] font-bold text-gray-900">{currentLives.length ? "함께 소개하는 상품" : "지금 라이브 중!"}</h2>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {manualLiveProducts.map((product, idx) => liveCard(product, idx + 1))}
                </div>
              </section>
            )}

            {/* 채널 공식 샵에서 동시에 진행하는 방송도 각 방송실의 상품 번호와 특가를 유지한다. */}
            {currentLives.map((live) => (
              <section key={live.id}>
                <div className="mb-1 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-red-500 motion-safe:animate-pulse" />
                  <h2 className="text-[15px] font-bold text-gray-900">지금 라이브 중!</h2>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Icon name="Eye" size={12} />{live.viewerCount || 0}명 시청
                  </span>
                </div>
                <p className="mb-3 break-words text-sm text-slate-600">{live.title}</p>
                {live.products.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {live.products.map((lp, idx) => liveCard(lp.product, (lp.sortOrder ?? idx) + 1, live.id, lp.livePrice))}
                  </div>
                ) : (
                  <p className="py-4 text-center text-xs text-gray-400">등록된 상품이 없습니다</p>
                )}
              </section>
            ))}

            {currentLives.length === 0 && manualLiveProducts.length === 0 && (
              <div className="rounded-2xl bg-white px-3 py-12 text-center text-slate-500">
                <Icon name="Live" size={32} strokeWidth={1.5} className="mx-auto mb-2 text-slate-400" />
                <p className="text-sm">{isLive ? "방송에서 소개할 상품을 준비하고 있어요." : "현재 진행 중인 라이브가 없습니다"}</p>
              </div>
            )}
          </div>
        )}

        {/* ── 지난 방송 상품 탭 ── */}
        {activeTab === "past" && (
          <div className="space-y-3 animate-fade-in">
            <div className="flex items-center gap-2 mb-1">
              <Icon name="Calendar" size={14} className="text-gray-500" />
              <h2 className="text-[15px] font-bold text-gray-900">지난 방송 상품</h2>
              {endedLives.length > 0 && <span className="text-[10px] text-gray-400">{endedLives.length}회 방송</span>}
            </div>

            {manualPastProducts.length === 0 && endedLives.length === 0 && (
              <p className="rounded-2xl bg-white px-3 py-12 text-center text-sm text-slate-500">지난 방송 상품이 없습니다</p>
            )}

            {/* 셀러가 고른 라이브 노출 상품('라이브 중 표시' 꺼짐) — 2026-11-25 */}
            {manualPastProducts.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5" data-testid="shop-manual-past">
                {manualPastProducts.map((p) => (
                  <ShopProductCard
                    key={p.id}
                    id={p.id}
                    name={p.name}
                    thumbnail={p.thumbnail}
                    price={p.basePrice}
                    href={productLink(p)}
                    note={p.buyableUntil ? formatUntil(p.buyableUntil) + "까지 구매 가능" : undefined}
                  />
                ))}
              </div>
            )}

            {/* 실제 라이브 커머스 지난 방송 */}
            {endedLives.map((live) => {
              const isOpen = openLiveId === live.id;
              const minPrice = liveMinPrice(live);
              return (
                <div key={live.id} className="rounded-2xl border border-gray-100 bg-white overflow-hidden shadow-sm">
                  <button
                    type="button"
                    onClick={() => setOpenLiveId(isOpen ? null : live.id)}
                    className="w-full flex items-center gap-3 p-3 text-left hover:bg-gray-50 transition-colors"
                  >
                    <div className="relative w-20 h-20 rounded-xl overflow-hidden bg-brand-100 flex-shrink-0">
                      {live.thumbnailImage ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={live.thumbnailImage} alt={live.title} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                        </>
                      ) : (
                        <>
                          <div className="grid h-full w-full place-items-center bg-gradient-to-b from-slate-50 to-slate-200">
                            <BrandSymbol alt="라이브 방송" className="h-[36%] w-[36%] object-contain" />
                          </div>
                          <div className="absolute inset-0 bg-gradient-to-t from-brand-600/70 to-transparent" />
                        </>
                      )}
                      <div className="absolute bottom-1 left-0 right-0 text-center text-white font-bold text-[7px] drop-shadow leading-tight px-0.5">
                        {formatThumbnailDate(live.endedAt || live.startedAt)}
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-[10px] text-gray-400">
                        <Icon name="Calendar" size={10} />
                        <span>{formatBroadcastDate(live.endedAt || live.startedAt)}</span>
                      </div>
                      <p className="text-[13px] font-bold text-gray-900 truncate mt-0.5">{live.title}</p>
                      <div className="flex items-center gap-2 mt-1.5">
                        <span className="text-[10px] text-gray-400 flex items-center gap-0.5">
                          <Icon name="Video" size={10} /> 상품 {live.products.length}개
                        </span>
                        <span className="text-[10px] text-gray-300 flex items-center gap-0.5">
                          <Icon name="Eye" size={10} /> {(live.peakViewerCount || live.viewerCount || 0).toLocaleString()}명
                        </span>
                      </div>
                      {minPrice !== null && (
                        <p className="text-[12px] font-bold text-gray-900 mt-1">
                          <span className="text-[9px] font-normal text-gray-400 mr-0.5">최저</span>
                          {minPrice.toLocaleString()}원~
                        </p>
                      )}
                      {live.buyableUntil && (
                        <p className="mt-1 text-[10px] font-semibold leading-snug text-brand-700" data-testid="shop-buyable-until">
                          방송 전용 상품은 {formatUntil(live.buyableUntil)}까지 구매할 수 있어요
                        </p>
                      )}
                    </div>
                    <Icon name="ChevronDown" size={18} className={`text-gray-300 flex-shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>

                  {isOpen && (
                    <div className="border-t border-gray-50 px-3 pb-3 pt-1 animate-fade-in">
                      {live.products.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2.5 mt-2">
                          {live.products.map((lp, idx) => (
                            <ShopProductCard
                              key={lp.id}
                              id={lp.product.id}
                              name={lp.product.name}
                              thumbnail={lp.product.thumbnail}
                              number={(lp.sortOrder ?? idx) + 1}
                              price={lp.product.basePrice}
                              href={productLink(lp.product)}
                            />
                          ))}
                        </div>
                      ) : (
                        <p className="text-[10px] text-gray-400 py-4 text-center">등록된 상품이 없습니다</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
