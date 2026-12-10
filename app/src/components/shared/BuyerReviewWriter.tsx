"use client";

// 구매자 주문 상세의 [리뷰 쓰기] (2026-12-08)
// 배송 완료된 주문의 상품마다 한 번 쓸 수 있다. 저장은 /api/reviews, 사진은 /api/upload.
import { useState } from "react";
import Link from "next/link";

type Item = { productId: string; productName: string; reviewed: boolean };

const MIN = 10;
const MAX = 1000;
const MAX_IMAGES = 5;

function ReviewForm({ orderId, item, onDone }: { orderId: string; item: Item; onDone: () => void }) {
  const [rating, setRating] = useState(5);
  const [content, setContent] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    const room = MAX_IMAGES - images.length;
    if (room <= 0) return;
    setUploading(true);
    setErr("");
    try {
      const fd = new FormData();
      Array.from(files).slice(0, room).forEach((f) => fd.append("files", f));
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data?.urls)) throw new Error(data?.error || "사진을 올리지 못했어요.");
      setImages((prev) => [...prev, ...data.urls].slice(0, MAX_IMAGES));
    } catch (e: any) {
      setErr(e?.message || "사진을 올리지 못했어요.");
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    if (busy) return;
    if (content.trim().length < MIN) {
      setErr(`리뷰 내용을 ${MIN}자 이상 적어 주세요.`);
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, productId: item.productId, rating, content, images }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "리뷰를 저장하지 못했어요.");
      onDone();
    } catch (e: any) {
      setErr(e?.message || "리뷰를 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2 rounded-lg bg-gray-50 p-3">
      <div className="flex items-center gap-1" role="radiogroup" aria-label="별점">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n}점`}
            onClick={() => setRating(n)}
            className={`text-xl leading-none ${n <= rating ? "text-yellow-400" : "text-gray-300"}`}
          >
            ★
          </button>
        ))}
        <span className="ml-1 text-xs text-gray-500">{rating}점</span>
      </div>
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value.slice(0, MAX))}
        rows={4}
        placeholder={`상품을 써 보신 느낌을 ${MIN}자 이상 적어 주세요`}
        className="w-full rounded-lg border border-gray-200 bg-white p-2.5 text-sm focus:border-gray-400 focus:outline-none"
      />
      <div className="flex items-center justify-between text-[11px] text-gray-400">
        <span>사진은 {MAX_IMAGES}장까지</span>
        <span>{content.length}/{MAX}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {images.map((src, i) => (
          <div key={src + i} className="relative h-14 w-14 overflow-hidden rounded-lg bg-gray-100">
            <img src={src} alt="" className="h-full w-full object-cover" />
            <button
              type="button"
              onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
              className="absolute right-0.5 top-0.5 rounded-full bg-black/60 px-1 text-[10px] leading-4 text-white"
              aria-label="사진 빼기"
            >
              ✕
            </button>
          </div>
        ))}
        {images.length < MAX_IMAGES && (
          <label className="flex h-14 w-14 cursor-pointer items-center justify-center rounded-lg border border-dashed border-gray-300 text-[11px] text-gray-500">
            {uploading ? "올리는 중" : "+ 사진"}
            <input type="file" accept="image/*" multiple className="hidden" disabled={uploading} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {err && <p className="text-[11px] text-red-500">{err}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={busy || uploading}
        className="w-full rounded-lg bg-gray-900 py-2.5 text-sm font-medium text-white disabled:opacity-50"
      >
        {busy ? "저장 중..." : "리뷰 등록"}
      </button>
    </div>
  );
}

export default function BuyerReviewWriter({ orderId, items }: { orderId: string; items: Item[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  if (items.length === 0) return null;

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4">
      <h2 className="text-sm font-bold text-gray-900">리뷰 쓰기</h2>
      <p className="mt-0.5 text-[11px] text-gray-500">배송이 완료된 상품의 후기를 남겨 주세요. 상품마다 한 번 쓸 수 있어요.</p>
      <div className="mt-3 divide-y divide-gray-50">
        {items.map((it) => {
          const reviewed = it.reviewed || doneIds.includes(it.productId);
          return (
            <div key={it.productId} className="py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 flex-1 truncate text-sm text-gray-800">{it.productName}</p>
                {reviewed ? (
                  <Link href="/my/reviews" className="flex-shrink-0 text-xs text-gray-500 underline">작성 완료</Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setOpenId(openId === it.productId ? null : it.productId)}
                    className="flex-shrink-0 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {openId === it.productId ? "닫기" : "리뷰 쓰기"}
                  </button>
                )}
              </div>
              {!reviewed && openId === it.productId && (
                <ReviewForm
                  orderId={orderId}
                  item={it}
                  onDone={() => {
                    setDoneIds((prev) => [...prev, it.productId]);
                    setOpenId(null);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
