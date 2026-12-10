"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, ShoppingBag, X } from "lucide-react";
import { clearMallBuyNow, useMallCart } from "@/lib/mall/cart";
import { mallBuyGate, useMallViewer } from "./MallViewerContext";
import { memberPrice, won } from "@/lib/mall/format";
import type { MallProductView } from "@/lib/mall/types";

export default function CartView({
  rate,
  shippingFee,
  freeOver,
}: {
  rate: number;
  shippingFee: number;
  freeOver: number;
}) {
  const { items, ready, update, remove } = useMallCart();
  const viewer = useMallViewer();
  const router = useRouter();
  const [products, setProducts] = useState<Record<string, MallProductView>>({});
  const [loaded, setLoaded] = useState(false);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const key = (i: { productId: string; optionLabel: string | null }) =>
    `${i.productId}|${i.optionLabel ?? ""}`;
  const idsKey = items
    .map((i) => i.productId)
    .sort()
    .join(",");

  useEffect(() => {
    if (!ready) return;
    if (!idsKey) return setLoaded(true);
    fetch("/api/mall/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: idsKey.split(",") }),
    })
      .then((r) => r.json())
      .then((d) =>
        setProducts(
          Object.fromEntries(
            (d.products ?? []).map((p: MallProductView) => [p.id, p]),
          ),
        ),
      )
      .finally(() => setLoaded(true));
  }, [ready, idsKey]);

  const rows = items.map((i) => {
    const p = products[i.productId];
    const opt = p?.options.find((o) => o.label === i.optionLabel);
    const unavailable =
      !p || p.soldOut || (p.options.length > 0 && (!opt || opt.soldOut));
    const unit = p
      ? memberPrice(p.listPrice + (opt?.extraPrice ?? 0), rate)
      : 0;
    return { ...i, p, unit, unavailable, k: key(i) };
  });
  const selected = rows.filter((r) => !unchecked.has(r.k) && !r.unavailable);
  const itemTotal = selected.reduce((s, r) => s + r.unit * r.quantity, 0);
  const listTotal = selected.reduce(
    (s, r) =>
      s +
      (r.p
        ? (r.p.listPrice +
            (r.p.options.find((o) => o.label === r.optionLabel)?.extraPrice ??
              0)) *
          r.quantity
        : 0),
    0,
  );
  const ship = useMemo(() => {
    if (!selected.length) return 0;
    if (freeOver > 0 && itemTotal >= freeOver) return 0;
    return Math.max(shippingFee, ...selected.map((r) => r.p?.shippingFee ?? 0));
  }, [selected, itemTotal, freeOver, shippingFee]);

  if (!viewer.canBuy) {
    // 비로그인·코드 미등록 회원은 장바구니를 쓸 수 없다
    const g = mallBuyGate(viewer, "/mall/cart");
    return (
      <div className="mall-empty">
        <ShoppingBag aria-hidden="true" />
        <h2>회원 전용 장바구니예요</h2>
        <p>{g.message}</p>
        <Link href={g.href} className="mall-btn">
          {g.cta}
        </Link>
      </div>
    );
  }
  if (!ready || !loaded)
    return (
      <div className="py-24 text-center text-sm text-gray-400">
        불러오는 중…
      </div>
    );
  if (!items.length)
    return (
      <div className="mall-empty">
        <ShoppingBag aria-hidden="true" />
        <h2>아직 장바구니가 비어 있어요</h2>
        <p>매일을 조금 더 좋게 만드는 상품을 만나보세요.</p>
        <Link href="/mall/products" className="mall-btn">
          쇼핑하러 가기
        </Link>
      </div>
    );

  return (
    <div className="md:grid md:grid-cols-[1fr_340px] md:gap-8">
      <div>
        <div className="flex items-center justify-between border-b border-gray-100 pb-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#0050c8]"
              checked={unchecked.size === 0}
              onChange={(e) =>
                setUnchecked(
                  e.target.checked ? new Set() : new Set(rows.map((r) => r.k)),
                )
              }
            />
            전체 선택
          </label>
          <button
            onClick={() =>
              remove(
                rows
                  .filter((r) => !unchecked.has(r.k) || r.unavailable)
                  .map((r) => ({
                    productId: r.productId,
                    optionLabel: r.optionLabel,
                  })),
              )
            }
            className="text-gray-500"
          >
            선택 삭제
          </button>
        </div>
        <ul className="divide-y divide-gray-100">
          {rows.map((r) => (
            <li
              key={r.k}
              className={`flex gap-3 py-4 ${r.unavailable ? "opacity-50" : ""}`}
            >
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#0050c8]"
                disabled={r.unavailable}
                checked={!unchecked.has(r.k) && !r.unavailable}
                onChange={(e) =>
                  setUnchecked((s) => {
                    const n = new Set(s);
                    e.target.checked ? n.delete(r.k) : n.add(r.k);
                    return n;
                  })
                }
                aria-label="선택"
              />
              <Link
                href={`/mall/products/${r.productId}`}
                className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-gray-100"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {r.p?.thumbnail && (
                  <img
                    src={r.p.thumbnail}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-2 text-sm text-gray-900">
                    {r.p?.name ?? "판매가 끝난 상품"}
                  </p>
                  <button
                    onClick={() =>
                      remove([
                        { productId: r.productId, optionLabel: r.optionLabel },
                      ])
                    }
                    className="text-gray-400"
                    aria-label="삭제"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {r.optionLabel && (
                  <p className="mt-0.5 text-xs text-gray-500">
                    옵션: {r.optionLabel}
                  </p>
                )}
                {r.unavailable && (
                  <p className="mt-0.5 text-xs font-semibold text-[#c2185b]">
                    지금은 구매할 수 없어요
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between">
                  <div className="flex items-center rounded-lg border border-gray-200">
                    <button
                      onClick={() =>
                        update(r.productId, r.optionLabel, r.quantity - 1)
                      }
                      className="p-1.5 text-gray-600"
                      aria-label="수량 빼기"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-8 text-center text-sm font-semibold">
                      {r.quantity}
                    </span>
                    <button
                      onClick={() =>
                        update(r.productId, r.optionLabel, r.quantity + 1)
                      }
                      className="p-1.5 text-gray-600"
                      aria-label="수량 더하기"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="text-sm font-bold">
                    {won(r.unit * r.quantity)}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="mt-4 md:mt-0">
        <div className="rounded-2xl bg-gray-50 p-5 md:sticky md:top-32">
          <Row label="상품 정상가" value={won(listTotal)} />
          {listTotal > itemTotal && (
            <Row
              label="회원 할인"
              value={`-${won(listTotal - itemTotal)}`}
              accent
            />
          )}
          <Row label="배송비" value={ship ? won(ship) : "무료"} />
          {freeOver > 0 && ship > 0 && (
            <p className="-mt-1 mb-2 text-right text-[11px] text-gray-500">
              {won(freeOver - itemTotal)} 더 담으면 무료배송
            </p>
          )}
          <div className="mt-3 flex items-center justify-between border-t border-gray-200 pt-3">
            <span className="text-sm font-semibold">결제 예정</span>
            <span className="text-xl font-bold">{won(itemTotal + ship)}</span>
          </div>
          <p className="mt-1 text-[11px] text-gray-500">
            포인트는 다음 단계에서 쓸 수 있어요.
          </p>
          <button
            disabled={!selected.length}
            onClick={() => {
              clearMallBuyNow();
              const pick = selected.map((r) => r.k).join(";");
              router.push(`/mall/checkout?pick=${encodeURIComponent(pick)}`);
            }}
            className="mt-4 h-12 w-full rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
          >
            {selected.length}개 상품 주문하기
          </button>
        </div>
      </aside>
    </div>
  );
}

function Row({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="mb-2 flex items-center justify-between text-sm">
      <span className="text-gray-600">{label}</span>
      <span
        className={accent ? "font-semibold text-[#c2185b]" : "text-gray-900"}
      >
        {value}
      </span>
    </div>
  );
}
