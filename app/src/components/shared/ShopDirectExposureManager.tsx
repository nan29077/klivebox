"use client";

import { roomFetch } from "@/lib/live/roomClient";
import ProductGuideNote from "@/components/seller/ProductGuideNote";
import { useState, useEffect, useCallback } from "react";
import { Package, Check, Store } from "lucide-react";
import SafeImage from "@/components/shared/SafeImage";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";
import { useAppDialog } from "@/components/shared/AppDialog";
import { formatPrice } from "@/lib/format";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";

interface DirectProduct {
  id: string;
  name: string;
  price: number;
  images: string[];
  stock: number;
  isActive: boolean;
}

export default function ShopDirectExposureManager() {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isEnabled, setIsEnabled] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [products, setProducts] = useState<DirectProduct[]>([]);
  const [savingToggle, setSavingToggle] = useState(false);
  const [savingSelection, setSavingSelection] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [expRes, prodRes] = await Promise.all([
        roomFetch("/api/seller/shop-exposure"),
        roomFetch("/api/seller/direct-products"),
      ]);
      // 설정을 못 읽었는데 "꺼짐"으로 보이면 셀러가 잘못 켜고 끌 수 있어 오류 화면을 보여준다
      if (!expRes.ok) setLoadError(true);
      if (expRes.ok) {
        const d = await expRes.json();
        setIsEnabled(!!d.isEnabled);
        setSelectedIds(new Set(Array.isArray(d.productIds) ? d.productIds : []));
      }
      if (prodRes.ok) {
        const d = await prodRes.json();
        setProducts(d.products || []);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleToggle = async () => {
    const next = !isEnabled;
    setSavingToggle(true);
    try {
      const res = await roomFetch("/api/seller/shop-exposure", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: next }),
      });
      if (res.ok) {
        setIsEnabled(next);
        toast.success("저장되었습니다");
      } else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "변경에 실패했습니다.");
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    } finally {
      setSavingToggle(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveSelection = async () => {
    setSavingSelection(true);
    try {
      const res = await roomFetch("/api/seller/shop-exposure", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: Array.from(selectedIds) }),
      });
      if (res.ok) {
        toast.success("저장되었습니다");
      } else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "저장에 실패했습니다.");
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    } finally {
      setSavingSelection(false);
    }
  };

  if (loading) {
    return <LoadingState label="불러오는 중..." />;
  }
  if (loadError) {
    return <ErrorState message="간편 상품 노출 설정을 불러오지 못했어요." onRetry={load} />;
  }

  return (
    <div className="space-y-4">
      <ProductGuideNote
        id="shop-direct-exposure"
        rows={[
          { label: "여기 나오는 상품", text: <>상품 관리 &gt; <b>간편 상품</b> 탭에서 등록한 <b>간편 상품(마이샵 진열용)</b>이에요.</> },
          { label: "구매자에게", text: <>셀러샵 &lsquo;일반상품&rsquo; 탭에 보여요. 아래에서 고른 상품만 보이고, 하나도 고르지 않으면 판매중인 간편 상품이 모두 보여요.</> },
          {
            label: "여기 없는 상품",
            text: (
              <>
                상품 관리 맨 위 [내 상품 등록]으로 만든 상품은 상품 관리의 &lsquo;셀러샵에 진열하기&rsquo;로 보여요.
                주문 관리 &gt; [주문서 설정]의 <b>간편 상품(주문서 선택용)</b>은 주문서에서만 보여요.
              </>
            ),
          },
        ]}
        links={[{ href: "/seller/products?tab=direct", label: "간편 상품 등록하러 가기" }]}
      />

      {/* 안내 문구 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4">
        <div className="flex items-center gap-2 mb-2">
          <Store size={16} strokeWidth={1.5} className="text-brand-500" />
          <h3 className="text-sm font-bold text-gray-900">간편 상품 노출</h3>
        </div>
        <p className="text-[12px] text-gray-500 leading-relaxed">
          셀러샵에 간편 상품 탭을 보여줄지 정해요. 켜면 아래에서 고른 상품이 셀러샵의 간편 상품 탭에 보이고,
          끄면 셀러샵에서 이 탭이 사라져요. (상품 관리 &gt; 간편 상품의 스위치와 같은 설정이에요)
        </p>

        {/* 노출 스위치 — 상품 관리 > 간편 상품 탭과 같은 설정값(/api/seller/shop-exposure isEnabled) */}
        <label className="flex items-center justify-between gap-3 mt-4 pt-4 border-t border-gray-50 cursor-pointer">
          <span className="text-sm font-semibold text-gray-700">간편 상품 탭 노출</span>
          <Switch
            checked={isEnabled}
            onChange={() => handleToggle()}
            loading={savingToggle}
            label="간편 상품 탭 노출"
          />
        </label>
      </div>

      {/* 스위치 상태별 UI */}
      {isEnabled ? (
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <p className="text-[12px] text-gray-500 mb-3">선택한 상품이 셀러샵 간편 상품 탭에 보여요.</p>

          {products.length === 0 ? (
            <EmptyState
              card={false}
              icon={<Package size={24} strokeWidth={1.5} />}
              title="등록한 간편 상품이 없어요"
              description="상품 관리 > 간편 상품 탭 > [간편 상품 등록]에서 먼저 상품을 등록해 주세요."
            />
          ) : (
            <>
              <div className="space-y-2">
                {products.map((p) => {
                  const checked = selectedIds.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleSelect(p.id)}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl border transition-all text-left ${
                        checked ? "border-brand-300 bg-brand-50/40" : "border-gray-100 bg-white hover:border-gray-200"
                      }`}
                    >
                      <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-colors ${checked ? "border-brand-500 bg-brand-500" : "border-gray-300"}`}>
                        {checked && <Check size={12} className="text-gray-900" />}
                      </div>
                      <div className="w-11 h-11 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
                        <SafeImage src={p.images[0] || null} placeholder={DEFAULT_PRODUCT_IMAGE} alt={p.name} width={64} height={64} fallbackText="No Img" className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-gray-900 truncate">{p.name}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-xs font-bold text-gray-900">{formatPrice(p.price)}</span>
                          <span className="text-[10px] text-gray-400">재고 {p.stock}개</span>
                          {!p.isActive && <StatusBadge tone="neutral">판매 중지</StatusBadge>}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between mt-4 pt-3 border-t border-gray-50">
                <span className="text-[11px] text-gray-400">{selectedIds.size}개 선택됨</span>
                <Button onClick={handleSaveSelection} loading={savingSelection}>
                  저장
                </Button>
              </div>
            </>
          )}
        </div>
      ) : (
        <EmptyState
          icon={<Store size={24} strokeWidth={1.5} />}
          title="지금은 셀러샵에 간편 상품 탭이 보이지 않아요"
          description="위 스위치를 켜면 보여줄 상품을 고를 수 있어요."
        />
      )}
    </div>
  );
}
