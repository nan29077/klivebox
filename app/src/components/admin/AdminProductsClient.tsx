"use client";

import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { Icon } from '@/components/shared/Icon';
import { useState, useMemo, useCallback, useEffect } from "react";
import {X, Loader2, Store, Crown, Shield, Package, ChevronDown, ChevronUp, Check} from 'lucide-react';
import { formatPrice } from "@/lib/utils";
import { BRAND_ACCOUNTS_ENABLED, HIDE_MAIN_DISTRIBUTOR, PARTNER_ENABLED } from "@/lib/accountLabels";
import ProductImage from "@/components/shared/ProductImage";
import AdminProductActions from "@/components/shared/AdminProductActions";
import ProductRegisterForm from "@/components/shared/ProductRegisterForm";
import PackageRegisterForm from "@/components/shared/PackageRegisterForm";
import ProductItemActions from "@/components/shared/ProductItemActions";
import ProductSalesDetail from "@/components/shared/ProductSalesDetail";
import ProductChatPanel from "@/components/shared/ProductChatPanel";
import ProductSellerChatPanel from "@/components/shared/ProductSellerChatPanel";
import { useAppDialog } from "@/components/shared/AppDialog";
import SafeImage from "@/components/shared/SafeImage";
import { pickSellerAvatar } from "@/lib/defaults";
import { useRouter } from "next/navigation";
import { MarketModal, MarketSetupModal, type MarketView } from "@/components/admin/mall/MarketModals";

type RegistrarType = "SELLER" | "BRAND" | "MIDDLE_ADMIN" | "ADMIN";

interface Product {
  saleChannel?: string; groupLimit?:number|null; groupReserved?:number;
  id: string; name: string; basePrice: number;
  supplyPrice?: number | null; middleAdminMargin?: number | null; adminMargin?: number;
  thumbnail: string | null;
  isApproved: boolean; isActive: boolean; brandName: string | null;
  brandId?: string | null; middleAdminId?: string | null;
  registrarSellerId?: string | null; shopSellerIds?: string[];
  categoryName: string | null; sellerNames: string[]; sellerCount: number;
  reviewCount: number; chatCount?: number;
  registeredBy?: string; registrarType?: RegistrarType;
  soldCount?: number; wishlistCount?: number; createdAt?: string;
  sellerLogos?: { id: string; shopName: string; shopLogo: string | null }[];
  activeSellers?: { id: string; shopName: string; shopLogo: string | null }[];
  isSelling?: boolean;
  /** 쿠팡·네이버 최저가 (2026-11-24) */
  market?: MarketView | null;
}
interface PendingShop {
  id: string; productId: string; productName: string; productThumbnail: string | null;
  brandName: string | null; sellerName: string; sellerShopLogo?: string | null;
  sellerPrice?: number | null; createdAt?: string;
}
interface Brand {
  id: string;
  brandName: string;
  marginPolicy?: { method: "PERCENTAGE" | "SUPPLY_BASE"; base: "SUPPLY" | "SALE"; rate: number } | null;
}

interface PendingPackageItem {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  packagePrice: number;
  stock: number;
  status: string;
  rejectReason: string | null;
  creatorId: string;
  creatorRole: string;
  createdAt: string;
  creator: { id: string; name: string; email: string };
  items: {
    id: string;
    productId: string;
    unitPrice: number;
    quantity: number;
    product: {
      id: string;
      name: string;
      thumbnail: string | null;
      supplyPrice?: number | null;
      basePrice?: number | null;
      brand: { brandName: string } | null;
    };
  }[];
  _count: { packageOrderItems: number };
}

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: "최고관리자",
  BRAND_ADMIN: "브랜드",
  SELLER: "셀러",
  MIDDLE_ADMIN: "파트너",
};

export default function AdminProductsClient({ products, pendingShopProducts, soldSellerProducts = [], brands, middleAdmins = [], sellers = [], currentUserId, pendingPackages = [] }: { products: Product[]; pendingShopProducts: PendingShop[]; soldSellerProducts?: any[]; brands: Brand[]; middleAdmins?: { id: string; name: string }[]; sellers?: { id: string; shopName: string }[]; currentUserId?: string; pendingPackages?: PendingPackageItem[] }) {
  const [searchQuery, setSearchQuery] = useState("");
  const router = useRouter();
  const [marketOf, setMarketOf] = useState<Product | null>(null);
  const [marketSetup, setMarketSetup] = useState(false);
  // 2026-11-24 라이브 커머스 상품도 최저가 자동 조회(이 화면 상품, 5개씩) — 결과는 '확인 대기'로 저장, 상품을 눌러 확인·저장해야 고객에게 보임
  const [marketRefreshing, setMarketRefreshing] = useState("");
  // 공개 사이트 '브랜드 상품' 메인 노출 상품 (사이트 관리 > 브랜드 상품 과 같은 목록)
  const [featuredIds, setFeaturedIds] = useState<Set<string> | null>(null);
  const [featuredBusy, setFeaturedBusy] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/admin/hq/featured")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => body && Array.isArray(body.ids) && setFeaturedIds(new Set(body.ids)))
      .catch(() => undefined);
  }, []);
  const toggleFeatured = async (productId: string) => {
    if (!featuredIds) return;
    const on = !featuredIds.has(productId);
    setFeaturedBusy(productId);
    try {
      const res = await fetch("/api/admin/hq/featured", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, on }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "메인 노출 변경에 실패했습니다.");
      setFeaturedIds(new Set(body.ids));
    } catch (e) {
      await appAlert(e instanceof Error ? e.message : "메인 노출 변경에 실패했습니다.");
    } finally {
      setFeaturedBusy(null);
    }
  };
  // 승인 대기 탭: "product" | "package"
  const [pendingTab, setPendingTab] = useState<"product" | "package">("product");
  // 패키지 상세 펼침
  const [expandedPkgId, setExpandedPkgId] = useState<string | null>(null);
  const [pkgActionLoading, setPkgActionLoading] = useState<string | null>(null);
  // 1차 분류 탭 (등록자 유형) + 정렬 + 페이지네이션
  const [typeTab, setTypeTab] = useState<"ALL" | RegistrarType | "SELLING">("ALL");
  const [sortBy, setSortBy] = useState<"latest" | "sales" | "popular" | "name">("latest");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const { appConfirm, appAlert } = useAppDialog();

  // 승인 대기(미승인) 상품 — 브랜드/관리자 등록 후 최고관리자 승인 대기
  const unapproved = useMemo(() => products.filter((p) => !p.isApproved), [products]);
  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const toggleSelectAll = () =>
    setSelectedIds((prev) => (prev.size === unapproved.length ? new Set() : new Set(unapproved.map((p) => p.id))));

  const handleBulkApprove = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    if (!await appConfirm({ message: `${ids.length}개 상품을 승인할까요?\n승인 시 라이브 셀러에게 노출됩니다.` })) return;
    setBulkLoading(true);
    try {
      const res = await fetch("/api/admin/products/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk_approve_products", productIds: ids }),
      });
      if (res.ok) { window.location.reload(); }
      else { const d = await res.json().catch(() => ({})); await appAlert(d.error || "승인 실패"); }
    } catch { await appAlert("오류가 발생했습니다."); }
    finally { setBulkLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (typeTab === "SELLING") return p.isSelling === true;
      if (typeTab !== "ALL" && (p.registrarType || "ADMIN") !== typeTab) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.brandName && p.brandName.toLowerCase().includes(q)) ||
        (p.categoryName && p.categoryName.toLowerCase().includes(q)) ||
        p.sellerNames.some(s => s.toLowerCase().includes(q))
      );
    });
    if (typeTab === "SELLING" && q) {
      return list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.brandName && p.brandName.toLowerCase().includes(q)) ||
        (p.activeSellers || []).some(s => s.shopName.toLowerCase().includes(q))
      );
    }
    // 정렬
    const sorted = [...list];
    switch (sortBy) {
      case "sales":
        sorted.sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0));
        break;
      case "popular":
        sorted.sort((a, b) => (b.wishlistCount || 0) - (a.wishlistCount || 0) || (b.reviewCount || 0) - (a.reviewCount || 0));
        break;
      case "name":
        sorted.sort((a, b) => a.name.localeCompare(b.name, "ko"));
        break;
      case "latest":
      default:
        sorted.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        break;
    }
    return sorted;
  }, [products, searchQuery, typeTab, sortBy]);

  // 페이지네이션
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage]
  );

  // 등록자 유형별 카운트 (탭 배지)
  const typeCounts = useMemo(() => {
    const c = { ALL: products.length, MIDDLE_ADMIN: 0, BRAND: 0, SELLER: 0, ADMIN: 0, SELLING: 0 } as Record<string, number>;
    for (const p of products) {
      c[p.registrarType || "ADMIN"]++;
      if (p.isSelling) c["SELLING"]++;
    }
    return c;
  }, [products]);

  // 패키지 승인/반려 핸들러
  const handlePkgApprove = useCallback(async (pkgId: string) => {
    if (!await appConfirm({ message: "이 패키지 상품을 승인하시겠습니까?" })) return;
    setPkgActionLoading(pkgId);
    try {
      const res = await fetch(`/api/package-products/${pkgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      if (res.ok) { window.location.reload(); }
      else { const d = await res.json().catch(() => ({})); await appAlert(d.error || "승인 실패"); }
    } catch { await appAlert("오류가 발생했습니다."); }
    setPkgActionLoading(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePkgReject = useCallback(async (pkgId: string) => {
    if (!await appConfirm({ message: "이 패키지 상품을 반려하시겠습니까?", type: "warning", confirmText: "반려" })) return;
    setPkgActionLoading(pkgId);
    try {
      const res = await fetch(`/api/package-products/${pkgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject", rejectReason: "" }),
      });
      if (res.ok) { window.location.reload(); }
      else { const d = await res.json().catch(() => ({})); await appAlert(d.error || "반려 실패"); }
    } catch { await appAlert("오류가 발생했습니다."); }
    setPkgActionLoading(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReject = useCallback(async (productId: string) => {
    if (!await appConfirm({ message: "이 상품을 반려하시겠습니까?\n반려 시 상품이 삭제됩니다.", type: "warning", confirmText: "반려" })) return;
    setActionLoading(productId);
    try {
      const res = await fetch("/api/admin/products/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject_product", productId }),
      });
      if (res.ok) { window.location.reload(); }
      else { const d = await res.json().catch(() => ({})); await appAlert(d.error || "반려 실패"); }
    } catch { await appAlert("오류가 발생했습니다."); }
    setActionLoading(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleProductAction = useCallback(async (productId: string, action: string) => {
    if (action === "delete") {
      if (!await appConfirm({ message: "정말 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.", type: "warning", confirmText: "삭제" })) return;
    }
    if (action === "pauseSale" || action === "stopSale") {
      if (!await appConfirm("상품 판매를 중지하시겠습니까?")) return;
    }
    setActionLoading(productId);
    try {
      const res = await fetch("/api/products/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, action }),
      });
      if (res.ok) {
        const okData = await res.json().catch(() => ({} as any));
        if (okData?.notice) await appAlert(okData.notice);
        window.location.reload();
      } else {
        const data = await res.json();
        await appAlert(data.error || "작업 실패");
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    }
    setActionLoading(null);
  }, []);

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">상품 관리</h1>
          <p className="text-xs sm:text-sm text-gray-500">총 {products.length}개 (일반 상품)</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={!!marketRefreshing && marketRefreshing.endsWith("…")}
            onClick={async () => {
              const ids = paged.map((p) => p.id).slice(0, 20);
              if (!ids.length || !(await appConfirm(`이 화면 상품 ${ids.length}개의 쿠팡·네이버 최저가를 자동 조회할까요?\n(네이버는 쇼핑 API, 쿠팡은 파트너스 API 또는 AI 조회 — AI 사용료가 조금씩 나와요)\n묶음·용량 다름·리셀러 의심 저가는 자동으로 빼고, 결과는 '확인 대기'로 저장돼요. 상품을 눌러 확인·저장해야 고객 화면에 보여요.`))) return;
              try {
                const results: { error?: string }[] = [];
                for (let i = 0; i < ids.length; i += 5) {
                  setMarketRefreshing(`최저가 조회 중… ${i}/${ids.length}`);
                  const r = await fetch("/api/admin/mall/market-prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh", ids: ids.slice(i, i + 5) }) });
                  const d = await r.json();
                  if (!r.ok) throw new Error(d.error || "조회하지 못했어요.");
                  results.push(...(d.results ?? []));
                }
                const fails = results.filter((x) => x.error).length;
                setMarketRefreshing(`조회 완료 ${results.length}개 — '확인 대기' 상품을 눌러 확인·저장해 주세요${fails ? ` · 확인 필요·실패 ${fails}개` : ""}`);
                router.refresh();
              } catch (e) {
                setMarketRefreshing("");
                await appAlert((e as Error).message);
              }
            }}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            data-testid="main-market-refresh"
          >
            이 화면 최저가 자동 조회
          </button>
          <button
            type="button"
            onClick={() => setMarketSetup(true)}
            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
            data-testid="main-market-setup"
          >
            최저가 설정
          </button>
          <PackageRegisterForm mode="admin" />
          <ProductRegisterForm brands={brands} mode="admin" />
        </div>
      </div>

      {marketRefreshing && <p className="-mt-3 mb-4 text-xs font-semibold text-brand-700" data-testid="main-market-refresh-msg">{marketRefreshing}</p>}

      {/* 승인 대기 섹션 — 일반 상품 / 패키지 상품 탭 분리 */}
      {(unapproved.length > 0 || pendingPackages.length > 0) && (
        <div className="bg-white rounded-xl border border-brand-200 overflow-hidden mb-5">
          {/* 탭 헤더 */}
          <div className="flex items-center border-b border-brand-100 bg-brand-50">
            <button
              onClick={() => setPendingTab("product")}
              className={`flex-1 sm:flex-none flex items-center justify-center sm:justify-start gap-1.5 px-2 sm:px-4 py-3 text-[13px] sm:text-sm font-bold whitespace-nowrap border-b-2 transition-colors ${
                pendingTab === "product"
                  ? "border-brand-500 text-brand-700"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <Icon name="Warning" size={14} className="text-amber-500" />
              상품 승인 대기
              {unapproved.length > 0 && (
                <span className="ml-1 text-[11px] bg-brand-100 text-brand-700 px-1.5 py-0.5 rounded-full">{unapproved.length}</span>
              )}
            </button>
            <button
              onClick={() => setPendingTab("package")}
              className={`flex-1 sm:flex-none flex items-center justify-center sm:justify-start gap-1.5 px-2 sm:px-4 py-3 text-[13px] sm:text-sm font-bold whitespace-nowrap border-b-2 transition-colors ${
                pendingTab === "package"
                  ? "border-brand-500 text-brand-700"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <Package size={14} className="text-brand-500" />
              <span className="sm:hidden">패키지 승인 대기</span>
              <span className="hidden sm:inline">패키지 상품 승인 대기</span>
              {pendingPackages.length > 0 && (
                <span className="ml-1 text-[11px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">{pendingPackages.length}</span>
              )}
            </button>
          </div>

          {/* 일반 상품 승인 대기 탭 */}
          {pendingTab === "product" && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-2.5">
                <p className="text-[11px] text-gray-400">브랜드/관리자가 등록한 상품. 승인 시 라이브 셀러에게 노출됩니다.</p>
                <div className="flex items-center gap-2 self-end sm:self-auto flex-shrink-0">
                  <button
                    onClick={toggleSelectAll}
                    className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 hover:bg-gray-50 whitespace-nowrap"
                  >
                    {selectedIds.size === unapproved.length ? "전체 해제" : "전체 선택"}
                  </button>
                  <button
                    onClick={() => handleBulkApprove(Array.from(selectedIds))}
                    disabled={bulkLoading || selectedIds.size === 0}
                    className="inline-flex items-center gap-1.5 text-[12px] font-bold px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap"
                  >
                    {bulkLoading ? <Loader2 size={13} className="animate-spin" /> : <Icon name="Play" size={13} />}
                    선택 승인 ({selectedIds.size})
                  </button>
                </div>
              </div>
              {unapproved.length === 0 ? (
                <div className="text-center py-8 text-gray-400">
                  <Package size={32} className="mx-auto mb-2 opacity-30" />
                  <p className="text-sm">승인 대기 상품이 없습니다.</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50 px-2 py-2">
                  {unapproved.map((p) => {
                    const checked = selectedIds.has(p.id);
                    return (
                      <label key={p.id} className={`flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 px-2 py-2.5 rounded-lg cursor-pointer ${checked ? "bg-emerald-50/60" : "hover:bg-gray-50"}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleSelect(p.id)} className="w-4 h-4 accent-emerald-600 flex-shrink-0" />
                        <div className="w-10 h-10 sm:w-6 sm:h-6 rounded-lg overflow-hidden bg-gray-100 flex-shrink-0">
                          <ProductImage src={p.thumbnail} alt={p.name} width={40} height={40} className="w-full h-full object-cover" iconSize={10} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-medium text-gray-900 truncate">{p.name}</p>
                          <p className="text-[11px] text-gray-400 truncate">{p.brandName || "브랜드 미지정"} · {formatPrice(p.basePrice)}</p>
                        </div>
                        <div className="basis-full sm:basis-auto flex items-center justify-end gap-1.5 flex-shrink-0" onClick={(e) => e.preventDefault()}>
                          <button
                            onClick={(e) => { e.preventDefault(); window.open(`/products/${p.id}`, "_blank"); }}
                            className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 flex items-center gap-1 whitespace-nowrap"
                          >
                            <Icon name="ArrowRight" size={12} className="shrink-0" /> 상세
                          </button>
                          <AdminProductActions type="approve_product" productId={p.id} brands={[]} />
                          <button
                            onClick={(e) => { e.preventDefault(); handleReject(p.id); }}
                            disabled={bulkLoading || actionLoading === p.id}
                            className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-40"
                          >
                            반려
                          </button>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* 패키지 상품 승인 대기 탭 */}
          {pendingTab === "package" && (
            <>
              <p className="text-[11px] text-gray-400 px-4 pt-2.5 pb-2">브랜드/셀러가 등록한 패키지 상품. 승인 시 구매자에게 노출됩니다.</p>
              {pendingPackages.length === 0 ? (
                <div className="text-center py-8 text-gray-400">
                  <Package size={32} className="mx-auto mb-2 opacity-30" />
                  <p className="text-sm">승인 대기 패키지 상품이 없습니다.</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {pendingPackages.map((pkg) => {
                    const isExpanded = expandedPkgId === pkg.id;
                    const totalUnitPrice = pkg.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
                    return (
                      <div key={pkg.id} className="p-4">
                        <div className="flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-2.5">
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-gray-100 flex-shrink-0">
                            {pkg.imageUrl ? (
                              <img src={pkg.imageUrl} alt={pkg.name} className="w-full h-full object-cover" />
                            ) : (
                              <NoImagePlaceholder />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-900 truncate">{pkg.name}</p>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap text-[10px] text-gray-500">
                              <span>등록자: {pkg.creator.name} ({ROLE_LABEL[pkg.creatorRole] || pkg.creatorRole})</span>
                              <span>판매가: <strong className="text-gray-700">{formatPrice(pkg.packagePrice)}</strong></span>
                              <span>구성: {pkg.items.length}개</span>
                              <span>재고: {pkg.stock}개</span>
                            </div>
                          </div>
                          <div className="basis-full sm:basis-auto flex items-center justify-end gap-1.5 flex-shrink-0">
                            <button
                              onClick={() => setExpandedPkgId(isExpanded ? null : pkg.id)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-500 hover:bg-gray-100 border border-gray-200 transition-colors"
                            >
                              {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              {isExpanded ? "닫기" : "상세보기"}
                            </button>
                            <button
                              onClick={() => handlePkgApprove(pkg.id)}
                              disabled={pkgActionLoading === pkg.id}
                              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 disabled:opacity-50"
                            >
                              {pkgActionLoading === pkg.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                              승인
                            </button>
                            <button
                              onClick={() => handlePkgReject(pkg.id)}
                              disabled={pkgActionLoading === pkg.id}
                              className="px-2.5 py-1.5 text-xs font-bold bg-red-50 text-red-600 rounded-lg hover:bg-red-100 disabled:opacity-50"
                            >
                              반려
                            </button>
                          </div>
                        </div>

                        {/* 상세보기 확장 영역 */}
                        {isExpanded && (
                          <div className="mt-3 pt-3 border-t border-gray-100">
                            <p className="text-xs font-bold text-gray-600 mb-2">구성 상품 상세</p>
                            <div className="space-y-2">
                              {pkg.items.map((item) => (
                                <div key={item.id} className="bg-gray-50 rounded-lg p-3">
                                  <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-md overflow-hidden bg-gray-200 flex-shrink-0">
                                      {item.product.thumbnail ? (
                                        <img src={item.product.thumbnail} alt={item.product.name} className="w-full h-full object-cover" />
                                      ) : (
                                        <NoImagePlaceholder />
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-xs font-medium text-gray-800 truncate">{item.product.name}</p>
                                      <p className="text-[10px] text-gray-400">{item.product.brand?.brandName || "브랜드 미지정"}</p>
                                    </div>
                                    <div className="text-right">
                                      <p className="text-xs font-bold text-gray-700">{formatPrice(item.unitPrice)} × {item.quantity}</p>
                                      {(item.product.supplyPrice != null || item.product.basePrice != null) && (
                                        <div className="text-[10px] text-gray-400 mt-0.5 space-x-2">
                                          {item.product.supplyPrice != null && <span>공급가 {formatPrice(item.product.supplyPrice)}</span>}
                                          {item.product.basePrice != null && <span>판매가 {formatPrice(item.product.basePrice)}</span>}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                            <div className="mt-2 pt-2 border-t border-gray-200 flex justify-between text-xs">
                              <span className="text-gray-500">구성 단가 합계</span>
                              <span className="font-bold text-gray-700">{formatPrice(totalUnitPrice)}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Search */}
      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1">
          <Icon name="Search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="text" value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
            placeholder="상품명, 브랜드, 카테고리, 라이브 셀러 검색..."
            className="w-full pl-9 pr-8 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white" />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>
          )}
        </div>
      </div>

      {/* Pending Seller Applications */}
      {pendingShopProducts.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Icon name="Warning" size={16} strokeWidth={1.5} className="text-yellow-500" />
            <h2 className="text-sm font-bold text-gray-700">라이브 셀러 상품 신청 대기 ({pendingShopProducts.length})</h2>
          </div>
          <div className="bg-brand-50 rounded-xl border border-brand-100 overflow-hidden divide-y divide-brand-100">
            {pendingShopProducts.map((sp) => (
              <div key={sp.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2.5 p-4">
                <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
                  <ProductImage src={sp.productThumbnail} alt={sp.productName} width={40} height={40} className="w-full h-full object-cover" iconSize={14} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{sp.productName}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">라이브 셀러: {sp.sellerName}</span>
                    {sp.brandName && <span className="text-[10px] text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded">{sp.brandName}</span>}
                    {sp.createdAt && <span className="text-[10px] text-gray-400">{new Date(sp.createdAt).toLocaleDateString("ko-KR", { month: "short", day: "numeric" })}</span>}
                  </div>
                </div>
                <div className="basis-full sm:basis-auto flex items-center justify-end gap-1.5 flex-shrink-0">
                  <button
                    onClick={() => window.open(`/products/${sp.productId}`, "_blank")}
                    className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap"
                    title="상품 상세 보기"
                  >
                    <Icon name="ArrowRight" size={12} className="shrink-0" /> 상품 상세 보기
                  </button>
                  {currentUserId && (
                    <ProductChatPanel
                      productId={sp.productId}
                      productName={sp.productName}
                      currentUserId={currentUserId}
                    />
                  )}
                  <AdminProductActions type="approve_shop" shopProductId={sp.id} brands={brands} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 등록자 유형 탭 + 정렬 */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
        <div className="flex items-center gap-1.5 flex-1 min-w-0 overflow-x-auto pb-0.5 scrollbar-hide">
          {([
            { v: "ALL", l: "전체" },
            { v: "SELLING", l: "셀러샵 판매중" },
            { v: "MIDDLE_ADMIN", l: PARTNER_ENABLED ? "파트너 상품" : "파트너" },
            { v: "BRAND", l: "브랜드" },
            { v: "SELLER", l: "셀러" },
            { v: "ADMIN", l: "관리자" },
          ] as const)
            // K 라이브 박스: 브랜드 탭은 숨기고(2026-11-26), 파트너 상품 탭은 보인다(파트너 다시 사용)
            .filter((t) => !(t.v === "BRAND" && !BRAND_ACCOUNTS_ENABLED) && (!(t.v === "MIDDLE_ADMIN" && HIDE_MAIN_DISTRIBUTOR && !PARTNER_ENABLED) || (typeCounts[t.v] ?? 0) > 0))
            .map((t) => (
            <button
              key={t.v}
              onClick={() => { setTypeTab(t.v); setPage(1); }}
              className={`flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold rounded-full border whitespace-nowrap transition-colors ${
                typeTab === t.v
                  ? t.v === "SELLING"
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-sm tone-on"
                    : "bg-brand-600 text-white border-brand-600 shadow-sm"
                  : "bg-white text-gray-600 border-gray-200 hover:border-brand-300 hover:text-brand-600"
              }`}
            >
              {t.l}
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${typeTab === t.v ? "bg-white/20 text-white" : "bg-gray-100 text-gray-400"}`}>{typeCounts[t.v] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relative flex-shrink-0">
          <Icon name="ChevronDown" size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <select
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value as typeof sortBy); setPage(1); }}
            className="pl-7 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            <option value="latest">최신순</option>
            <option value="sales">판매 많은 순</option>
            <option value="popular">인기순</option>
            <option value="name">이름순</option>
          </select>
        </div>
      </div>

      {/* Products list */}
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="divide-y divide-gray-50">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <Icon name="Package" size={36} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">{searchQuery ? "검색 결과가 없습니다." : "등록된 상품이 없습니다."}</p>
            </div>
          ) : paged.map((product) => {
            const rt = REGISTRAR_BADGE[product.registrarType || "ADMIN"];
            const showSellers = typeTab === "SELLING" && (product.activeSellers || []).length > 0;
            return (
            <div key={product.id} className="p-3 sm:p-4 hover:bg-gray-50">
              {/* 모바일: [사진 | 이름·배지 / 가격·상태] 아래에 버튼 줄. PC(sm 이상): 기존처럼 한 줄 */}
              <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 sm:flex sm:items-center sm:gap-3">
                <div className="row-span-2 w-14 h-14 sm:w-10 sm:h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
                  <ProductImage src={product.thumbnail} alt={product.name} width={56} height={56} className="w-full h-full object-cover" iconSize={14} />
                </div>
                <div className="min-w-0 sm:flex-1">
                  <p className="text-sm font-medium text-gray-900 leading-snug sm:leading-5 break-words line-clamp-2 sm:line-clamp-1" title={product.name}>{product.name}</p>
                  <div className="flex items-center gap-1.5 mt-1 sm:mt-0.5 flex-wrap">
                    {/* 등록자 구분 배지 */}
                    {typeTab !== "SELLING" && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium inline-flex items-center gap-0.5 max-w-full truncate ${rt.cls}`}>
                        <rt.icon size={9} className="flex-shrink-0" /> {product.registrarType === "BRAND" && product.brandName ? product.brandName : product.registrarType === "SELLER" && product.sellerNames.length > 0 ? product.sellerNames[0] : rt.label}
                      </span>
                    )}
                    <span className="text-[11px] font-semibold text-slate-700">{product.saleChannel === "GROUP" ? "공동구매 · " + (product.groupReserved ?? 0) + " / " + (product.groupLimit ?? 0) + "개" : "라이브 상품"}</span>
                    {product.categoryName && <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded whitespace-nowrap">{product.categoryName}</span>}
                    {/* 판매중 탭에서는 활성 셀러 이름 표시 */}
                    {showSellers ? (
                      <span className="text-[10px] text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded font-medium whitespace-nowrap">
                        판매중 {(product.activeSellers || []).length}개 샵
                      </span>
                    ) : product.sellerNames.length > 0 && (
                      <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded font-medium whitespace-nowrap">
                        판매 셀러 {product.sellerCount}
                      </span>
                    )}
                    {(product.soldCount || 0) > 0 && (
                      <span className="text-[10px] text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded font-medium whitespace-nowrap">판매 {product.soldCount}</span>
                    )}
                  </div>
                  {/* 판매중 탭: 판매 셀러샵 목록 표시 */}
                  {showSellers && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {(product.activeSellers || []).map((s) => (
                        <div key={s.id} className="flex items-center gap-1 px-1.5 py-0.5 bg-emerald-50 border border-emerald-100 rounded-full max-w-full">
                          <div className="w-3.5 h-3.5 rounded-full overflow-hidden bg-gray-100 flex-shrink-0">
                            <SafeImage src={s.shopLogo} placeholder={pickSellerAvatar(s.id)} alt={s.shopName} width={14} height={14} fallbackText={s.shopName.charAt(0)} className="w-full h-full object-cover" />
                          </div>
                          <span className="text-[10px] text-emerald-700 font-medium truncate">{s.shopName}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {/* 가격·상태 — 모바일은 이름 아래 왼쪽, PC는 오른쪽 */}
                <div className="col-start-2 min-w-0 text-left sm:text-right flex-shrink-0">
                  <div className="flex items-baseline gap-x-2 flex-wrap sm:block">
                    <p className="text-[15px] sm:text-sm font-bold sm:font-semibold text-gray-900 whitespace-nowrap">{formatPrice(product.basePrice)}</p>
                    {/* 쿠팡·네이버 최저가 — 눌러서 조회·입력 */}
                    <button
                      type="button"
                      onClick={() => setMarketOf(product)}
                      className={`text-[10px] sm:mt-0.5 hover:underline whitespace-nowrap ${product.market?.lowest && product.market.lowest <= product.basePrice ? "text-[#c2185b] font-semibold" : "text-gray-500"}`}
                      title={product.market?.lowest && product.market.lowest <= product.basePrice ? "판매가가 쿠팡·네이버 최저가보다 같거나 비싸요" : "쿠팡·네이버 최저가 보기·조회·수정"}
                      data-testid="main-market-cell"
                    >
                      {product.market
                        ? [product.market.coupang ? `쿠팡 ${product.market.coupang.price.toLocaleString()}` : null, product.market.naver ? `네이버 ${product.market.naver.price.toLocaleString()}` : null].filter(Boolean).join(" · ")
                        : "최저가 입력"}
                    </button>
                    {(product.supplyPrice != null || product.middleAdminMargin != null || (product.adminMargin ?? 0) > 0) && (
                      <p className="text-[10px] text-gray-400 sm:mt-0.5">
                        {product.supplyPrice != null && <span>공급 {product.supplyPrice.toLocaleString()}</span>}
                        {product.supplyPrice != null && product.middleAdminMargin != null && " · "}
                        {product.middleAdminMargin != null && <span>중간마진 {product.middleAdminMargin.toLocaleString()}</span>}
                        {(product.adminMargin ?? 0) > 0 && (
                          <span className="text-brand-600"> · 관리자마진 {(product.adminMargin ?? 0).toLocaleString()}</span>
                        )}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap justify-start sm:justify-end">
                    {!product.isApproved ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-amber-50 text-amber-600 whitespace-nowrap">승인대기</span>
                    ) : product.isActive ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-green-50 text-green-600 whitespace-nowrap">승인완료</span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-gray-100 text-gray-500 whitespace-nowrap">판매중지</span>
                    )}
                    {!product.isApproved && (
                      <>
                        <AdminProductActions type="approve_product" productId={product.id} brands={[]} />
                        <button
                          onClick={() => handleReject(product.id)}
                          disabled={actionLoading === product.id}
                          className="text-[11px] font-medium px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-40 whitespace-nowrap"
                        >
                          반려
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {/* 버튼 줄 — 모바일은 카드 아래 한 줄(글자 함께 표시), PC는 아이콘만 */}
                <div className="col-span-2 flex items-center justify-end gap-1 flex-wrap sm:flex-nowrap border-t border-gray-100 pt-2 mt-1 sm:border-0 sm:pt-0 sm:mt-0 flex-shrink-0">
                  <button
                    onClick={() => window.open(`/products/${product.id}`, "_blank")}
                    className="inline-flex items-center gap-1 px-2 py-1.5 sm:p-1.5 rounded-lg bg-gray-50 sm:bg-transparent hover:bg-gray-100 text-gray-500 sm:text-gray-400 hover:text-gray-600 transition-colors"
                    title="상품 상세 보기 (새 창)"
                  >
                    <Icon name="Info" size={14} />
                    <span className="sm:hidden text-[11px] font-medium">상세</span>
                  </button>
                  {featuredIds && product.isApproved && !product.registrarSellerId && (
                    <button
                      onClick={() => toggleFeatured(product.id)}
                      disabled={featuredBusy === product.id}
                      className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-40 ${featuredIds.has(product.id) ? "bg-brand-500 text-white hover:bg-brand-600 tone-on" : "bg-gray-50 text-gray-500 hover:bg-gray-100"}`}
                      title="공개 사이트 브랜드 상품에 메인 노출"
                      aria-pressed={featuredIds.has(product.id)}
                    >
                      <Icon name="Star" size={12} />
                      <span>{featuredIds.has(product.id) ? "메인 노출 중" : "메인 노출"}</span>
                    </button>
                  )}
                  {actionLoading === product.id ? (
                    <Loader2 size={14} className="animate-spin text-gray-400" />
                  ) : product.isActive ? (
                    <button
                      onClick={() => handleProductAction(product.id, "hide")}
                      className="inline-flex items-center gap-1 px-2 py-1.5 sm:p-1.5 rounded-lg bg-brand-50/60 sm:bg-transparent hover:bg-brand-50 text-brand-500 hover:text-brand-700 transition-colors"
                      title="판매중지"
                    >
                      <Icon name="Pause" size={14} />
                      <span className="sm:hidden text-[11px] font-medium">판매중지</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => handleProductAction(product.id, "show")}
                      className="inline-flex items-center gap-1 px-2 py-1.5 sm:p-1.5 rounded-lg bg-emerald-50/60 sm:bg-transparent hover:bg-emerald-50 text-emerald-500 hover:text-emerald-700 transition-colors"
                      title="판매재개"
                    >
                      <Icon name="Play" size={14} />
                      <span className="sm:hidden text-[11px] font-medium">판매재개</span>
                    </button>
                  )}
                  <button
                    onClick={() => handleProductAction(product.id, "delete")}
                    className="inline-flex items-center gap-1 px-2 py-1.5 sm:p-1.5 rounded-lg bg-red-50/60 sm:bg-transparent hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                    title="삭제"
                  >
                    <Icon name="Delete" size={14} />
                    <span className="sm:hidden text-[11px] font-medium">삭제</span>
                  </button>
                  <ProductSalesDetail productId={product.id} productName={product.name} thumbnail={product.thumbnail} />
                  {currentUserId && (
                    <ProductSellerChatPanel
                      productId={product.id}
                      productName={product.name}
                      currentUserId={currentUserId}
                      sellers={(product.sellerLogos || []).map(s => ({ id: s.id, shopName: s.shopName, shopLogo: s.shopLogo }))}
                    />
                  )}
                  <ProductItemActions productId={product.id} productName={product.name} mode="admin" isActive={product.isActive} />
                </div>
              </div>
            </div>
            );
          })}
        </div>
      </div>

      {/* 페이지네이션 */}
      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1}
            aria-label="이전 페이지"
            className="p-2 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Icon name="ChevronDown" size={16} className="rotate-90" />
          </button>
          <span className="text-xs text-gray-500">
            {currentPage} / {totalPages} 페이지
            <span className="text-gray-300 mx-1">·</span>
            총 {filtered.length}개
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
            aria-label="다음 페이지"
            className="p-2 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Icon name="ChevronDown" size={16} className="-rotate-90" />
          </button>
        </div>
      )}
      {marketOf && (
        <MarketModal
          p={{ id: marketOf.id, name: marketOf.name, market: marketOf.market, chain: [{ label: "라이브 판매가", price: marketOf.basePrice }] }}
          onClose={() => setMarketOf(null)}
          onSaved={() => { setMarketOf(null); router.refresh(); }}
        />
      )}
      {marketSetup && <MarketSetupModal onClose={() => setMarketSetup(false)} />}
    </>
  );
}

// 등록자 유형 배지 스타일
const REGISTRAR_BADGE: Record<RegistrarType, { label: string; cls: string; icon: any }> = {
  MIDDLE_ADMIN: { label: "파트너", cls: "text-brand-600 bg-brand-50", icon: Shield },
  BRAND: { label: "브랜드", cls: "text-purple-600 bg-purple-50", icon: Crown },
  SELLER: { label: "셀러", cls: "text-blue-600 bg-blue-50", icon: Store },
  ADMIN: { label: "관리자", cls: "text-gray-600 bg-gray-100", icon: Shield },
};
