"use client";

import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { paymentMethodLabel } from "@/lib/payment";
import ProductImage from "@/components/shared/ProductImage";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { getOrderStatus } from "@/lib/statusLabels";
import { formatPrice, fmtDate } from "@/lib/format";
import { MALL_NAME } from "@/lib/accountLabels";

// 주문 상태 라벨·색은 주문 관리와 같은 공용 맵(lib/statusLabels)을 쓴다
const formatDate = (d: string | null) => fmtDate(d);

interface FanOrderItem {
  id: string;
  productName: string;
  variantName?: string | null;
  price: number;
  quantity: number;
  totalPrice: number;
  thumbnail?: string | null;
}

interface FanOrder {
  id: string;
  orderNumber: string;
  sellerName: string;
  status: string;
  paymentMethod?: string | null;
  finalAmount: number;
  createdAt: string;
  paidAt?: string | null;
  thumbnail?: string | null;
  items: FanOrderItem[];
  /** LIVE = 라이브·셀러샵(주문서 포함), MALL = 폐쇄몰 */
  channel?: "LIVE" | "MALL";
}

type Summary = { orderCount: number; totalSpent: number; live?: number; mall?: number; liveCount?: number; mallCount?: number };
type Tab = "ALL" | "LIVE" | "MALL";

interface Props {
  userId: string;
  userName: string;
  /** 기본 주문 건수 (버튼에 표시). API 응답 전까지 노출용 */
  orderCount?: number;
  /** 버튼 스타일: 행 우측 작은 버튼 */
  variant?: "button" | "compact";
}

export default function FanPurchaseHistory({ userId, userName, orderCount, variant = "button" }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState<FanOrder[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [tab, setTab] = useState<Tab>("ALL");
  const shown = tab === "ALL" ? orders : orders.filter((o) => (o.channel ?? "LIVE") === tab);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/fans/${userId}/orders`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "구매내역을 불러오지 못했습니다.");
        setOrders([]);
      } else {
        setOrders(data.orders || []);
        setSummary(data.summary || null);
      }
    } catch {
      setError("구매내역을 불러오는 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen(true);
    setTab("ALL");
    load();
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={
          variant === "compact"
            ? "inline-flex items-center gap-1 min-h-[32px] text-[11px] font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 rounded-xl px-2.5 py-1.5"
            : "inline-flex items-center gap-1.5 min-h-[32px] text-[11px] font-medium text-gray-600 bg-gray-50 hover:bg-gray-100 rounded-xl px-2.5 py-1.5"
        }
      >
        <Icon name="Cart" size={12} />
        구매내역{typeof orderCount === "number" ? ` ${orderCount}` : ""}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        closeOnBackdrop
        size="lg"
        title={`${userName} 구매내역`}
        description={
          summary
            ? typeof summary.live === "number"
              ? `라이브 ${formatPrice(summary.live)} · ${MALL_NAME} ${formatPrice(summary.mall ?? 0)} · 합계 ${formatPrice(summary.totalSpent)}`
              : `총 ${summary.orderCount}건 · 누적 결제 ${formatPrice(summary.totalSpent)}`
            : undefined
        }
      >
              {loading ? (
                <LoadingState label="불러오는 중..." />
              ) : error ? (
                <ErrorState card={false} message={error} onRetry={load} />
              ) : (
                <>
                {typeof summary?.live === "number" && (
                  <div className="mb-3 grid grid-cols-3 gap-1.5" role="tablist" aria-label="구매 구분">
                    {([
                      ["ALL", "합계", summary.totalSpent, summary.orderCount],
                      ["LIVE", "라이브 구매", summary.live ?? 0, summary.liveCount ?? 0],
                      ["MALL", `${MALL_NAME} 구매`, summary.mall ?? 0, summary.mallCount ?? 0],
                    ] as [Tab, string, number, number][]).map(([k, label, amt, cnt]) => (
                      <button
                        key={k}
                        type="button"
                        role="tab"
                        aria-selected={tab === k}
                        onClick={() => setTab(k)}
                        className={`rounded-xl border px-2 py-2 text-left transition-colors ${tab === k ? "border-brand-400 bg-brand-50" : "border-gray-100 bg-white hover:bg-gray-50"}`}
                      >
                        <span className="block text-[11px] font-semibold text-gray-500">{label} {cnt}건</span>
                        <span className="block text-sm font-bold text-gray-900">{formatPrice(amt)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {shown.length === 0 ? (
                <EmptyState card={false} icon={<Icon name="Cart" size={32} />} title="구매내역이 없어요" />
              ) : (
                <div className="space-y-2.5">
                  {shown.map((o) => {
                    return (
                      <div key={o.id} className="border border-gray-100 rounded-xl p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <StatusBadge {...getOrderStatus(o.status)} />
                            <span className="text-[11px] text-gray-400">{formatDate(o.paidAt || o.createdAt)}</span>
                          </div>
                          <span className="text-[11px] text-gray-300">{o.orderNumber}</span>
                        </div>
                        <div className="flex gap-3">
                          <div className="w-12 h-12 rounded-lg bg-gray-50 overflow-hidden flex-shrink-0">
                            <ProductImage src={o.thumbnail} alt="주문 상품" width={48} height={48} />
                          </div>
                          <div className="flex-1 min-w-0">
                            {o.items.map((it) => (
                              <div key={it.id} className="flex justify-between gap-2 text-xs py-0.5">
                                <span className="text-gray-700 truncate">
                                  {it.productName}
                                  {it.variantName && (
                                    <span className="text-gray-400"> · {it.variantName}</span>
                                  )}
                                  <span className="text-gray-400"> ×{it.quantity}</span>
                                </span>
                                <span className="text-gray-500 flex-shrink-0">{formatPrice(it.totalPrice)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex justify-between items-center mt-2 pt-2 border-t border-gray-50">
                          <span className="text-[11px] text-gray-400">
                            {o.channel === "MALL" ? `${MALL_NAME} 구매` : "라이브 구매"} · {paymentMethodLabel(o.paymentMethod)} · {o.sellerName}
                          </span>
                          <span className="text-sm font-bold text-gray-900">{formatPrice(o.finalAmount)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
                </>
              )}
      </Modal>
    </>
  );
}
