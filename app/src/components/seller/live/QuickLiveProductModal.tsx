"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import ImageUploader from "@/components/shared/ImageUploader";

/**
 * 방송 중 새 상품 바로 등록 (2026-12-13 구영 님 요청)
 *
 * 방송 ID가 있으면 상품 등록과 방송 연결을 한 번에 저장한다.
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
  liveId,
  isLive = false,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (product: QuickCreatedProduct, livePrice: string, featured: boolean) => void;
  liveId?: string;
  isLive?: boolean;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [livePrice, setLivePrice] = useState("");
  const [stock, setStock] = useState(DEFAULT_STOCK);
  const [shippingFee, setShippingFee] = useState("");
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feature, setFeature] = useState(true);
  const featured = isLive && feature;
  const request = useRef<{ payload: string; key: string } | null>(null);

  // 열 때마다 빈 칸으로 시작한다
  useEffect(() => {
    if (!open) return;
    request.current = null;
    setName("");
    setPrice("");
    setLivePrice("");
    setStock(DEFAULT_STOCK);
    setShippingFee("");
    setImage("");
    setError("");
    setSaving(false);
    setUploading(false);
    setFeature(true);
  }, [open]);

  const submit = async () => {
    if (saving || uploading) return;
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
      const payload = JSON.stringify([cleanName, p, stock, shippingFee, image, liveId, lp, featured]);
      if (request.current?.payload !== payload) {
        const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
        request.current = { payload, key };
      }
      const res = await fetch("/api/products/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quickRequestId: request.current.key,
          name: cleanName,
          basePrice: p,
          stock: Number(stock),
          shippingFee: shippingFee ? Number(shippingFee) : 0,
          freeShipping: !shippingFee || Number(shippingFee) === 0,
          thumbnail: image || null,
          images: image ? [image] : [],
          liveTarget: liveId ? { liveId, livePrice: lp || null, feature: featured } : undefined,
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
      onCreated(created, lp > 0 ? String(lp) : "", featured);
      onClose();
    } catch {
      setError("상품 등록 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  const field = "input-field mt-1 min-w-0 px-3 text-base font-medium sm:text-sm";
  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) onClose(); }}
      closeOnEsc={!saving}
      title="빠른 상품 등록"
      description="상품명과 판매가만 입력해도 돼요. 옵션과 상세 설명은 상품 관리에서 추가할 수 있어요."
      size="sm"
      footer={
        <>
          {error && <p className="mb-2 text-xs text-red-600" role="alert">{error}</p>}
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" onClick={onClose} disabled={saving} className="px-4">취소</Button>
            <Button size="lg" onClick={submit} loading={saving} disabled={uploading} className="flex-1 px-2">
              {uploading ? "사진 올리는 중" : featured ? "등록하고 바로 소개" : liveId ? "등록하고 방송에 추가" : "등록하고 담기"}
            </Button>
          </div>
        </>
      }
    >
      <fieldset disabled={saving} className="min-w-0 space-y-3" data-testid="quick-live-product">
        <p className="text-xs leading-relaxed text-gray-600">
          기본 재고는 {DEFAULT_STOCK}개이며 배송비를 비우면 무료배송입니다.
          {!liveId && " 등록한 상품은 방송 만들기를 취소해도 내 상품에 남습니다."}
        </p>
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
            <ImageUploader images={image ? [image] : []} onChange={(urls) => setImage(urls[0] || "")} onUploadingChange={setUploading} maxImages={1} compact />
          </div>
        </div>
        {isLive && (
          <div className="rounded-xl bg-brand-50 p-3">
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="등록 후 노출 방식">
              {[true, false].map(now => (
                <button key={String(now)} type="button" aria-pressed={feature === now} onClick={() => setFeature(now)}
                  className="h-10 rounded-lg border border-brand-100 bg-white text-xs font-bold text-gray-600 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white">
                  {now ? "바로 소개" : "목록에만 추가"}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-gray-700">
              {feature ? "시청 화면 하단에 새 상품을 바로 띄워요." : "지금 소개 중인 상품을 유지하고 목록에만 보여요."}
            </p>
          </div>
        )}
      </fieldset>
    </Modal>
  );
}
