"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Package, Upload, X } from "lucide-react";
import PackageItemSelector, { type SelectedItem } from "@/components/shared/PackageItemSelector";
import { formatPrice } from "@/lib/utils";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Button } from "@/components/ui/Button";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";

// 단일 이미지 업로더 (패키지 대표 이미지용)
function PackageImageUploader({ onUpload }: { onUpload: (url: string) => void }) {
  const [uploading, setUploading] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const { appAlert } = useAppDialog();

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      // /api/upload 는 "files" 로 받고 { urls: [...] } 로 응답한다 (다른 업로더와 동일한 방식)
      const formData = new FormData();
      formData.append("files", file);
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      const url = res.ok && Array.isArray(data.urls) ? data.urls[0] : null;
      if (url) onUpload(url);
      else await appAlert({ message: data.error || "이미지 업로드에 실패했습니다. 다시 시도해 주세요.", type: "warning" });
    } catch {
      await appAlert({ message: "이미지 업로드 중 오류가 발생했습니다. 다시 시도해 주세요.", type: "warning" });
    } finally {
      setUploading(false);
      if (ref.current) ref.current.value = "";
    }
  };

  return (
    <button
      type="button"
      onClick={() => ref.current?.click()}
      className="w-full h-24 border-2 border-dashed border-gray-200 rounded-xl flex flex-col items-center justify-center gap-1.5 hover:border-brand-400 hover:bg-brand-50 transition-colors"
    >
      {uploading ? (
        <Loader2 size={20} className="animate-spin text-brand-500" />
      ) : (
        <>
          <Upload size={20} className="text-gray-400" />
          <span className="text-xs text-gray-400">이미지 업로드</span>
        </>
      )}
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
    </button>
  );
}

interface Props {
  mode: "admin" | "brand" | "seller" | "middle";
  redirectPath?: string;
}

export default function PackageRegisterForm({ mode, redirectPath }: Props) {
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<"info" | "items">("info");

  const [form, setForm] = useState({
    name: "",
    description: "",
    imageUrl: "",
    packagePrice: "",
    stock: "",
  });

  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      await appAlert("패키지 상품명을 입력하세요.");
      return;
    }
    if (!form.packagePrice || parseFloat(form.packagePrice) <= 0) {
      await appAlert("패키지 판매가를 입력하세요.");
      return;
    }
    if (selectedItems.length < 2) {
      await appAlert("구성 상품을 최소 2개 이상 선택하세요.");
      setStep("items");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/package-products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          imageUrl: form.imageUrl,
          packagePrice: parseFloat(form.packagePrice),
          stock: parseInt(form.stock) || 0,
          items: selectedItems.map((item) => ({
            productId: item.productId,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
          })),
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        await appAlert(err.error || "패키지 상품 등록에 실패했습니다.");
        return;
      }

      await appAlert("패키지 상품이 등록됐습니다.\n(최고관리자 승인 후 판매 가능)");
      setShowForm(false);
      setForm({ name: "", description: "", imageUrl: "", packagePrice: "", stock: "" });
      setSelectedItems([]);
      setStep("info");
      if (redirectPath) router.push(redirectPath);
      else router.refresh();
    } catch {
      await appAlert("오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 작성 중인 내용이 있으면 닫기 전에 확인
  const requestClose = async () => {
    if (loading) return; // 저장 중에는 닫지 않는다
    const dirty =
      !!(form.name || form.description || form.imageUrl || form.packagePrice || form.stock) ||
      selectedItems.length > 0;
    if (dirty && !(await appConfirm({ message: "작성 중인 내용이 사라집니다. 닫을까요?", type: "warning", confirmText: "닫기", cancelText: "계속 작성" }))) return;
    // 안내대로 작성 내용을 비운다 (다시 열면 빈 폼)
    setForm({ name: "", description: "", imageUrl: "", packagePrice: "", stock: "" });
    setSelectedItems([]);
    setShowForm(false);
    setStep("info");
  };

  const inputCls = "input-field text-sm";

  return (
    <>
      <Button variant="secondary" onClick={() => setShowForm(true)} icon={<Package size={15} />} className="whitespace-nowrap">
        <span className="sm:hidden">패키지 등록</span>
        <span className="hidden sm:inline">패키지 상품 등록</span>
      </Button>

      <Modal
        open={showForm}
        onClose={requestClose}
        title="패키지 상품 등록"
        size="xl"
        closeOnEsc={!loading}
        bodyClassName="px-5 sm:px-6 py-5"
        footer={
          step === "info" ? (
            <ModalActions
              onCancel={requestClose}
              confirmText="다음: 구성 상품 선택 →"
              onConfirm={() => setStep("items")}
            />
          ) : (
            <ModalActions
              onCancel={() => setStep("info")}
              cancelText="← 이전"
              onConfirm={handleSubmit}
              confirmLoading={loading}
              confirmDisabled={selectedItems.length < 2}
              confirmText={loading ? "등록 중..." : `패키지 상품 등록 (구성 ${selectedItems.length}개)`}
            />
          )
        }
      >
        <Tabs
          className="-mt-2 mb-5"
          ariaLabel="패키지 등록 단계"
          value={step}
          onChange={setStep}
          items={[
            { key: "info", label: "1. 기본 정보" },
            { key: "items", label: "2. 구성 상품 선택", count: selectedItems.length > 0 ? selectedItems.length : undefined },
          ]}
        />

        {step === "info" && (
          <div className="space-y-4">
            {/* 패키지명 */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                패키지 상품명 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="예: 여름 뷰티 패키지 3종 세트"
                className={inputCls}
              />
            </div>

            {/* 대표 이미지 */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                패키지 대표 이미지
              </label>
              <div className="space-y-2">
                {form.imageUrl ? (
                  <div className="relative w-full h-36 rounded-xl overflow-hidden border border-gray-200">
                    <img src={form.imageUrl} alt="패키지 이미지" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, imageUrl: "" }))}
                      aria-label="이미지 삭제"
                      className="absolute top-2 right-2 w-7 h-7 bg-black/50 text-white rounded-full flex items-center justify-center"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <PackageImageUploader onUpload={(url) => setForm((f) => ({ ...f, imageUrl: url }))} />
                )}
              </div>
            </div>

            {/* 패키지 판매가 */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                패키지 판매가 <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  value={form.packagePrice}
                  onChange={(e) => setForm((f) => ({ ...f, packagePrice: e.target.value }))}
                  placeholder="구성 상품 합계와 무관하게 설정 가능"
                  min={0}
                  className={`${inputCls} pr-8`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
              </div>
              {form.packagePrice && (
                <p className="text-xs text-brand-700 mt-1 font-medium">
                  {/* formatPrice 가 이미 "원"을 붙인다 (예전엔 "10,000원원"으로 찍혔음) */}
                  {formatPrice(parseFloat(form.packagePrice))}
                </p>
              )}
            </div>

            {/* 재고 */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                재고 수량
              </label>
              <input
                type="number"
                value={form.stock}
                onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                placeholder="0"
                min={0}
                className={inputCls}
              />
            </div>

            {/* 설명 */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                패키지 설명
              </label>
              <textarea
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="패키지 상품에 대한 설명을 입력하세요."
                rows={4}
                className={`${inputCls} resize-none`}
              />
            </div>
          </div>
        )}

        {step === "items" && (
          <PackageItemSelector
            selected={selectedItems}
            onChange={setSelectedItems}
          />
        )}
      </Modal>
    </>
  );
}
