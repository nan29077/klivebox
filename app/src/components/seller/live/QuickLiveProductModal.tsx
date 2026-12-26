"use client";

import { ArrowLeft, ArrowRight, Clock3, Package, Truck } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import LiveShippingField, { describeShipping, parseShipping, shippingForm, type LiveShipping, type ShippingForm } from "./LiveShippingField";
import ProductImage from "@/components/shared/ProductImage";
import ImageUploader from "@/components/shared/ImageUploader";

/**
 * 방송 중 새 상품 바로 등록 (2026-12-13 구영 님 요청)
 *
 * 방송 ID가 있으면 상품 등록과 방송 연결을 한 번에 저장한다.
 *  - 재고는 실제 수량을 직접 입력한 뒤 등록한다.
 *  - 기본 배송 조건을 불러오고, 이번 상품에 적용할 배송 조건을 확인한 뒤 저장한다.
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

type Review = LiveShipping & {
  name: string;
  basePrice: number;
  stock: number;
  freeShipping: boolean;
  thumbnail: string | null;
  livePrice: number | null;
  featured: boolean;
  liveId?: string;
};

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
  const [stock, setStock] = useState("");
  const [shippingDefaults, setShippingDefaults] = useState<LiveShipping | null>();
  const [shippingFailed, setShippingFailed] = useState(false);
  const [shippingEdit, setShippingEdit] = useState<ShippingForm | null>(null);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feature, setFeature] = useState(true);
  const [review, setReview] = useState<Review | null>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const request = useRef<{ payload: string; key: string } | null>(null);
  // 설정을 늦게 받아도 직접 선택한 배송 방식이나 확인 중인 내용은 덮어쓰지 않는다.
  const shipping = shippingEdit ?? shippingForm(shippingDefaults);

  useEffect(() => {
    if (!open) return;
    request.current = null;
    setName("");
    setPrice("");
    setLivePrice("");
    setStock("");
    setShippingEdit(null);
    setShippingDefaults(undefined);
    setShippingFailed(false);
    setImage("");
    setError("");
    setSaving(false);
    setUploading(false);
    setFeature(true);
    setReview(null);

    const controller = new AbortController();
    roomFetch("/api/seller/live/assistant/command", { cache: "no-store", signal: controller.signal })
      .then(res => { if (!res.ok) throw new Error(); return res.json(); })
      .then(data => { if (!controller.signal.aborted) setShippingDefaults(data?.shippingDefaults ?? null); })
      .catch(() => { if (!controller.signal.aborted) { setShippingDefaults(null); setShippingFailed(true); } });
    return () => controller.abort();
  }, [open, liveId]);

  useEffect(() => {
    if (review) reviewTitle.current?.focus();
  }, [review]);

  const preview = () => {
    if (saving || uploading) return;
    const cleanName = name.trim();
    const p = Number(price);
    const lp = Number(livePrice);
    if (!cleanName) return setError("상품명을 입력해 주세요.");
    if (!Number.isSafeInteger(p) || p < 1 || p > 1_000_000_000) return setError("판매가를 1원부터 10억 원까지 입력해 주세요.");
    if (lp > 0 && lp >= p) return setError("이 방송 특가는 판매가보다 낮게 입력해 주세요.");
    if (stock === "") return setError("재고를 입력해 주세요. 0이면 구매할 수 없어요.");
    if (Number(stock) < 1) return setError("재고가 0이면 구매할 수 없어요. 1 이상으로 입력해 주세요.");
    if (Number(stock) > 10_000_000) return setError("재고는 1,000만 개까지 입력할 수 있어요.");
    if (!shippingEdit && shippingDefaults === undefined) return setError("기본 배송비를 불러오고 있어요. 잠시 뒤 다시 누르거나 배송 방식을 직접 골라 주세요.");
    const parsed = parseShipping(shipping);
    if (!parsed.ok) return setError(parsed.error);
    setError("");
    setReview({
      name: cleanName, basePrice: p, stock: Number(stock), ...parsed.value,
      thumbnail: image || null, liveId, livePrice: lp || null, featured: isLive && feature,
    });
  };

  const submit = async () => {
    if (!review || saving || uploading) return;
    setError("");
    setSaving(true);
    try {
      const { livePrice, featured, liveId, ...product } = review;
      const payload = JSON.stringify(review);
      if (request.current?.payload !== payload) {
        const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
        request.current = { payload, key };
      }
      const res = await roomFetch("/api/products/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...product,
          quickRequestId: request.current.key,
          images: product.thumbnail ? [product.thumbnail] : [],
          liveTarget: liveId ? { liveId, livePrice, feature: featured } : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.product?.id) {
        setError(data?.error || "상품을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      const created: QuickCreatedProduct = {
        id: data.product.id,
        name: data.product.name ?? product.name,
        thumbnail: data.product.thumbnail ?? product.thumbnail,
        basePrice: Number(data.product.basePrice ?? product.basePrice),
        comparePrice: null,
        brandName: null,
        categoryName: null,
      };
      onCreated(created, livePrice ? String(livePrice) : "", featured);
      onClose();
    } catch {
      setError("상품 등록 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  const field = "input-field mt-1 h-11 min-w-0 px-3 !text-base font-medium tabular-nums text-gray-900";
  const label = "block min-w-0 text-[13px] font-bold text-gray-800";
  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) onClose(); }}
      closeOnEsc={!saving}
      title="빠른 상품 등록"
      description={review ? "2단계 · 상품과 배송 조건을 확인해 주세요." : "1단계 · 상품 정보와 배송 방식을 입력해 주세요."}
      size="md"
      bodyClassName="px-4 sm:px-5"
      footer={
        <>
          {error && <p className="mb-2 break-keep text-[13px] font-semibold text-red-600" role="alert">{error}</p>}
          <div className="flex gap-2">
            {review ? (
              <>
                <Button variant="secondary" size="lg" onClick={() => { setError(""); setReview(null); }} disabled={saving}
                  className="px-3" icon={<ArrowLeft size={15} aria-hidden="true" />}>수정하기</Button>
                <Button size="lg" onClick={submit} loading={saving} className="flex-1 px-2">
                  {review.featured ? "등록하고 바로 소개" : review.liveId ? "등록하고 방송에 추가" : "등록하고 담기"}
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" size="lg" onClick={onClose} className="px-4">취소</Button>
                <Button size="lg" onClick={preview} disabled={uploading} className="flex-1 px-2" iconRight={<ArrowRight size={16} aria-hidden="true" />}>
                  {uploading ? "사진 올리는 중" : "등록 내용 확인"}
                </Button>
              </>
            )}
          </div>
        </>
      }
    >
      <fieldset disabled={saving} className="min-w-0 space-y-4 break-keep text-gray-900" data-testid="quick-live-product">
        {review ? (
          <div data-testid="quick-live-review" className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-brand-50">
                {review.thumbnail ? <ProductImage src={review.thumbnail} alt="" /> : <Package size={30} aria-hidden="true" className="text-brand-600" />}
              </div>
              <div className="min-w-0">
                <h3 ref={reviewTitle} tabIndex={-1} className="text-lg font-extrabold leading-snug outline-none [overflow-wrap:anywhere]">{review.name}</h3>
                <p className="mt-1 text-2xl font-extrabold leading-tight tracking-tight text-brand-700">
                  {formatPrice(review.livePrice ?? review.basePrice)}
                </p>
              </div>
            </div>
            <dl className="space-y-3 rounded-2xl border border-gray-100 p-4 text-sm text-gray-600">
              <div className="flex justify-between gap-2"><dt>판매가</dt><dd className="font-bold text-gray-900">{formatPrice(review.basePrice)}</dd></div>
              {review.livePrice && (
                <div className="flex justify-between gap-2"><dt>이 방송 특가</dt><dd className="font-bold text-brand-700">{formatPrice(review.livePrice)}</dd></div>
              )}
              <div className="flex justify-between gap-2"><dt>재고</dt><dd className="font-bold text-gray-900">{review.stock.toLocaleString("ko-KR")}개</dd></div>
              {review.liveId && isLive && (
                <div className="flex justify-between gap-2"><dt>등록 후</dt><dd className="font-bold text-gray-900">{review.featured ? "바로 소개" : "목록에만 추가"}</dd></div>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-gray-100 pt-3">
                <dt className="flex items-center gap-1.5 font-bold text-brand-700"><Truck size={16} aria-hidden="true" />배송비</dt>
                <dd className="font-extrabold text-brand-900">{describeShipping(review)}</dd>
              </div>
            </dl>
          </div>
        ) : (
          <>
            <label className={label}>
              상품명
              <input className={field} name="name" value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder="예: 블랙 니트 가디건" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className={label}>
                판매가(원)
                <input className={field} name="basePrice" inputMode="numeric" value={price} onChange={e => setPrice(digits(e.target.value))} placeholder="29000" />
              </label>
              <label className={label}>
                이 방송 특가(원)
                <input className={field} name="livePrice" inputMode="numeric" value={livePrice} onChange={e => setLivePrice(digits(e.target.value))} placeholder="선택" />
              </label>
            </div>
            <label className={label}>
              재고(개)
              <input className={field} name="stock" inputMode="numeric" placeholder="판매할 수량을 입력해 주세요" value={stock} onChange={e => setStock(digits(e.target.value))} />
            </label>
            <div className="border-t border-gray-100 pt-4">
              <LiveShippingField value={shipping} onChange={next => { setShippingEdit(next); setError(""); }} />
              {!shippingEdit && (
                <p role="status" className="mt-1.5 text-xs leading-relaxed text-brand-700">
                  {shippingDefaults === undefined ? "기본 배송비를 불러오고 있어요." : shippingDefaults
                    ? "기본 배송 조건을 적용했어요. 여기서 바꾸면 이번 상품에만 적용돼요."
                    : shippingFailed ? "기본 배송비를 불러오지 못했어요. 배송 방식을 직접 골라 주세요." : "이번 상품에 적용할 배송 방식을 선택해 주세요."}
                </p>
              )}
            </div>
            {isLive && (
              <div className="rounded-xl bg-brand-50 p-3">
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="등록 후 노출 방식">
                  {[true, false].map(now => (
                    <button key={String(now)} type="button" aria-pressed={feature === now} onClick={() => setFeature(now)}
                      className="min-h-11 rounded-lg border border-brand-100 bg-white text-[13px] font-bold text-gray-600 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white">
                      {now ? "바로 소개" : "목록에만 추가"}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-brand-900">
                  {feature ? "시청 화면 하단에 새 상품을 바로 띄워요." : "지금 소개 중인 상품을 유지하고 목록에만 보여요."}
                </p>
              </div>
            )}
            <ImageUploader label="사진 (선택)" images={image ? [image] : []} onChange={urls => setImage(urls[0] || "")} onUploadingChange={setUploading} maxImages={1} compact />
            <p className="text-xs text-gray-600">옵션과 상세 설명은 상품 관리에서 추가할 수 있어요.</p>
          </>
        )}
        <p className="flex items-start gap-2 rounded-xl bg-gray-50 p-3 text-xs leading-relaxed text-gray-700">
          <Clock3 size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-600" />
          <span>
            방송에서만 파는 상품이에요. <strong className="text-brand-700">방송 중과 방송이 끝난 뒤 24시간 동안</strong> 구매할 수 있어요.
            계속 팔려면 AI 비서 화면의 [방송 상품 관리]에서 정식 상품으로 바꿔 주세요.
          </span>
        </p>
      </fieldset>
    </Modal>
  );
}
