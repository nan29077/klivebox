"use client";

import { Icon } from '@/components/shared/Icon';
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {Loader2, LayoutList, Ban, PencilLine, XCircle, Package, SearchX} from 'lucide-react';
import SafeImage from "@/components/shared/SafeImage";
import { NO_IMAGE, DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";
import SellerProductRequest from "@/components/shared/SellerProductRequest";
import ProductDetailModal from "@/components/shared/ProductDetailModal";
import ProductChatPanel from "@/components/shared/ProductChatPanel";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import SellerDirectProducts from "@/components/shared/SellerDirectProducts";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { FilterSearchInput, FilterPill } from "@/components/shared/OrderFilterBar";
import { Tabs } from "@/components/ui/Tabs";
import { Switch } from "@/components/ui/Switch";
import { Modal } from "@/components/ui/Modal";
import { buttonClass } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { formatPrice } from "@/lib/format";

interface ProductInfo {
  id: string;
  name: string;
  thumbnail: string | null;
  basePrice: number;
  comparePrice?: number | null;
  isActive?: boolean;
  sellerId?: string | null;
  brand: { brandName: string } | null;
  category: { name: string } | null;
  reviewCount: number;
  description?: string | null;
  totalStock?: number;
  /** 방송에서 만든 상품 — [방송 상품 관리]에서 따로 보여 준다 */
  isLiveOnly?: boolean;
}

interface ShopProductItem {
  id: string;
  isActive: boolean;
  isApproved?: boolean;
  rejectionReason?: string | null;
  commissionRate?: number;
  // (미사용) 과거 셀러가 신청 시 직접 입력하던 판매가. 현재는 관리자 판매가(basePrice)만 사용.
  sellerPrice?: number | null;
  product: ProductInfo;
}

interface AvailableProduct {
  id: string;
  name: string;
  thumbnail: string | null;
  basePrice: number;
  // 셀러 노출 공급가(정산에 쓰는 공급가). 판매가(basePrice)는 관리자가 확정.
  supplyPrice?: number;
  // 제공 방식: SUPPLY(공급가 제공) / COMMISSION(수수료 제공)
  priceModel?: "SUPPLY" | "COMMISSION";
  commissionRate?: number | null;
  brandId?: string | null;
  brandName: string | null;
  categoryName: string | null;
  // 외부 최저가 참고용
  coupangLowestPrice?: number | null;
  naverLowestPrice?: number | null;
  requireSellerApproval?: boolean;

}

interface TabData {
  shopProducts: ShopProductItem[];
  brands?: { id: string; brandName: string }[];
  currentUserId?: string;
  currentSellerId?: string;
  availableProductsCount?: number;
  directProductCount?: number;
  /** 2026-11-26 K 라이브 박스: 소속 파트너가 있으면 '파트너 상품' 탭(그 파트너 상품만 신청) */
  partnerName?: string | null;
  partnerProductsCount?: number;
}

// 셀러 화면 표시가: 관리자가 확정한 상품 판매가 (과거 셀러 입력 판매가 sellerPrice는 사용하지 않음)
const priceOf = (sp: ShopProductItem) => sp.product.basePrice;

// 상품 신청 탭: 서버 페이지네이션 페이지당 개수
const REQUEST_PAGE_SIZE = 20;

export default function SellerProductTabs({ data }: { data: TabData }) {
  const { shopProducts: allShopProducts, brands = [], currentUserId, currentSellerId, availableProductsCount, directProductCount, partnerName, partnerProductsCount } = data;
  const shopProducts = allShopProducts.filter((sp) => !sp.product.isLiveOnly);
  const { appConfirm, appAlert } = useAppDialog();
  const router = useRouter();
  // 상품신청 메뉴 노출은 최고관리자 권한설정(productRequest 토글)을 따른다.
  const flags = useFeatureFlags();
  // 단일 5탭: 승인 대기 / 판매중 / 판매중지 / 상품 신청 / 간편 상품(DirectProduct)
  const [tab, setTab] = useState<"pending" | "active" | "paused" | "request" | "partner" | "direct">("active");
  // 상품 신청 / 파트너 상품 탭은 같은 신청 화면을 쓰고, 파트너 상품 탭은 서버에 소속 파트너 상품만 달라고 한다
  const isRequestTab = tab === "request" || tab === "partner";
  // 안내 링크(/seller/products?tab=direct 등)로 들어오면 그 탭을 연다 — 같은 화면에서 눌러도 바뀌게 주소를 지켜본다
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab") ?? null;
  useEffect(() => {
    try {
      const t = tabParam;
      // "상품 신청" 탭은 관리자 설정으로 숨겨질 수 있어 주소로는 열지 않는다
      if (t === "pending" || t === "active" || t === "paused" || t === "direct") setTab(t);
      else if (t === "partner" && partnerName && flags.productRequest) setTab("partner");
    } catch {
      // 주소를 못 읽으면 기본 탭 그대로
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);
  const [viewMode, setViewMode] = useState<"card" | "list">("card");
  const [searchQuery, setSearchQuery] = useState("");
  // ★ 상품신청 영역 검색 + 뷰모드
  const [requestSearch, setRequestSearch] = useState("");
  // 브랜드 상품(샵) 상세의 [내 샵에 담기] → ?tab=request&q=상품명 으로 들어오면
  // (상품 신청이 켜져 있을 때만) 상품 신청 탭을 열고 검색어를 채워 둔다.
  const requestQueryParam = searchParams?.get("q") ?? null;
  useEffect(() => {
    if (tabParam !== "request" || !flags.productRequest) return;
    setTab("request");
    if (requestQueryParam) setRequestSearch(requestQueryParam.slice(0, 40));
  }, [tabParam, requestQueryParam, flags.productRequest]);
  const [requestViewMode, setRequestViewMode] = useState<"card" | "list">("list");
  // ★ 상품신청 브랜드별 필터
  const [requestBrandFilter, setRequestBrandFilter] = useState("");
  // ★ 상품신청 제공 방식 필터 (전체/공급가/수수료)
  const [priceModelFilter, setPriceModelFilter] = useState<"ALL" | "SUPPLY" | "COMMISSION">("ALL");
  // ★ 상세 보기 모달
  const [detailProduct, setDetailProduct] = useState<ShopProductItem | null>(null);
  // 해당 상품이 셀러 본인이 직접 등록한 상품인지 판별
  const isOwnProduct = (sp: ShopProductItem) => !!currentSellerId && sp.product.sellerId === currentSellerId;

  const activeProducts = shopProducts.filter((sp) => sp.isActive && sp.isApproved);
  const pausedProducts = shopProducts.filter((sp) => !sp.isActive && sp.isApproved);
  // 반려된 신청 (사유 있음) 과 순수 승인 대기 분리
  const rejectedProducts = shopProducts.filter((sp) => !sp.isApproved && !!sp.rejectionReason);
  const pendingProducts = shopProducts.filter((sp) => !sp.isApproved && !sp.rejectionReason);

  // 검색 필터
  const filteredActive = activeProducts.filter(sp =>
    !searchQuery.trim() || sp.product.name.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredPending = pendingProducts.filter(sp =>
    !searchQuery.trim() || sp.product.name.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredRejected = rejectedProducts.filter(sp =>
    !searchQuery.trim() || sp.product.name.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredPaused = pausedProducts.filter(sp =>
    !searchQuery.trim() || sp.product.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // 탭별 리스트 페이지네이션 (페이지당 20개) — 카드/리스트 뷰 공용
  const activePg = usePagination(filteredActive, 20);
  const pendingPg = usePagination(filteredPending, 20);
  const rejectedPg = usePagination(filteredRejected, 20);
  const pausedPg = usePagination(filteredPaused, 20);

  // ★ 상품 신청 탭 — 검색/필터/페이지네이션 모두 서버(GET /api/products/request)에서 처리한다.
  //    전체 목록을 클라이언트로 내려받지 않으므로 상품 수가 늘어나도 페이지 이동이 정상 동작한다.
  const [requestSearchDebounced, setRequestSearchDebounced] = useState("");
  const [requestPage, setRequestPage] = useState(1);
  const [requestItems, setRequestItems] = useState<AvailableProduct[]>([]);
  const [requestTotalPages, setRequestTotalPages] = useState(1);
  const [requestTotal, setRequestTotal] = useState(0);
  const [requestLoading, setRequestLoading] = useState(false);
  // 최초 응답 수신 여부 — 로딩과 "결과 없음"을 구분하기 위함
  const [requestLoaded, setRequestLoaded] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  // 검색어 디바운스 (입력할 때마다 조회하지 않도록)
  useEffect(() => {
    const timer = setTimeout(() => setRequestSearchDebounced(requestSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [requestSearch]);

  // 검색어/필터가 바뀌면 1페이지로 되돌린다
  useEffect(() => {
    setRequestPage(1);
  }, [requestSearchDebounced, requestBrandFilter, priceModelFilter, tab]);

  // 상품 신청 목록 조회 — 탭을 열었을 때만 요청한다
  useEffect(() => {
    if (!isRequestTab || !flags.productRequest) return;

    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(requestPage),
      pageSize: String(REQUEST_PAGE_SIZE),
    });
    if (requestSearchDebounced) params.set("search", requestSearchDebounced);
    if (requestBrandFilter) params.set("brandId", requestBrandFilter);
    if (priceModelFilter !== "ALL") params.set("priceModel", priceModelFilter);
    if (tab === "partner") params.set("source", "partner");

    setRequestLoading(true);
    setRequestError(null);

    fetch(`/api/products/request?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "조회 실패");
        return res.json();
      })
      .then((d) => {
        setRequestItems(d.products ?? []);
        setRequestTotal(d.total ?? 0);
        setRequestTotalPages(d.totalPages ?? 1);
        // 서버가 범위를 벗어난 페이지를 보정한 경우 동기화
        if (typeof d.page === "number" && d.page !== requestPage) setRequestPage(d.page);
        setRequestLoaded(true);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setRequestItems([]);
        setRequestTotal(0);
        setRequestTotalPages(1);
        setRequestError(err?.message || "조회 실패");
        setRequestLoaded(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRequestLoading(false);
      });

    return () => controller.abort();
  }, [tab, flags.productRequest, requestPage, requestSearchDebounced, requestBrandFilter, priceModelFilter]);

  // ★ 판매중지/재시작/삭제 핸들러
  const [shopActionLoading, setShopActionLoading] = useState<string | null>(null);
  const handleShopProductAction = async (shopProductId: string, productId: string, action: "pauseSale" | "startSale" | "delete", productName?: string) => {
    if (action === "delete") {
      // 되돌릴 수 없는 동작이므로 어떤 상품인지 함께 보여준다.
      const target = productName ? `“${productName}”\n\n` : "";
      if (!await appConfirm({ message: `${target}정말 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`, type: "warning", confirmText: "삭제" })) return;
    }
    setShopActionLoading(shopProductId);
    try {
      const res = await fetch("/api/products/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, shopProductId, action }),
      });
      if (res.ok) {
        const okData = await res.json().catch(() => ({} as any));
        if (okData?.notice) await appAlert(okData.notice);
        router.refresh();
      } else {
        const data = await res.json();
        appAlert({ message: data.error || "작업 실패", type: "warning" });
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    }
    setShopActionLoading(null);
  };

  // ★ 신청 취소 (승인 대기 중인 타인 등록 상품 신청건 삭제)
  const [cancelLoading, setCancelLoading] = useState<string | null>(null);
  const handleCancelRequest = async (shopProductId: string) => {
    if (!await appConfirm({ message: "상품 신청을 취소하시겠습니까?", type: "warning", confirmText: "신청 취소" })) return;
    setCancelLoading(shopProductId);
    try {
      const res = await fetch(`/api/seller/shop-products/${shopProductId}`, { method: "DELETE" });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        await appAlert({ message: data.error || "신청 취소에 실패했습니다.", type: "warning" });
        setCancelLoading(null);
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
      setCancelLoading(null);
    }
  };

  // 단일 5탭 구성 (상품 신청 탭은 최고관리자 권한설정 토글에 따라 노출)
  const tabItems: { key: typeof tab; label: string; count?: number }[] = [
    { key: "pending", label: "승인 대기", count: pendingProducts.length },
    { key: "active", label: "판매중", count: activeProducts.length },
    { key: "paused", label: "판매중지", count: pausedProducts.length },
    // 탭 배지는 필터와 무관한 신청 가능 전체 수를 보여준다 (서버에서 별도 count)
    ...(flags.productRequest ? [{ key: "request" as const, label: "상품 담기", count: availableProductsCount ?? 0 }] : []),
    ...(flags.productRequest && partnerName ? [{ key: "partner" as const, label: "파트너 상품", count: partnerProductsCount ?? 0 }] : []),
    { key: "direct", label: "간편 상품", count: directProductCount ?? undefined },
  ];

  return (
    <div>
      {/* ── 단일 5탭 바 ── */}
      <Tabs
        className="mb-5"
        ariaLabel="상품 구분"
        value={tab}
        onChange={(key) => { if (key !== tab) setSearchQuery(""); setTab(key); }}
        items={tabItems}
      />

      {/* ── 간편 상품 탭 (셀러 직접 등록 DirectProduct) ── */}
      {tab === "direct" && <SellerDirectProducts />}

      {/* ── 승인대기 / 판매중 / 판매중지 탭 (검색·뷰토글 공유) ── */}
      {(tab === "pending" || tab === "active" || tab === "paused") && (
        <div className="space-y-5 animate-fade-in">

          {/* ★ 검색 + 뷰 토글 */}
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <FilterSearchInput value={searchQuery} onChange={setSearchQuery} placeholder="상품명으로 검색" />
            </div>
            {/* ★ 리스트/카드 뷰 토글 */}
            <div className="flex items-center h-10 border border-gray-200 rounded-xl overflow-hidden flex-shrink-0">
              <button
                onClick={() => setViewMode("card")}
                className={`h-full px-2.5 transition-colors ${viewMode === "card" ? "bg-gray-900 text-white tone-on" : "bg-white text-gray-400 hover:text-gray-600"}`}
                title="카드 보기"
                aria-label="카드 보기"
              >
                <Icon name="Category" size={16} />
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`h-full px-2.5 transition-colors ${viewMode === "list" ? "bg-gray-900 text-white tone-on" : "bg-white text-gray-400 hover:text-gray-600"}`}
                title="리스트 보기"
                aria-label="리스트 보기"
              >
                <LayoutList size={16} />
              </button>
            </div>
          </div>

          {/* 판매중지 상품 */}
          {tab === "paused" && (filteredPaused.length > 0 ? (
            <div className="bg-gray-50 border border-gray-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-2.5">
                <Icon name="Pause" size={16} strokeWidth={1.5} />
                <h2 className="text-sm font-bold text-gray-700">판매중지</h2>
                <StatusBadge tone="neutral">{filteredPaused.length}개</StatusBadge>
              </div>
              
              {viewMode === "card" ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {pausedPg.pageItems.map((sp) => (
                    <div key={sp.product.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden opacity-80">
                      <div className="h-28 bg-gray-100 relative overflow-hidden">
                        <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={200} height={200} fallbackText="P" className="w-full h-full object-contain grayscale-[30%]" />
                        <StatusBadge tone="neutral" className="absolute top-1 left-1">중지</StatusBadge>
                      </div>
                      <div className="p-2">
                        <p className="text-xs font-medium text-gray-900 truncate">{sp.product.name}</p>
                        <p className="text-xs font-bold text-gray-900 mt-0.5">{formatPrice(priceOf(sp))}</p>
                        {/* 노출 스위치 */}
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-[10px] text-gray-400">비노출</span>
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={false}
                              loading={shopActionLoading === sp.id}
                              onChange={() => handleShopProductAction(sp.id, sp.product.id, "startSale")}
                              label="샵 노출"
                            />
                            <button
                              onClick={() => handleShopProductAction(sp.id, sp.product.id, "delete", sp.product.name)}
                              className="h-7 w-7 bg-red-50 text-red-500 rounded-lg font-medium hover:bg-red-100 transition-colors flex items-center justify-center"
                              title="삭제"
                              aria-label="삭제"
                            >
                              <Icon name="Delete" size={14} />
                            </button>
                          </div>
                        </div>
                        {/* ★ 셀러 본인 등록 상품: 상품수정 버튼 (카드 하단) */}
                        {isOwnProduct(sp) && (
                          <button
                            onClick={() => router.push(`/seller/products/${sp.product.id}/edit`)}
                            className="mt-1 w-full text-[10px] py-1.5 bg-blue-50 text-blue-600 rounded-lg font-medium hover:bg-blue-100 transition-colors flex items-center justify-center gap-1"
                          >
                            <PencilLine size={11} /> 상품수정
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                  <div className="divide-y divide-gray-50">
                    {pausedPg.pageItems.map((sp) => (
                      <div key={sp.product.id} className="flex items-center gap-2.5 sm:gap-3 p-3 sm:p-4">
                        <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 flex items-center justify-center">
                          <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={64} height={64} fallbackText="No Img" className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] sm:text-sm font-medium text-gray-900 truncate">{sp.product.name}</p>
                          <div className="flex items-center gap-1.5 sm:gap-2 mt-0.5 flex-wrap">
                            {sp.product.brand && <span className="text-[10px] text-gray-400">{sp.product.brand.brandName}</span>}
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-[13px] sm:text-sm font-semibold">{formatPrice(priceOf(sp))}</p>
                          <StatusBadge tone="neutral">판매중지</StatusBadge>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {/* 셀러 본인 등록 상품: 수정 버튼 */}
                          {isOwnProduct(sp) && (
                            <button
                              onClick={() => router.push(`/seller/products/${sp.product.id}/edit`)}
                              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-400 hover:text-blue-600 transition-colors"
                              title="상품 수정"
                              aria-label="상품 수정"
                            >
                              <PencilLine size={15} />
                            </button>
                          )}
                          {/* 노출 스위치 (비노출 상태) */}
                          <Switch
                            checked={false}
                            loading={shopActionLoading === sp.id}
                            onChange={() => handleShopProductAction(sp.id, sp.product.id, "startSale")}
                            label="샵 노출"
                          />
                          <button
                            onClick={() => handleShopProductAction(sp.id, sp.product.id, "delete", sp.product.name)}
                            className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                            title="삭제"
                            aria-label="삭제"
                          >
                            <Icon name="Delete" size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <Pagination currentPage={pausedPg.page} totalPages={pausedPg.totalPages} onPageChange={pausedPg.setPage} />
            </div>
          ) : (
            <EmptyState icon={<Package size={24} />} title={searchQuery.trim() ? "검색 결과가 없어요" : "판매중지된 상품이 없어요"} />
          ))}

          {/* 승인 대기 + 반려 */}
          {tab === "pending" && (filteredPending.length === 0 && filteredRejected.length === 0 ? (
            <EmptyState icon={<Package size={24} />} title={searchQuery.trim() ? "검색 결과가 없어요" : "승인 대기 중인 상품이 없어요"} />
          ) : (
          <>
          {filteredPending.length > 0 && (
            <div className="bg-brand-50 border border-brand-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-2.5">
                <Icon name="Clock" size={16} strokeWidth={1.5} />
                <h2 className="text-sm font-bold text-brand-700">승인 대기</h2>
                <StatusBadge tone="pending">{filteredPending.length}개</StatusBadge>
              </div>
              
              {viewMode === "card" ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {pendingPg.pageItems.map((sp) => (
                    <div key={sp.product.id} className="bg-white rounded-xl border border-brand-100 overflow-hidden">
                      <div className="h-28 bg-gray-100 relative overflow-hidden">
                        <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={200} height={200} fallbackText="P" className="w-full h-full object-contain" />
                        <StatusBadge tone="pending" className="absolute top-1 left-1">승인 대기</StatusBadge>
                      </div>
                      <div className="p-2">
                        <p className="text-xs font-medium text-gray-900 truncate">{sp.product.name}</p>
                        <p className="text-xs font-bold text-gray-900 mt-0.5">{formatPrice(priceOf(sp))}</p>
                        {/* 타인(브랜드/관리자) 등록 상품 신청건: 신청 취소 */}
                        {!isOwnProduct(sp) && (
                          cancelLoading === sp.id ? (
                            <div className="mt-1.5 flex items-center justify-center py-1.5">
                              <Loader2 size={12} className="animate-spin text-gray-400" />
                            </div>
                          ) : (
                            <button
                              onClick={() => handleCancelRequest(sp.id)}
                              className="mt-1.5 w-full text-[10px] py-1.5 bg-red-50 text-red-500 rounded-lg font-medium hover:bg-red-100 transition-colors flex items-center justify-center gap-1"
                            >
                              <XCircle size={11} /> 신청 취소
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-brand-100 overflow-hidden">
                  <div className="divide-y divide-brand-50">
                    {pendingPg.pageItems.map((sp) => (
                      <div key={sp.product.id} className="flex items-center gap-3 p-3">
                        <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
                          <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={40} height={40} fallbackText="P" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 truncate">{sp.product.name}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            {sp.product.brand && <span className="text-[10px] text-gray-400">{sp.product.brand.brandName}</span>}
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs font-bold text-gray-900">{formatPrice(priceOf(sp))}</p>
                          <StatusBadge tone="pending">승인 대기</StatusBadge>
                        </div>
                        {/* 타인(브랜드/관리자) 등록 상품 신청건: 신청 취소 */}
                        {!isOwnProduct(sp) && (
                          cancelLoading === sp.id ? (
                            <Loader2 size={14} className="animate-spin text-gray-400 flex-shrink-0" />
                          ) : (
                            <button
                              onClick={() => handleCancelRequest(sp.id)}
                              className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors flex-shrink-0"
                              title="신청 취소"
                              aria-label="신청 취소"
                            >
                              <XCircle size={16} />
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <Pagination currentPage={pendingPg.page} totalPages={pendingPg.totalPages} onPageChange={pendingPg.setPage} />
            </div>
          )}

          {/* 반려됨 — 승인 주체가 반려한 신청 (사유 표시) */}
          {filteredRejected.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-2.5">
                <Ban size={16} strokeWidth={1.5} className="text-red-500" />
                <h2 className="text-sm font-bold text-red-600">반려됨</h2>
                <StatusBadge tone="danger">{filteredRejected.length}개</StatusBadge>
              </div>
              <div className="bg-white rounded-xl border border-red-100 overflow-hidden">
                <div className="divide-y divide-red-50">
                  {rejectedPg.pageItems.map((sp) => (
                    <div key={sp.id} className="flex items-start gap-3 p-3">
                      <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 mt-0.5">
                        <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={40} height={40} fallbackText="P" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{sp.product.name}</p>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          {sp.product.brand && <span className="text-[10px] text-gray-400">{sp.product.brand.brandName}</span>}
                          <StatusBadge tone="danger">반려</StatusBadge>
                        </div>
                        {/* 반려 사유 */}
                        <div className="mt-1.5 flex items-start gap-1 text-[11px] text-red-600 bg-red-50 border border-red-100 rounded-lg px-2 py-1.5" title={sp.rejectionReason || undefined}>
                          <Ban size={11} className="shrink-0 mt-0.5" />
                          <span className="leading-snug">반려 사유: {sp.rejectionReason}</span>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-xs font-bold text-gray-900">{formatPrice(priceOf(sp))}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <Pagination currentPage={rejectedPg.page} totalPages={rejectedPg.totalPages} onPageChange={rejectedPg.setPage} />
            </div>
          )}
          </>
          ))}

          {/* ★ 판매중 상품 (기존 '활성 상품') */}
          {tab === "active" && (filteredActive.length > 0 ? (
            <div className="bg-green-50 border border-green-200 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-2.5">
                <Icon name="Check" size={16} strokeWidth={1.5} className="text-green-600" />
                <h2 className="text-sm font-bold text-green-700">판매중 상품</h2>
                <StatusBadge tone="success">{filteredActive.length}개</StatusBadge>
              </div>
              
              {viewMode === "card" ? (
                /* ★ 카드 뷰 — 5개/줄 */
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {activePg.pageItems.map((sp) => (
                    <div key={sp.product.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden hover:shadow-md transition-all group">
                      <div className="h-28 bg-gray-100 relative overflow-hidden">
                        <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={200} height={200} fallbackText="No Img" className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-105" />
                        <StatusBadge tone="success" className="absolute top-1 left-1">판매중</StatusBadge>
                        {sp.product.reviewCount > 0 && (
                          <span className="absolute top-1 right-1 flex items-center gap-0.5 text-[10px] bg-white/90 text-gray-600 px-1.5 py-0.5 rounded-full backdrop-blur-sm leading-none">
                            <Icon name="Star" size={8} className="fill-brand-400 text-brand-400" /> {sp.product.reviewCount}
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <div className="flex items-center gap-0.5 mb-0.5">
                          {sp.product.brand && <span className="text-[10px] text-gray-400 truncate">{sp.product.brand.brandName}</span>}
                        </div>
                        <p className="text-xs font-medium text-gray-900 line-clamp-2 leading-tight mb-0.5">{sp.product.name}</p>
                        <p className="text-sm font-bold text-gray-900">{formatPrice(priceOf(sp))}</p>
                        {/* ★ 상세보기 + 브랜드채팅 */}
                        <div className="mt-1.5 flex items-center gap-1">
                          <button
                            onClick={() => setDetailProduct(sp)}
                            className="flex-1 text-[10px] py-1.5 bg-gray-100 text-gray-600 rounded-lg font-medium hover:bg-gray-200 transition-colors flex items-center justify-center gap-0.5"
                          >
                            <Icon name="Info" size={10} /> 상세
                          </button>
                          {currentUserId && (
                            <ProductChatPanel
                              productId={sp.product.id}
                              productName={sp.product.name}
                              currentUserId={currentUserId}
                              className="flex-1 text-[10px] py-1.5 bg-purple-50 text-purple-600 rounded-lg font-medium hover:bg-purple-100 transition-colors flex items-center justify-center gap-0.5"
                            />
                          )}
                        </div>
                        {/* 노출 스위치 */}
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-[10px] text-gray-400">{sp.isActive ? "노출중" : "비노출"}</span>
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={sp.isActive}
                              loading={shopActionLoading === sp.id}
                              onChange={() => handleShopProductAction(sp.id, sp.product.id, sp.isActive ? "pauseSale" : "startSale")}
                              label="샵 노출"
                            />
                            <button
                              onClick={() => handleShopProductAction(sp.id, sp.product.id, "delete", sp.product.name)}
                              className="h-7 w-7 bg-red-50 text-red-500 rounded-lg font-medium hover:bg-red-100 transition-colors flex items-center justify-center"
                              title="삭제"
                              aria-label="삭제"
                            >
                              <Icon name="Delete" size={14} />
                            </button>
                          </div>
                        </div>
                        {/* ★ 셀러 본인 등록 상품: 상품수정 버튼 (카드 하단) */}
                        {isOwnProduct(sp) && (
                          <button
                            onClick={() => router.push(`/seller/products/${sp.product.id}/edit`)}
                            className="mt-1 w-full text-[10px] py-1.5 bg-blue-50 text-blue-600 rounded-lg font-medium hover:bg-blue-100 transition-colors flex items-center justify-center gap-1"
                          >
                            <PencilLine size={11} /> 상품수정
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* ★ 리스트 뷰 */
                <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                  <div className="divide-y divide-gray-50">
                    {activePg.pageItems.map((sp) => (
                      <div key={sp.product.id} className="flex items-center gap-2.5 sm:gap-3 p-3 sm:p-4 hover:bg-gray-50 transition-colors">
                        <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0 flex items-center justify-center">
                          <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={64} height={64} fallbackText="No Img" className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] sm:text-sm font-medium text-gray-900 truncate">{sp.product.name}</p>
                          <div className="flex items-center gap-1.5 sm:gap-2 mt-0.5 flex-wrap">
                            {sp.product.brand && <span className="text-[10px] text-gray-400">{sp.product.brand.brandName}</span>}
                            {sp.product.category && <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{sp.product.category.name}</span>}
                            <span className="text-[10px] text-gray-400">리뷰 {sp.product.reviewCount}</span>
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-[13px] sm:text-sm font-semibold">{formatPrice(priceOf(sp))}</p>
                          <StatusBadge tone="success">판매중</StatusBadge>
                          {sp.commissionRate != null && (
                            <span className="block text-[10px] text-brand-700 font-bold mt-0.5">수수료 {sp.commissionRate}%</span>
                          )}
                        </div>
                        {/* ★ 상세 + 브랜드채팅 + 판매관리 버튼 */}
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            onClick={() => setDetailProduct(sp)}
                            className="text-[10px] px-2 py-1.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 flex items-center gap-0.5"
                          >
                            <Icon name="Info" size={10} /> 상세
                          </button>
                          {currentUserId && (
                            <ProductChatPanel
                              productId={sp.product.id}
                              productName={sp.product.name}
                              currentUserId={currentUserId}
                            />
                          )}
                          {/* 셀러 본인 등록 상품: 수정 버튼 */}
                          {isOwnProduct(sp) && (
                            <button
                              onClick={() => router.push(`/seller/products/${sp.product.id}/edit`)}
                              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-400 hover:text-blue-600 transition-colors"
                              title="상품 수정"
                              aria-label="상품 수정"
                            >
                              <PencilLine size={15} />
                            </button>
                          )}
                          {/* 노출 스위치 */}
                          <Switch
                            checked={sp.isActive}
                            loading={shopActionLoading === sp.id}
                            onChange={() => handleShopProductAction(sp.id, sp.product.id, sp.isActive ? "pauseSale" : "startSale")}
                            label="샵 노출"
                          />
                          <button
                            onClick={() => handleShopProductAction(sp.id, sp.product.id, "delete", sp.product.name)}
                            className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                            title="삭제"
                            aria-label="삭제"
                          >
                            <Icon name="Delete" size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <Pagination currentPage={activePg.page} totalPages={activePg.totalPages} onPageChange={activePg.setPage} />
            </div>
          ) : (
            <EmptyState icon={<Package size={24} />} title={searchQuery.trim() ? "검색 결과가 없어요" : "판매중인 상품이 없어요"} />
          ))}
        </div>
      )}

      {/* ── 상품 신청 탭 — 최고관리자 권한설정(상품신청 토글)이 켜진 경우에만 노출 ── */}
      {isRequestTab && flags.productRequest && (
          <div className="animate-fade-in">
            <div className="flex items-center gap-2 mb-2.5">
              <Icon name="Plus" size={16} strokeWidth={1.5} className="text-brand-500" />
              <h2 className="text-sm font-bold text-gray-700">{tab === "partner" ? `파트너 상품 · ${partnerName ?? ""}` : "상품 담기"}</h2>
            </div>
            <p className="text-xs text-gray-400 mb-3" data-testid="request-tab-desc">
              {tab === "partner"
                ? "소속 파트너가 등록한 상품이에요. 소속 셀러만 볼 수 있어요. [담기]를 누르면 바로 판매·라이브 방송에 쓸 수 있어요('승인 필요' 상품은 파트너 승인 후)."
                : "[담기]를 누르면 바로 내 상품이 되어 셀러샵 판매·라이브 방송에 쓸 수 있어요. '승인 필요' 상품은 상품 주인이 승인한 뒤 판매돼요."}
            </p>

            {/* ★ 제공 방식 필터 (전체/공급가/수수료) */}
            <div className="flex flex-wrap gap-1.5 mb-3">
              {([
                { value: "ALL", label: "전체 상품" },
                { value: "SUPPLY", label: "공급가 제공" },
                { value: "COMMISSION", label: "수수료 제공" },
              ] as const).map((f) => (
                <FilterPill key={f.value} active={priceModelFilter === f.value} onClick={() => setPriceModelFilter(f.value)}>
                  {f.label}
                </FilterPill>
              ))}
            </div>

            {/* ★ 검색바 + 뷰 토글 */}
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <div className="flex-1 min-w-[180px]">
                <FilterSearchInput value={requestSearch} onChange={setRequestSearch} placeholder="상품명 · 브랜드로 검색" />
              </div>
              {/* 브랜드별 필터 */}
              <select
                value={requestBrandFilter}
                onChange={e => setRequestBrandFilter(e.target.value)}
                className="h-10 px-3 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-brand-200 flex-shrink-0"
              >
                <option value="">브랜드 선택</option>
                {brands.map(b => (
                  <option key={b.id} value={b.id}>{b.brandName}</option>
                ))}
              </select>
              <div className="flex items-center h-10 border border-gray-200 rounded-xl overflow-hidden flex-shrink-0">
                <button
                  onClick={() => setRequestViewMode("card")}
                  className={`h-full px-2.5 transition-colors ${requestViewMode === "card" ? "bg-gray-900 text-white tone-on" : "bg-white text-gray-400 hover:text-gray-600"}`}
                  title="카드 보기"
                  aria-label="카드 보기"
                >
                  <Icon name="Category" size={16} />
                </button>
                <button
                  onClick={() => setRequestViewMode("list")}
                  className={`h-full px-2.5 transition-colors ${requestViewMode === "list" ? "bg-gray-900 text-white tone-on" : "bg-white text-gray-400 hover:text-gray-600"}`}
                  title="리스트 보기"
                  aria-label="리스트 보기"
                >
                  <LayoutList size={16} />
                </button>
              </div>
            </div>

            {/* 조회 결과 요약 / 로딩 표시 */}
            <div className="flex items-center gap-2 mb-2 h-4">
              {requestLoaded && !requestError && (
                <span className="text-[11px] text-gray-400">총 {requestTotal.toLocaleString("ko-KR")}개</span>
              )}
              {requestLoading && <Loader2 size={12} className="animate-spin text-gray-400" aria-label="불러오는 중" />}
            </div>

            {requestError ? (
              <ErrorState message={requestError} />
            ) : !requestLoaded ? (
              <LoadingState label="상품을 불러오는 중..." />
            ) : requestItems.length > 0 ? (
              requestViewMode === "list" ? (
                <div className={`space-y-2 transition-opacity ${requestLoading ? "opacity-50" : ""}`}>
                  {requestItems.map((product) => (
                    <SellerProductRequest key={product.id} product={product} />
                  ))}
                  <Pagination currentPage={requestPage} totalPages={requestTotalPages} onPageChange={setRequestPage} />
                </div>
              ) : (
                /* ★ 카드 뷰 (5개/줄) */
                <>
                <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 transition-opacity ${requestLoading ? "opacity-50" : ""}`}>
                  {requestItems.map((product) => (
                    <div key={product.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden hover:shadow-md transition-all group">
                      <div className="h-28 bg-gray-100 relative overflow-hidden">
                        <SafeImage src={product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={product.name} width={200} height={200} fallbackText="P" className="w-full h-full object-contain" />
                      </div>
                      <div className="p-2">
                        {product.brandName && <span className="text-[10px] text-gray-400 truncate block">{product.brandName}</span>}
                        <p className="text-xs font-medium text-gray-900 line-clamp-2 leading-tight mb-0.5">{product.name}</p>
                        {product.priceModel === "COMMISSION" ? (
                          <>
                            <p className="text-[10px] text-gray-400 leading-tight">판매가</p>
                            <p className="text-sm font-bold text-gray-900">{formatPrice(product.basePrice)}</p>
                            <p className="text-[10px] text-brand-700 font-bold leading-tight mt-0.5">
                              {product.commissionRate != null ? `수수료 ${product.commissionRate}%` : "수수료 제공"}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-[10px] text-gray-400 leading-tight">판매가</p>
                            <p className="text-sm font-bold text-gray-900">{formatPrice(product.basePrice)}</p>
                            <p className="text-[10px] text-gray-400 leading-tight mt-0.5">공급가 {formatPrice(product.supplyPrice ?? product.basePrice)}</p>
                          </>
                        )}
                        {(product.coupangLowestPrice || product.naverLowestPrice) && (
                          <div className="mt-1 flex flex-col gap-0.5">
                            {product.coupangLowestPrice && (
                              <span className="text-[10px] text-gray-400 bg-gray-50 border border-gray-100 px-1.5 py-0.5 rounded truncate">
                                쿠팡 {formatPrice(product.coupangLowestPrice)}
                              </span>
                            )}
                            {product.naverLowestPrice && (
                              <span className="text-[10px] text-gray-400 bg-gray-50 border border-gray-100 px-1.5 py-0.5 rounded truncate">
                                네이버 {formatPrice(product.naverLowestPrice)}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center gap-1">
                          <ProductDetailModal
                            productId={product.id}
                            productName={product.name}
                            triggerClassName="flex-1 text-[10px] py-1.5 bg-gray-100 text-gray-600 rounded-lg font-medium hover:bg-gray-200 transition-colors flex items-center justify-center gap-0.5"
                            triggerLabel="자세히"
                          />
                          <SellerProductRequest product={product} variant="card" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <Pagination currentPage={requestPage} totalPages={requestTotalPages} onPageChange={setRequestPage} />
                </>
              )
            ) : (
              <EmptyState
                icon={requestSearch || requestBrandFilter || priceModelFilter !== "ALL" ? <SearchX size={24} /> : <Package size={24} />}
                title={requestSearch || requestBrandFilter || priceModelFilter !== "ALL"
                  ? "검색 결과가 없어요"
                  : "추가 가능한 상품이 없어요"}
              />
            )}
          </div>
          )}

      {/* ── ★ 상품 상세 보기 모달 ── */}
      <Modal
        open={!!detailProduct}
        onClose={() => setDetailProduct(null)}
        title="상품 상세정보"
        description="상품 정보와 수수료를 확인하세요"
        closeOnBackdrop
        footer={
          detailProduct && (
            <Link
              href={`/products/${detailProduct.product.id}`}
              className={buttonClass("secondary", "lg", { fullWidth: true })}
            >
              <Icon name="Eye" size={14} /> 상세 페이지
            </Link>
          )
        }
      >
        {detailProduct && (
          <div className="space-y-4">
            {/* 상품 이미지 */}
            <div className="aspect-square bg-gray-100 rounded-2xl overflow-hidden max-w-[260px] mx-auto">
              <SafeImage placeholder={NO_IMAGE}
                src={detailProduct.product.thumbnail}
                alt={detailProduct.product.name}
                width={280}
                height={280}
                fallbackText={detailProduct.product.name}
                className="w-full h-full object-cover"
              />
            </div>

            {/* 상품 정보 카드 */}
            <div className="bg-gray-50 rounded-2xl p-4 space-y-3">
              {detailProduct.product.brand && (
                <span className="text-[10px] text-gray-400 uppercase tracking-wider">{detailProduct.product.brand.brandName}</span>
              )}
              <p className="text-[15px] font-bold text-gray-900 leading-snug">{detailProduct.product.name}</p>
              {detailProduct.product.category && (
                <span className="text-[10px] bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full inline-block">{detailProduct.product.category.name}</span>
              )}
              <div className="flex items-baseline gap-2 pt-1">
                {detailProduct.product.comparePrice != null && Number(detailProduct.product.comparePrice) > priceOf(detailProduct) && (
                  <span className="text-sm text-gray-400 line-through">{formatPrice(Number(detailProduct.product.comparePrice))}</span>
                )}
                <span className="text-xl font-bold text-gray-900">{formatPrice(priceOf(detailProduct))}</span>
              </div>
            </div>

            {/* 수수료 정보 (수수료 제공 상품만) */}
            {detailProduct.commissionRate != null && (
              <div className="bg-brand-50 rounded-2xl p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-100 flex items-center justify-center flex-shrink-0">
                  <Icon name="Tag" size={16} className="text-brand-600" />
                </div>
                <div>
                  <p className="text-[11px] text-brand-500 font-medium">셀러 수수료</p>
                  <p className="text-lg font-bold text-brand-700">{detailProduct.commissionRate}%</p>
                </div>
              </div>
            )}

            {/* 추가 정보 */}
            {detailProduct.product.description && (
              <div className="text-xs text-gray-600 bg-gray-50 rounded-xl p-3.5 leading-relaxed">
                {detailProduct.product.description}
              </div>
            )}
            <div className="flex items-center gap-2.5 text-[11px] text-gray-500 flex-wrap">
              <span className="flex items-center gap-1 bg-blue-50 text-blue-600 px-2.5 py-1 rounded-full"><Icon name="Truck" size={11} /> 무료배송</span>
              <span className="flex items-center gap-1 bg-green-50 text-green-600 px-2.5 py-1 rounded-full"><Icon name="Certified" size={11} /> 정품보장</span>
              {detailProduct.product.totalStock !== undefined && (
                <span className="flex items-center gap-1 bg-gray-100 text-gray-600 px-2.5 py-1 rounded-full"><Icon name="Package" size={11} /> 재고 {detailProduct.product.totalStock}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <Icon name="Star" size={10} className="fill-brand-400 text-brand-400" />
              <span className="text-gray-600">리뷰 {detailProduct.product.reviewCount}개</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
