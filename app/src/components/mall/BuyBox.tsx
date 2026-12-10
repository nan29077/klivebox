"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { addToMallCart, setMallBuyNow } from "@/lib/mall/cart";
import { mallBuyGate, useMallViewer } from "./MallViewerContext";
import { memberPrice, won } from "@/lib/mall/format";
import type { MallProductView } from "@/lib/mall/types";

type Pick = { optionLabel: string | null; quantity: number };

export default function BuyBox({
  product: p,
  rate,
}: {
  product: MallProductView;
  rate: number;
}) {
  const router = useRouter();
  const viewer = useMallViewer();
  const hasOptions = p.options.length > 0;
  const [picks, setPicks] = useState<Pick[]>(
    hasOptions ? [] : [{ optionLabel: null, quantity: 1 }],
  );
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    if (!sheet) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheet(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [sheet]);

  const extra = (label: string | null) =>
    p.options.find((o) => o.label === label)?.extraPrice ?? 0;
  const unit = (label: string | null) =>
    memberPrice(p.listPrice + extra(label), rate);
  const total = picks.reduce((s, x) => s + unit(x.optionLabel) * x.quantity, 0);

  const choose = (label: string) => {
    if (!label) return;
    setPicks((cur) =>
      cur.some((c) => c.optionLabel === label)
        ? cur
        : [...cur, { optionLabel: label, quantity: 1 }],
    );
  };
  const setQty = (label: string | null, q: number) =>
    setPicks((cur) =>
      cur.map((c) =>
        c.optionLabel === label
          ? { ...c, quantity: Math.max(1, Math.min(999, q)) }
          : c,
      ),
    );
  const drop = (label: string | null) =>
    setPicks((cur) => cur.filter((c) => c.optionLabel !== label));
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2200);
  };
  const ensure = () => {
    if (p.soldOut) return (flash("품절된 상품이에요."), false);
    // 비로그인·코드 미등록 회원은 담기·구매 불가 → 로그인·코드 등록으로 안내
    if (!viewer.canBuy) {
      const g = mallBuyGate(viewer, "/mall/products/" + p.id);
      setSheet(false);
      flash(g.message);
      setTimeout(() => router.push(g.href), 1400);
      return false;
    }
    if (!picks.length) {
      setSheet(true);
      return (flash("옵션을 선택해 주세요."), false);
    }
    return true;
  };
  const toCart = () => {
    if (!ensure()) return;
    picks.forEach((x) =>
      addToMallCart({
        productId: p.id,
        optionLabel: x.optionLabel,
        quantity: x.quantity,
      }),
    );
    setSheet(false);
    flash("장바구니에 담았어요.");
  };
  const buyNow = () => {
    if (!ensure()) return;
    setMallBuyNow(
      picks.map((x) => ({
        productId: p.id,
        optionLabel: x.optionLabel,
        quantity: x.quantity,
      })),
    );
    router.push("/mall/checkout?now=1");
  };

  const body = (
    <>
      {hasOptions && (
        <select
          value=""
          onChange={(e) => choose(e.target.value)}
          className="h-12 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-800 outline-none focus:border-[#0050c8]"
          aria-label="옵션 선택"
        >
          <option value="">옵션을 선택해 주세요</option>
          {p.options.map((o) => (
            <option key={o.label} value={o.label} disabled={o.soldOut}>
              {o.label}
              {o.extraPrice ? ` (+${o.extraPrice.toLocaleString()}원)` : ""}
              {o.soldOut ? " - 품절" : ""}
            </option>
          ))}
        </select>
      )}
      <div className="mt-3 space-y-2">
        {picks.map((x) => (
          <div
            key={x.optionLabel ?? "_"}
            className="flex items-center gap-3 rounded-xl bg-gray-50 px-3 py-2.5"
          >
            <span className="min-w-0 flex-1 truncate text-sm text-gray-800">
              {x.optionLabel ?? "수량"}
            </span>
            <div className="flex items-center rounded-lg border border-gray-200 bg-white">
              <button
                onClick={() => setQty(x.optionLabel, x.quantity - 1)}
                className="p-1.5 text-gray-600"
                aria-label="수량 빼기"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-8 text-center text-sm font-semibold">
                {x.quantity}
              </span>
              <button
                onClick={() => setQty(x.optionLabel, x.quantity + 1)}
                className="p-1.5 text-gray-600"
                aria-label="수량 더하기"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="w-20 text-right text-sm font-semibold">
              {won(unit(x.optionLabel) * x.quantity)}
            </span>
            {hasOptions && (
              <button
                onClick={() => drop(x.optionLabel)}
                className="text-gray-400"
                aria-label="빼기"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      {picks.length > 0 && (
        <div className="mt-4 flex items-center justify-between">
          <span className="text-sm text-gray-600">총 상품금액</span>
          <span className="text-xl font-bold text-gray-900">{won(total)}</span>
        </div>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          onClick={toCart}
          disabled={p.soldOut}
          className="h-12 rounded-xl border border-[#0050c8] text-sm font-bold text-[#0050c8] disabled:opacity-40"
        >
          장바구니
        </button>
        <button
          onClick={buyNow}
          disabled={p.soldOut}
          className="h-12 rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
        >
          {p.soldOut ? "품절" : "바로 구매"}
        </button>
      </div>
    </>
  );

  return (
    <>
      <div className="mt-6 hidden md:block">{body}</div>
      {/* 모바일: 하단 고정 버튼 + 옵션 시트 */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-100 bg-white p-3 pb-[max(12px,env(safe-area-inset-bottom))] md:hidden">
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setSheet(true)}
            disabled={p.soldOut}
            className="h-12 rounded-xl border border-[#0050c8] text-sm font-bold text-[#0050c8] disabled:opacity-40"
          >
            장바구니
          </button>
          <button
            onClick={() => setSheet(true)}
            disabled={p.soldOut}
            className="h-12 rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
          >
            {p.soldOut ? "품절" : "구매하기"}
          </button>
        </div>
      </div>
      {sheet && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="상품 옵션 선택"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setSheet(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => setSheet(false)}
              className="absolute right-3 top-3 rounded-full p-2 text-gray-600"
              aria-label="옵션 선택 닫기"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mx-auto mb-6 h-1 w-10 rounded-full bg-gray-200" />
            {body}
          </div>
        </div>
      )}
      {toast && (
        <div className="fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4">
          <div className="flex items-center gap-3 rounded-full bg-gray-900/90 px-4 py-2.5 text-sm text-white shadow-lg">
            {toast}
            {toast.includes("장바구니") && (
              <button
                onClick={() => router.push("/mall/cart")}
                className="font-bold text-[#ffd2d7]"
              >
                보러가기
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
