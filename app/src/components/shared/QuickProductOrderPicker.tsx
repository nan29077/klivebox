"use client";

import ShippingNotice from "@/components/shared/ShippingNotice";
import { ORDER_TYPE } from "@/lib/shopOrderForm";
import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Minus, Trash2, ShoppingBag } from "lucide-react";
import {
  type QuickProductItem,
  type QuickOrderType,
  type QuickProductOption,
} from "@/lib/quickProduct";
import {
  planBundleShipping,
  type BundledOrder,
  quantityCap,
  freeShippingHint,
  DEFAULT_MAX_QTY,
} from "@/lib/quickProductShipping";

export interface PickableProduct {
  id: string;
  name: string;
  price: number;
  orderType: QuickOrderType;
  /** 재고 관리를 쓰는 상품인가 (false 면 수량 제한 없이 살 수 있다) */
  useStock: boolean;
  /** 남은 수량 — useStock=false 면 null */
  stock: number | null;
  /** 상품 배송비 (0 이면 배송비 없음) */
  shippingFee?: number;
  /** 단독 배송 — 다른 상품과 배송비가 합쳐지지 않는다 */
  shipSeparately?: boolean;
  /** 1인 최대 구매수량 */
  maxQty?: number;
  /** 평생번호 구매링크 번호 — 링크로 들어온 주문서가 미리 담을 상품을 찾는 데 쓴다 */
  linkNo?: number | null;
  /** 상품 옵션 목록 — 없으면 빈 배열 */
  options?: QuickProductOption[];
}

/** 재고가 마감된 상품인가 (재고 관리를 쓰는데 남은 수량이 0) */
export function isSoldOut(p: { useStock?: boolean; stock?: number | null }): boolean {
  return p.useStock === true && (p.stock ?? 0) <= 0;
}

const won = (n: number) => (Number(n) || 0).toLocaleString("ko-KR") + "원";

/**
 * 구매자 주문서 — 셀러가 등록한 간편 상품 고르기 (QUICK 모드 전용).
 *
 *  - 드롭다운에는 전체 공개 상품 + 나에게 지정된 상품만 나온다(서버에서 걸러 준다).
 *  - 같은 상품을 다시 고르면 수량이 올라간다. 담는 개수에는 제한이 없다.
 *  - 합계 금액은 고른 즉시 자동으로 더해진다.
 *
 * 선택 결과는 부모(ShopOrderForm)가 들고 있다가 주문서와 함께 제출한다.
 */
export default function QuickProductOrderPicker({
  sellerId,
  orderType,
  value,
  onChange,
  onProductsLoaded,
  viaMo = false,
  autoOpenOptionProductId = null,
  address = "",
}: {
  /** SellerProfile.id */
  sellerId: string;
  /** 지금 작성 중인 주문서 유형 (ACCOUNT | CARD) */
  orderType: string;
  value: QuickProductItem[];
  onChange: (items: QuickProductItem[]) => void;
  /** 재고 판단(대기 신청 안내)을 위해 부모가 목록을 함께 들고 있게 한다 */
  onProductsLoaded?: (products: PickableProduct[]) => void;
  /** 평생번호 구매링크로 들어온 주문서 — 셀러의 상품등록방식과 무관하게 상품을 받는다 */
  viaMo?: boolean;
  /**
   * 목록이 로드되면 이 상품의 옵션 선택 패널을 자동으로 연다.
   * 구매링크(/o/{셀러}/{번호})로 들어온 옵션 상품은 옵션 없이 미리 담을 수 없으므로
   * (서버가 "모든 옵션을 선택해 주세요"로 거절) 부모가 여기로 넘겨 구매자가 바로 고르게 한다.
   */
  autoOpenOptionProductId?: string | null;
  /** 지금 적은 배송지 — 같은 배송지로 보낸 앞 주문과만 배송비를 묶는다 */
  address?: string;
}) {
  const [products, setProducts] = useState<PickableProduct[]>([]);
  // 셀러가 정한 조건부 무료배송 기준액 (없으면 null)
  const [freeThreshold, setFreeThreshold] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState("");
  // 같은 셀러에게 방금 결제(계좌 주문서는 접수)한 발송 전 주문 — 배송비를 한 번만 받는 계산용
  const [previousOrders, setPreviousOrders] = useState<BundledOrder[]>([]);
  // 옵션이 있는 상품을 고른 경우 — 옵션 선택 완료 후 담기
  const [pendingProductId, setPendingProductId] = useState<string | null>(null);
  // 다중 옵션 선택 상태: { optionIdx: valueIdx }
  const [pendingSelections, setPendingSelections] = useState<Record<number, number>>({});

  useEffect(() => {
    if (!sellerId) return;
    let alive = true;
    setLoading(true);
    setFailed(false);
    fetch(
      `/api/seller/quick-products?sellerId=${encodeURIComponent(sellerId)}&orderType=${encodeURIComponent(orderType)}${viaMo ? "&via=mo" : ""}`,
      { cache: "no-store" },
    )
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load failed"))))
      .then((d) => {
        if (!alive) return;
        const list: PickableProduct[] = Array.isArray(d?.products) ? d.products : [];
        setProducts(list);
        const th = Number(d?.freeShippingThreshold);
        setFreeThreshold(Number.isFinite(th) && th > 0 ? th : null);
        onProductsLoaded?.(list);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // onProductsLoaded 를 넣으면 매 렌더마다 다시 불러오게 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellerId, orderType, viaMo]);

  useEffect(() => {
    // 배송지가 바뀌면 앞 배송지 기준 금액을 보여 주지 않는다
    setPreviousOrders([]);
    if (!sellerId || !address.trim()) return;
    let alive = true;
    const timer = setTimeout(() => {
      fetch("/api/buyer/discount-info", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId, address, account: orderType === ORDER_TYPE.ACCOUNT }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive) setPreviousOrders(Array.isArray(d?.shippingBundle) ? d.shippingBundle : []);
        })
        .catch(() => {});
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [sellerId, orderType, address]);

  // 구매링크로 들어온 옵션 상품 — 목록이 오면 옵션 선택 패널을 바로 열어 준다.
  // 구매자가 '취소'로 닫으면 다시 열지 않는다(의존성이 바뀌지 않으므로 한 번만 연다).
  useEffect(() => {
    if (!autoOpenOptionProductId || loading || failed) return;
    const p = products.find((x) => x.id === autoOpenOptionProductId);
    if (!p || !p.options || p.options.length === 0) return;
    setPendingProductId(p.id);
    setPendingSelections({});
    setPicked(p.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenOptionProductId, products, loading, failed]);

  // 주문서 유형을 바꿔 목록이 달라지면, 더 이상 고를 수 없는 상품은 선택에서 빼 준다.
  useEffect(() => {
    if (loading || failed || products.length === 0) return;
    const allowed = new Set(products.map((p) => p.id));
    const next = value.filter((it) => allowed.has(it.id));
    if (next.length !== value.length) onChange(next);
    // value/onChange 를 의존성에 넣으면 매 렌더마다 돌아 무한 루프가 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, loading, failed]);

  /**
   * 배송비까지 포함한 금액 계산.
   * ★ 서버(social-orders)와 같은 planBundleShipping 을 쓴다.
   *   화면에 보인 금액과 실제 청구 금액이 어긋나면 안 되기 때문이다.
   * 고른 상품에 배송비 정보가 없으면(옛 응답) 상품 목록에서 다시 채워 넣는다.
   */
  const plan = useMemo(() => {
    const withFee = value.map((it) => {
      const p = products.find((x) => x.id === it.id);
      return {
        price: it.price,
        quantity: it.quantity,
        shippingFee: it.shippingFee ?? p?.shippingFee ?? 0,
        shipSeparately: it.shipSeparately ?? p?.shipSeparately ?? false,
      };
    });
    return planBundleShipping(withFee, previousOrders, { freeShippingThreshold: freeThreshold });
  }, [value, products, freeThreshold, previousOrders]);

  // 고른 상품이 하나도 없으면 무료배송 안내를 띄우지 않는다(아직 담지도 않았다).
  const hint = value.length > 0 ? freeShippingHint(plan) : null;

  /**
   * 담을 수 있는 최대 수량.
   * 셀러가 정한 1인 최대 구매수량(기본 1)과 남은 재고 중 작은 쪽이다.
   * 품절이어도 1 은 담긴다 — 대기 신청 대상이기 때문이다.
   * 실제 초과 판매 차단은 서버의 조건부 재고 차감이 담당하고, 여기서는 안내만 한다.
   */
  const maxQtyOf = (p: PickableProduct | undefined) =>
    quantityCap(
      p ? { maxQty: p.maxQty ?? DEFAULT_MAX_QTY, useStock: p.useStock, stock: p.stock } : null,
    );

  // 1인 최대 구매수량 안내 — 옵션을 합쳐 상한에 닿았을 때 왜 더 못 담는지 알려 준다.
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

  /** 셀러가 정한 1인 최대 구매수량 (재고 무관). 서버(social-orders)의 합산 검증과 같은 기준. */
  const perPersonMaxOf = (p: PickableProduct) => quantityCap({ maxQty: p.maxQty ?? DEFAULT_MAX_QTY });

  /** 같은 상품의 다른 행(다른 옵션 조합)에 담긴 수량 합 — 옵션별로 따로 세면 최대수량을 우회하게 된다. */
  const otherRowsQty = (productId: string, excludeIndex: number) =>
    value.reduce((sum, it, i) => (i !== excludeIndex && it.id === productId ? sum + it.quantity : sum), 0);

  /** 상품을 장바구니에 담는다. selectedOptions 가 있으면 추가금 합산을 가격에 반영한다. */
  const addItem = (
    productId: string,
    selectedOptions?: { name: string; label: string; addPrice: number }[],
  ) => {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    const cap = maxQtyOf(p);
    const perPersonMax = perPersonMaxOf(p);
    // 옵션 추가금 합산 반영한 실제 가격
    const effectivePrice = p.price + (selectedOptions?.reduce((sum, o) => sum + o.addPrice, 0) ?? 0);
    // 같은 상품+옵션 조합 찾기 (옵션이 다르면 별도 항목으로 담는다)
    const optKey = (opts?: { name: string; label: string; addPrice: number }[]) =>
      opts?.map((o) => o.name + ':' + o.label).join('|') ?? '';
    const idx = value.findIndex(
      (it) => it.id === p.id && optKey(it.selectedOptions) === optKey(selectedOptions),
    );
    // 이 상품의 다른 옵션 행까지 합쳐서 1인 최대수량을 넘지 않게 한다.
    const roomForThisRow = Math.max(0, perPersonMax - otherRowsQty(p.id, idx));
    if (roomForThisRow <= 0 || (idx >= 0 && value[idx].quantity >= Math.min(cap, roomForThisRow))) {
      setLimitNotice(
        idx >= 0 && value[idx].quantity >= cap && cap < roomForThisRow
          ? `"${p.name}" 상품은 남은 수량이 ${cap}개라 더 담을 수 없어요.`
          : `"${p.name}" 상품은 1인당 최대 ${perPersonMax}개까지 담을 수 있어요. (옵션을 합쳐서 계산)`,
      );
      return;
    }
    setLimitNotice(null);
    if (idx >= 0) {
      const next = [...value];
      next[idx] = {
        ...next[idx],
        quantity: Math.min(next[idx].quantity + 1, cap, roomForThisRow),
      };
      onChange(next);
    } else {
      onChange([
        ...value,
        {
          id: p.id,
          name: p.name,
          price: effectivePrice,
          quantity: 1,
          ...(p.shippingFee && p.shippingFee > 0 ? { shippingFee: p.shippingFee } : {}),
          ...(p.shipSeparately ? { shipSeparately: true } : {}),
          ...(selectedOptions && selectedOptions.length > 0 ? { selectedOptions } : {}),
        },
      ]);
    }
  };

  const add = (productId: string) => {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    if (p.options && p.options.length > 0) {
      // 옵션이 있으면 옵션 선택 화면으로 이동
      setPendingProductId(productId);
      setPendingSelections({});
    } else {
      addItem(productId);
    }
  };

  const confirmOptions = () => {
    if (!pendingProductId) return;
    const p = products.find((x) => x.id === pendingProductId);
    if (!p || !p.options || p.options.length === 0) return;
    // 모든 옵션 그룹에서 값이 선택되어야 한다
    const allSelected = p.options.every((_, oi) => pendingSelections[oi] !== undefined);
    if (!allSelected) return;
    const selectedOptions = p.options.map((opt, oi) => {
      const vi = pendingSelections[oi];
      const val = opt.values[vi];
      return { name: opt.name, label: val.label, addPrice: val.addPrice };
    });
    if (selectedOptions.some((o) => !o.label)) return;
    addItem(pendingProductId, selectedOptions);
    setPendingProductId(null);
    setPendingSelections({});
    setPicked("");
  };

  const setQuantity = (itemIndex: number, quantity: number) => {
    const it = value[itemIndex];
    if (!it) return;
    if (quantity <= 0) {
      onChange(value.filter((_, i) => i !== itemIndex));
      return;
    }
    const p = products.find((x) => x.id === it.id);
    const cap = maxQtyOf(p);
    // 같은 상품의 다른 옵션 행과 합쳐 1인 최대수량 안에서만 늘린다.
    const roomForThisRow = p ? Math.max(1, perPersonMaxOf(p) - otherRowsQty(it.id, itemIndex)) : cap;
    const nextQty = Math.min(quantity, cap, roomForThisRow);
    if (p && quantity > nextQty && quantity > it.quantity) {
      setLimitNotice(`"${p.name}" 상품은 1인당 최대 ${perPersonMaxOf(p)}개까지 담을 수 있어요. (옵션을 합쳐서 계산)`);
    } else {
      setLimitNotice(null);
    }
    onChange(
      value.map((row, i) =>
        i === itemIndex ? { ...row, quantity: nextQty } : row,
      ),
    );
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 h-11 px-3 rounded-xl border border-gray-200 bg-gray-50 text-[12.5px] text-gray-400">
        <Loader2 size={14} className="animate-spin" /> 상품을 불러오는 중입니다
      </div>
    );
  }

  if (failed) {
    return (
      <p className="text-[12.5px] text-gray-400 px-3 py-3 rounded-xl border border-gray-200 bg-gray-50">
        상품 목록을 불러오지 못했습니다. 상품 선택 없이도 주문서를 제출할 수 있습니다.
      </p>
    );
  }

  if (products.length === 0) {
    return (
      <p className="text-[12.5px] text-gray-400 px-3 py-3 rounded-xl border border-gray-200 bg-gray-50">
        선택할 수 있는 상품이 없습니다. 주문서를 먼저 제출하시면 셀러가 안내해 드립니다.
      </p>
    );
  }

  // 현재 옵션 선택 중인 상품 정보
  const pendingProduct = pendingProductId ? products.find((x) => x.id === pendingProductId) : null;

  return (
    <div className="space-y-2.5">
      {/* 상품 고르기 */}
      <select
        value={picked}
        onChange={(e) => {
          const val = e.target.value;
          if (!val) return;
          add(val);
          // 옵션이 없는 상품은 즉시 담히므로 드롭다운을 초기화한다
          const p = products.find((x) => x.id === val);
          if (!p?.options?.length) setPicked("");
          else setPicked(val); // 옵션 선택 중에는 선택된 상품이 표시되게 유지
        }}
        className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
      >
        <option value="">상품을 선택해 주세요</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {won(p.price)}
            {p.options && p.options.length > 0 ? " · 옵션있음" : ""}
            {p.shippingFee && p.shippingFee > 0
              ? ` · 배송비 ${won(p.shippingFee)}${p.shipSeparately ? "(따로 보냄)" : ""}`
              : ""}
            {isSoldOut(p)
              ? " · 품절"
              : p.useStock
                ? ` · 남은 수량 ${(p.stock ?? 0).toLocaleString("ko-KR")}개`
                : ""}
          </option>
        ))}
      </select>

      {/* 옵션 선택 패널 — 옵션이 있는 상품을 선택했을 때 표시 */}
      {pendingProduct && pendingProduct.options && pendingProduct.options.length > 0 && (
        <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 space-y-2">
          <p className="text-[12.5px] font-bold text-violet-800">옵션 선택</p>
          {pendingProduct.options.map((opt, oi) => (
            <div key={oi}>
              <p className="text-[11.5px] text-gray-500 mb-1">{opt.name}</p>
              <select
                value={pendingSelections[oi] !== undefined ? String(pendingSelections[oi]) : ""}
                onChange={(e) => {
                  const vi = e.target.value !== "" ? Number(e.target.value) : undefined;
                  setPendingSelections((prev) => {
                    const next = { ...prev };
                    if (vi !== undefined) next[oi] = vi; else delete next[oi];
                    return next;
                  });
                }}
                className="w-full h-10 px-3 rounded-lg border border-violet-200 bg-white text-[13px] focus:outline-none focus:border-violet-400"
              >
                <option value="">선택해 주세요</option>
                {opt.values.map((v, vi) => (
                  <option key={vi} value={String(vi)} disabled={v.soldOut}>
                    {v.label}
                    {v.addPrice > 0 ? ` (+${won(v.addPrice)})` : ""}
                    {v.soldOut ? " · 품절" : ""}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={confirmOptions}
              disabled={!pendingProduct?.options?.every((_, oi) => pendingSelections[oi] !== undefined)}
              className="flex-1 h-9 rounded-lg bg-violet-500 hover:bg-violet-600 disabled:opacity-40 text-white text-[12.5px] font-bold transition-colors"
            >
              담기
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingProductId(null);
                setPendingSelections({});
                setPicked("");
              }}
              className="px-4 h-9 rounded-lg bg-white border border-gray-200 hover:bg-gray-50 text-gray-500 text-[12.5px] font-bold transition-colors"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {/* 1인 최대수량 안내 (옵션 합산) */}
      {limitNotice && (
        <p className="text-[11.5px] text-rose-600 font-semibold px-1">{limitNotice}</p>
      )}

      {/* 고른 상품 */}
      {value.length === 0 ? (
        <p className="text-[11.5px] text-gray-400">
          여러 개를 담을 수 있습니다. 같은 상품을 다시 고르면 수량이 늘어납니다.
        </p>
      ) : (
        <div className="rounded-xl border border-brand-200 bg-brand-50/50 overflow-hidden">
          {value.map((it, i) => (
            <div
              key={i}
              className={`flex items-center gap-2 px-3 py-2.5 ${i > 0 ? "border-t border-brand-100" : ""}`}
            >
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold text-gray-800 break-words">{it.name}</p>
                {it.selectedOptions && it.selectedOptions.length > 0 && (
                  <p className="text-[11px] text-violet-600 font-semibold mt-0.5">
                    {it.selectedOptions
                      .map((o) => o.name + ': ' + o.label + (o.addPrice > 0 ? ' (+' + won(o.addPrice) + ')' : ''))
                      .join(' · ')}
                  </p>
                )}
                <p className="text-[11.5px] text-brand-700 font-semibold tabular-nums">
                  {won(it.price * it.quantity)}
                </p>
              </div>

              <div className="flex items-center gap-1 flex-none">
                <button
                  type="button"
                  onClick={() => setQuantity(i, it.quantity - 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-brand-200 text-brand-600 flex items-center justify-center hover:bg-brand-50 transition-colors"
                  aria-label="수량 줄이기"
                >
                  <Minus size={12} strokeWidth={2.2} />
                </button>
                <span className="w-7 text-center text-[12.5px] font-bold text-gray-800 tabular-nums">
                  {it.quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity(i, it.quantity + 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-brand-200 text-brand-600 flex items-center justify-center hover:bg-brand-50 transition-colors"
                  aria-label="수량 늘리기"
                >
                  <Plus size={12} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={() => setQuantity(i, 0)}
                  className="w-7 h-7 rounded-lg text-gray-300 hover:text-red-500 flex items-center justify-center transition-colors"
                  aria-label="빼기"
                >
                  <Trash2 size={13} strokeWidth={1.8} />
                </button>
              </div>
            </div>
          ))}

          {/* 합계 — 고른 즉시 자동 합산. 배송비가 있으면 줄을 나눠 보여 준다. */}
          <div className="px-3 py-2.5 bg-brand-100/70 border-t border-brand-200 space-y-1">
            {plan.shippingFee > 0 || plan.freeApplied || plan.alreadyPaid > 0 ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-brand-700">상품금액</span>
                  <span className="text-[12px] font-semibold text-brand-800 tabular-nums">
                    {won(plan.productAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-brand-700">
                    배송비
                    {plan.separateFee > 0 && plan.shippingFee > 0 ? (
                      <span className="ml-1 text-brand-600">(따로 보내는 상품 포함)</span>
                    ) : null}
                  </span>
                  <span className="text-[12px] font-semibold text-brand-800 tabular-nums">
                    {plan.freeApplied && plan.shippingFee === 0 ? "무료" : won(plan.shippingFee)}
                  </span>
                </div>
                {plan.shippingAdjust > 0 ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] text-brand-700">앞서 낸 배송비 빼기</span>
                    <span className="text-[12px] font-semibold text-brand-800 tabular-nums">-{won(plan.shippingAdjust)}</span>
                  </div>
                ) : null}
              </>
            ) : null}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-brand-800">
                <ShoppingBag size={13} strokeWidth={1.8} /> 합계 {value.length}종
              </span>
              <span className="text-[14px] font-extrabold text-brand-800 tabular-nums">
                {won(plan.total)}
              </span>
            </div>
          </div>
        </div>
      )}

      {value.length > 0 ? <ShippingNotice plan={plan} /> : null}

      {/* "3,000원 더 담으면 무료배송" — 기준액이 있고 아직 못 채웠을 때만 */}
      {hint ? (
        <p className="text-[11.5px] font-semibold text-brand-700 leading-relaxed">{hint}</p>
      ) : null}

      <p className="text-[11.5px] text-gray-400 leading-relaxed">
        합계는 참고용입니다. 최종 금액은 셀러가 확인 후 안내해 드립니다.
      </p>
    </div>
  );
}
