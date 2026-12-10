"use client";

import ProductGuideNote from "@/components/seller/ProductGuideNote";
import { useState, useEffect, useCallback } from "react";
import { Plus, Package, Pencil, Trash2, Store } from "lucide-react";
import Image from "next/image";
import SafeImage from "@/components/shared/SafeImage";
import ImageUploader from "@/components/shared/ImageUploader";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";
import { useAppDialog } from "@/components/shared/AppDialog";
import BulkProductRegister from "@/components/shared/BulkProductRegister";
import ProductOptionEditor from "@/components/shared/ProductOptionEditor";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { formatPrice } from "@/lib/format";
import { validateOptionDraft, type QuickProductOption } from "@/lib/quickProduct";

interface DirectProduct {
  id: string;
  name: string;
  price: number;
  shippingFee: number;
  description: string | null;
  images: string[];
  stock: number;
  /** 상품 옵션 (예: 색상, 사이즈). 없으면 빈 배열 */
  options: QuickProductOption[];
  isActive: boolean;
  createdAt: string;
}

const emptyForm = { name: "", price: "", shippingFee: "", stock: "", description: "", images: [] as string[], options: [] as QuickProductOption[] };

export default function SellerDirectProducts() {
  const { appAlert, appConfirm } = useAppDialog();
  const toast = useToast();
  const [products, setProducts] = useState<DirectProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<DirectProduct | null>(null);
  const [form, setForm] = useState(emptyForm);
  // 폼을 연 시점의 값 (닫기 전 변경 여부 확인용)
  const [initialForm, setInitialForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  // 셀러샵 간편 상품(DirectProduct) 탭 노출 스위치 — 샵 관리 > 간편 상품 과 같은 설정값(/api/seller/shop-exposure isEnabled)
  const [showOwnTab, setShowOwnTab] = useState(false);
  const [loadingTab, setLoadingTab] = useState(true);
  const [savingTab, setSavingTab] = useState(false);

  const loadTabState = useCallback(async () => {
    setLoadingTab(true);
    try {
      const res = await fetch("/api/seller/shop-exposure");
      if (res.ok) {
        const d = await res.json();
        setShowOwnTab(!!d.isEnabled);
      }
    } catch {} finally {
      setLoadingTab(false);
    }
  }, []);

  const handleToggleOwnTab = async () => {
    const next = !showOwnTab;
    setSavingTab(true);
    try {
      const res = await fetch("/api/seller/shop-exposure", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: next }),
      });
      if (res.ok) {
        setShowOwnTab(next);
        toast.success("저장되었습니다");
      } else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "변경에 실패했습니다.");
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    } finally {
      setSavingTab(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/seller/direct-products");
      if (res.ok) {
        const data = await res.json();
        setProducts(data.products || []);
      }
    } catch {} finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); loadTabState(); }, [load, loadTabState]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setInitialForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (p: DirectProduct) => {
    setEditing(p);
    const next = {
      name: p.name,
      price: String(p.price),
      shippingFee: String(p.shippingFee ?? 0),
      stock: String(p.stock),
      description: p.description || "",
      images: p.images || [],
      options: p.options || [],
    };
    setForm(next);
    setInitialForm(next);
    setShowForm(true);
  };

  // 작성/수정 중인 내용이 있으면 닫기 전에 확인
  const requestCloseForm = async () => {
    if (saving) return;
    const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
    if (dirty && !(await appConfirm({ message: "작성 중인 내용이 사라집니다. 닫을까요?", type: "warning", confirmText: "닫기", cancelText: "계속 작성" }))) return;
    setShowForm(false);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { await appAlert("상품명을 입력해주세요."); return; }
    if (!form.price || Number(form.price) < 0) { await appAlert("올바른 판매가격을 입력해주세요."); return; }
    const optionError = validateOptionDraft(form.options);
    if (optionError) { await appAlert(optionError); return; }
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        price: Number(form.price),
        shippingFee: form.shippingFee ? Number(form.shippingFee) : 0,
        stock: form.stock ? Number(form.stock) : 0,
        description: form.description.trim() || null,
        images: form.images,
        // 빈 배열이면 옵션 없는 상품으로 저장된다 (수정 시 옵션을 모두 지우면 옵션 해제)
        options: form.options,
      };
      const res = editing
        ? await fetch(`/api/seller/direct-products/${editing.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await fetch("/api/seller/direct-products", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (res.ok) {
        setShowForm(false);
        await load();
        // 새로 등록했는데 셀러샵 간편 상품 탭 노출이 꺼져 있으면 바로 켤지 묻는다
        if (!editing && !loadingTab && !showOwnTab) {
          if (await appConfirm({ message: "상품이 등록되었습니다.\n지금은 셀러샵에 간편 상품 탭이 꺼져 있어 구매자에게 보이지 않습니다.\n샵에 바로 보이게 노출을 켤까요?", confirmText: "노출 켜기", cancelText: "나중에" })) {
            await handleToggleOwnTab();
          }
        } else {
          toast.success("저장되었습니다");
        }
      } else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "저장에 실패했습니다.");
      }
    } catch {
      await appAlert("오류가 발생했습니다. 다시 시도해주세요.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (p: DirectProduct) => {
    setToggling(p.id);
    try {
      const res = await fetch(`/api/seller/direct-products/${p.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      if (res.ok) {
        setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, isActive: !x.isActive } : x)));
      } else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "변경에 실패했습니다.");
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    } finally {
      setToggling(null);
    }
  };

  const handleDelete = async (p: DirectProduct) => {
    if (!await appConfirm({ message: `'${p.name}' 상품을 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`, type: "warning", confirmText: "삭제" })) return;
    try {
      const res = await fetch(`/api/seller/direct-products/${p.id}`, { method: "DELETE" });
      if (res.ok) {
        setProducts((prev) => prev.filter((x) => x.id !== p.id));
      } else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "삭제에 실패했습니다.");
      }
    } catch {
      await appAlert("오류가 발생했습니다.");
    }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <ProductGuideNote
        id="seller-direct-products"
        title="이 탭의 상품 = 간편 상품(마이샵 진열용)"
        rows={[
          { label: "여기 나오는 상품", text: <>이 탭의 <b>[간편 상품 등록]</b>·엑셀 대량 등록으로 만든 상품이에요.</> },
          { label: "구매자에게", text: <>셀러샵 &lsquo;일반상품&rsquo; 탭에 보여요 (샵 관리 &gt; 간편 상품에서 보일 상품을 고를 수 있고, 안 고르면 판매중 상품 전체). 결제는 상품 1개씩 바로 결제예요.</> },
          {
            label: "여기 없는 상품",
            text: (
              <>
                주문서에서 고르는 <b>간편 상품(주문서 선택용)</b>은 주문 관리 &gt; [주문서 설정]에서 따로 등록해요.
                이 탭의 상품은 주문서에 나오지 않아요.
              </>
            ),
          },
        ]}
        links={[
          { href: "/seller/shop?tab=direct", label: "샵 관리에서 보일 상품 고르기" },
          { href: "/seller/quick-products", label: "주문서 선택용 간편 상품" },
        ]}
      />

      {/* 간편 상품 탭 노출 (샵 관리 > 간편 상품 과 같은 설정) */}
      <div className="bg-white border border-gray-100 rounded-xl p-4">
        <label className="flex items-center justify-between gap-3 mb-3 cursor-pointer">
          <span className="flex items-center gap-2">
            <Store size={15} strokeWidth={1.5} className="text-brand-500" />
            <span className="text-sm font-bold text-gray-800">간편 상품 탭 노출</span>
          </span>
          <Switch
            checked={showOwnTab}
            onChange={() => handleToggleOwnTab()}
            loading={loadingTab || savingTab}
            label="간편 상품 탭 노출"
          />
        </label>
        <div className="text-[12px] text-gray-600 space-y-0.5 leading-relaxed">
          <p className="flex items-center gap-1"><Image src="/klivebox/mark.svg" alt="" width={16} height={16} className="inline-block shrink-0" /> <span><strong>간편 상품이란?</strong> 사진·이름·가격만으로 바로 판매하는 상품이에요. 방송 중 빠르게 올려야 할 때 사용하세요.</span></p>
          <p className="flex items-center gap-1"><Image src="/klivebox/mark.svg" alt="" width={16} height={16} className="inline-block shrink-0" /> <span>스위치를 켜면 셀러샵에 <strong>간편 상품 탭</strong>이 생기고, 구매자가 탭을 통해 상품을 볼 수 있습니다.</span></p>
          <p className="flex items-center gap-1"><Image src="/klivebox/mark.svg" alt="" width={16} height={16} className="inline-block shrink-0" /> <span>방송 중이 아닐 때도 상품을 판매하고 싶다면 등록 후 상품의 <strong>판매 스위치</strong>를 켜 주세요.</span></p>
          <p className="flex items-center gap-1"><Image src="/klivebox/mark.svg" alt="" width={16} height={16} className="inline-block shrink-0" /> <span>샵 관리 &gt; 간편 상품의 노출 스위치와 같은 설정이에요.</span></p>
        </div>
      </div>

      {/* 상단: 등록 버튼 */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Package size={16} strokeWidth={1.5} className="text-brand-500" />
          <h2 className="text-sm font-bold text-gray-700">간편 상품</h2>
          <StatusBadge tone="neutral">{products.length}개</StatusBadge>
        </div>
        <div className="flex items-center gap-2">
          {/* 간편 상품 엑셀 대량 등록 (DirectProduct 전용 양식) */}
          <BulkProductRegister mode="seller" kind="direct" onSuccess={load} />
          <Button size="sm" icon={<Plus size={14} />} onClick={openCreate} className="whitespace-nowrap">
            간편 상품 등록
          </Button>
        </div>
      </div>

      {/* 목록 */}
      {loading ? (
        <LoadingState label="상품을 불러오는 중..." />
      ) : products.length === 0 ? (
        <EmptyState
          icon={<Package size={24} />}
          title="등록한 간편 상품이 없어요"
          description="사진·이름·가격만으로 바로 판매해 보세요."
          action={<Button size="sm" icon={<Plus size={14} />} onClick={openCreate}>간편 상품 등록</Button>}
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
          {products.map((p) => (
            <div key={p.id} className={`bg-white rounded-xl border overflow-hidden transition-all ${p.isActive ? "border-gray-100 hover:shadow-md" : "border-gray-100 opacity-70"}`}>
              <div className="h-28 bg-gray-100 relative overflow-hidden">
                <SafeImage src={p.images[0] || null} placeholder={DEFAULT_PRODUCT_IMAGE} alt={p.name} width={200} height={200} fallbackText="No Img" className="w-full h-full object-contain" />
                {!p.isActive && (
                  <StatusBadge tone="neutral" className="absolute top-1 left-1">판매중지</StatusBadge>
                )}
              </div>
              <div className="p-2">
                <p className="text-xs font-medium text-gray-900 line-clamp-2 leading-tight mb-0.5">{p.name}</p>
                <p className="text-sm font-bold text-gray-900">{formatPrice(p.price)}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  재고 {p.stock}개 · {p.shippingFee > 0 ? `배송비 ${formatPrice(p.shippingFee)}` : "무료배송"}
                </p>
                {p.options.length > 0 && (
                  <p className="text-[11px] text-violet-600 mt-0.5 line-clamp-1">
                    옵션 {p.options.map((o) => o.name).join(" · ")}
                  </p>
                )}

                {/* 판매 스위치 */}
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="text-[11px] text-gray-400">{p.isActive ? "판매중" : "판매중지"}</span>
                  <Switch
                    checked={p.isActive}
                    loading={toggling === p.id}
                    onChange={() => handleToggleActive(p)}
                    label="판매"
                  />
                </div>

                {/* 수정 / 삭제 */}
                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    onClick={() => openEdit(p)}
                    className="flex-1 text-[11px] h-8 bg-gray-100 text-gray-600 rounded-xl font-medium hover:bg-gray-200 transition-colors flex items-center justify-center gap-0.5"
                  >
                    <Pencil size={11} /> 수정
                  </button>
                  <button
                    onClick={() => handleDelete(p)}
                    aria-label="삭제"
                    className="h-8 w-8 bg-white border border-red-200 text-red-600 rounded-xl hover:bg-red-50 transition-colors flex items-center justify-center"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 등록/수정 폼 모달 */}
      <Modal
        open={showForm}
        onClose={requestCloseForm}
        title={editing ? "간편 상품 수정" : "간편 상품 등록"}
        description="마이샵 진열용 · 사진·이름·가격만으로 등록하면 셀러샵 '일반상품' 탭에 진열돼요"
        closeOnEsc={!saving}
        bodyClassName="px-4 sm:px-6 py-5 space-y-5"
        footer={
          <ModalActions
            onCancel={requestCloseForm}
            onConfirm={handleSave}
            confirmLoading={saving}
            confirmText={saving ? "저장 중..." : editing ? "수정 완료" : "등록"}
          />
        }
      >
        <div>
          <label className="text-xs font-semibold text-gray-700 mb-1.5 block">상품명 <span className="text-red-500">*</span></label>
          <input type="text" className="input-field text-sm" placeholder="상품명을 입력하세요" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-semibold text-gray-700 mb-1.5 block">판매가격 <span className="text-red-500">*</span></label>
            <div className="relative">
              <input type="number" inputMode="numeric" onWheel={(e) => e.currentTarget.blur()} min="0" className="input-field text-sm pr-8" placeholder="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-700 mb-1.5 block">재고수량</label>
            <div className="relative">
              <input type="number" min="0" className="input-field text-sm pr-8" placeholder="0" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">개</span>
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700 mb-1.5 block">배송비</label>
          <div className="relative">
            <input type="number" min="0" className="input-field text-sm pr-8" placeholder="0" value={form.shippingFee} onChange={(e) => setForm({ ...form, shippingFee: e.target.value })} />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
          </div>
          <p className="text-[11px] text-gray-400 mt-1">비워두거나 0원으로 두면 무료배송으로 표시됩니다.</p>
        </div>

        <div>
          <ProductOptionEditor options={form.options} onChange={(options) => setForm({ ...form, options })} disabled={saving} />
          <p className="text-[11px] text-gray-400 mt-1">재고는 옵션별이 아니라 상품 전체 수량으로 차감됩니다. 떨어진 옵션은 품절에 체크해 주세요.</p>
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700 mb-1.5 block">상품설명</label>
          <textarea className="input-field h-24 resize-none text-sm" placeholder="상품에 대한 설명을 입력하세요" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700 mb-1.5 block">상품 이미지 <span className="text-gray-400 font-normal">(최대 5장)</span></label>
          <ImageUploader images={form.images} onChange={(imgs) => setForm({ ...form, images: imgs })} maxImages={5} />
        </div>
      </Modal>
    </div>
  );
}
