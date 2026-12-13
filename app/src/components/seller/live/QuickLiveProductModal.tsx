"use client";

import { useEffect, useState } from "react";
import { Modal, ModalActions } from "@/components/ui/Modal";
import ImageUploader from "@/components/shared/ImageUploader";

/**
 * 방송 중 새 상품 바로 등록 (2026-12-13 구영 님 요청)
 *
 * 라이브 화면을 나가지 않고 상품명·판매가만으로 상품을 만든다. 저장은 상품 관리의 등록과 같은
 * /api/products/register 를 쓰므로 서버·DB 는 바뀌지 않는다(셀러 상품은 승인 없이 바로 판매).
 *  - 재고는 비우면 0 으로 저장돼 구매가 막히므로 기본값 999 를 채워 둔다.
 *  - 배송비는 비우면 무료배송(0원) — 상품 관리 등록과 같다.
 *  - 옵션(색상·사이즈)·상세설명은 상품 관리에서 나중에 채운다.
 * 이름이 비슷한 '간편 상품(주문서 상품)'·'빠른상품(셀러 일반상품)'과는 다른 기능이다.
 */
export type QuickCreatedProduct = {
  id: string;
  name: string;
  thumbnail: string | null;
  basePrice: number;
  comparePrice: number | null;
  brandName: null;
  categoryName: null;
};

const DEFAULT_STOCK = "999";
const digits = (v: string) => v.replace(/[^0-9]/g, "");

export default function QuickLiveProductModal({
  open,
  onClose,
  onCreated,
  addLabel,
}: {
  open: boolean;
  onClose: () => void;
  /** 만든 상품과 입력한 이 방송 특가(빈 문자열 = 없음). 실패를 던지면 창을 닫지 않는다 */
  onCreated: (product: QuickCreatedProduct, livePrice: string) => Promise<void> | void;
  /** 저장 버튼 글자 */
  addLabel: string;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [livePrice, setLivePrice] = useState("");
  const [stock, setStock] = useState(DEFAULT_STOCK);
  const [shippingFee, setShippingFee] = useState("");
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // 열 때마다 빈 칸으로 시작한다
  useEffect(() => {
    if (!open) return;
    setName("");
    setPrice("");
    setLivePrice("");
    setStock(DEFAULT_STOCK);
    setShippingFee("");
    setImage("");
    setError("");
    setSaving(false);
  }, [open]);

  const submit = async () => {
    if (saving) return; // 두 번 누르기 막기
    const cleanName = name.trim();
    const p = Number(price);
    const lp = livePrice ? Number(livePrice) : 0;
    if (!cleanName) return setError("상품명을 입력해 주세요.");
    if (!price || !Number.isFinite(p) || p < 1) return setError("판매가를 1원 이상으로 입력해 주세요.");
    if (lp > 0 && lp >= p) return setError("이 방송 특가는 판매가보다 낮게 입력해 주세요.");
    if (stock === "") return setError("재고를 입력해 주세요. 0이면 구매할 수 없어요.");
    if (Number(stock) < 1) return setError("재고가 0이면 구매할 수 없어요. 1 이상으로 입력해 주세요.");
    setError("");
    setSaving(true);
    try {
      const res = await fetch("/api/products/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          basePrice: p,
          stock: Number(stock),
          shippingFee: shippingFee ? Number(shippingFee) : 0,
          freeShipping: !shippingFee || Number(shippingFee) === 0,
          thumbnail: image || null,
          images: image ? [image] : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.product?.id) {
        setError(data?.error || "상품을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      const created: QuickCreatedProduct = {
        id: data.product.id,
        name: data.product.name ?? cleanName,
        thumbnail: data.product.thumbnail ?? (image || null),
        basePrice: Number(data.product.basePrice ?? p),
        comparePrice: null,
        brandName: null,
        categoryName: null,
      };
      try {
        await onCreated(created, lp > 0 ? String(lp) : "");
      } catch (e) {
        // 상품은 만들어졌지만 방송에 붙이지 못한 경우 — 다시 등록하면 같은 상품이 두 개 생기므로 안내만 한다
        setError(
          (e instanceof Error && e.message ? e.message + " " : "") +
            "상품은 등록됐어요. 상품 목록에서 골라 추가해 주세요.",
        );
        return;
      }
      onClose();
    } catch {
      setError("상품 등록 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  const field = "input-field mt-1";
  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) onClose(); }}
      closeOnEsc={!saving}
      title="새 상품 바로 등록"
      description="상품명과 판매가만 넣으면 바로 판매돼요. 옵션(색상·사이즈)과 상세설명은 상품 관리에서 채워 주세요."
      size="sm"
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={submit}
          confirmText={addLabel}
          confirmLoading={saving}
          confirmDisabled={saving}
        />
      }
    >
      <div className="space-y-3" data-testid="quick-live-product">
        <label className="block text-xs font-bold text-gray-700">
          상품명 <span className="text-red-500">*</span>
          <input className={field} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="예: 블랙 니트 가디건" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs font-bold text-gray-700">
            판매가(원) <span className="text-red-500">*</span>
            <input className={field} inputMode="numeric" value={price} onChange={(e) => setPrice(digits(e.target.value))} placeholder="29000" />
          </label>
          <label className="block text-xs font-bold text-gray-700">
            이 방송 특가(원)
            <input className={field} inputMode="numeric" value={livePrice} onChange={(e) => setLivePrice(digits(e.target.value))} placeholder="선택" />
          </label>
          <label className="block text-xs font-bold text-gray-700">
            재고
            <input className={field} inputMode="numeric" value={stock} onChange={(e) => setStock(digits(e.target.value))} />
          </label>
          <label className="block text-xs font-bold text-gray-700">
            배송비(원)
            <input className={field} inputMode="numeric" value={shippingFee} onChange={(e) => setShippingFee(digits(e.target.value))} placeholder="비우면 무료" />
          </label>
        </div>
        <div>
          <p className="text-xs font-bold text-gray-700">사진 (선택)</p>
          <div className="mt-1">
            <ImageUploader images={image ? [image] : []} onChange={(urls) => setImage(urls[0] || "")} maxImages={1} compact />
          </div>
        </div>
        {error && <p className="text-xs text-red-500" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
