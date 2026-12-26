"use client";

import { orderShippingText } from "@/lib/shipping";
import { Icon } from "@/components/shared/Icon";
import { courierLabel } from "@/lib/courier";
import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

interface GuestOrderItem {
  productName: string;
  variantName: string | null;
  price: number;
  quantity: number;
  totalPrice: number;
}

interface GuestOrder {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  deliveryStatus: string | null;
  deliveryCourier: string | null;
  deliveryTracking: string | null;
  totalAmount: number;
  shippingFee: number;
  discountAmount: number;
  finalAmount: number;
  shippingName: string | null;
  shippingAddress: string | null;
  createdAt: string;
  paidAt: string | null;
  sellerName: string;
  items: GuestOrderItem[];
}

const formatPrice = (n: number) => n.toLocaleString("ko-KR") + "원";

// my/orders 와 동일한 배송 상태 라벨 체계
const DELIVERY_STATUS: Record<string, { label: string; color: string }> = {
  PAYMENT_COMPLETED: { label: "결제 완료", color: "bg-blue-50 text-blue-600" },
  PREPARING: { label: "상품 준비 중", color: "bg-brand-50 text-brand-700" },
  SHIPPED: { label: "발송 완료", color: "bg-indigo-50 text-indigo-600" },
  DELIVERING: { label: "배송 중", color: "bg-purple-50 text-purple-600" },
  DELIVERED: { label: "배송 완료", color: "bg-green-50 text-green-600" },
  CANCELLED: { label: "취소됨", color: "bg-red-50 text-red-500" },
  CANCEL_REQUESTED: { label: "취소 요청", color: "bg-orange-50 text-orange-600" },
  CANCEL_COMPLETED: { label: "취소 완료", color: "bg-red-50 text-red-500" },
};

function statusBadge(order: GuestOrder) {
  if (order.paymentStatus === "PENDING") {
    return { label: "결제 대기", color: "bg-gray-100 text-gray-500" };
  }
  if (order.paymentStatus === "FAILED") {
    return { label: "결제 실패", color: "bg-red-50 text-red-500" };
  }
  if (order.paymentStatus === "REFUNDED") {
    return { label: "환불 완료", color: "bg-red-50 text-red-500" };
  }
  if (order.deliveryStatus && DELIVERY_STATUS[order.deliveryStatus]) {
    return DELIVERY_STATUS[order.deliveryStatus];
  }
  return { label: "결제 완료", color: "bg-blue-50 text-blue-600" };
}

export default function GuestOrderLookupClient() {
  const [orderNumber, setOrderNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<GuestOrder | null>(null);

  const formatPhone = (input: string): string => {
    const digits = input.replace(/\D/g, "").slice(0, 11);
    if (digits.length < 4) return digits;
    if (digits.length < 8) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  };

  const handleLookup = async () => {
    if (!orderNumber.trim() || phone.replace(/\D/g, "").length < 10) {
      setError("주문번호와 연락처를 입력해 주세요.");
      return;
    }
    setLoading(true);
    setError(null);
    setOrder(null);
    try {
      const res = await fetch("/api/guest/orders/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: orderNumber.trim(), phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "주문 조회에 실패했습니다.");
        return;
      }
      setOrder(data.order);
    } catch {
      setError("주문 조회 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  const badge = order ? statusBadge(order) : null;

  return (
    <div className="px-4 py-6">
      <h1 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
        <Icon name="Search" size={18} /> 비회원 주문 조회
      </h1>
      <p className="text-xs text-gray-500 mb-5">
        주문번호와 주문 시 입력한 연락처로 주문·배송 상태를 확인할 수 있습니다.
      </p>

      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
        <div>
          <label className="text-xs text-gray-500 mb-1 block">주문번호</label>
          <input
            type="text"
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && handleLookup()}
            placeholder="예: KB20260824-A1B2C3"
            className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-gray-400"
          />
        </div>
        <div>
          <label className="text-xs text-gray-500 mb-1 block">연락처</label>
          <input
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(e) => setPhone(formatPhone(e.target.value))}
            onKeyDown={(e) => e.key === "Enter" && handleLookup()}
            placeholder="010-0000-0000"
            maxLength={13}
            className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-gray-400"
          />
        </div>
        <button
          onClick={handleLookup}
          disabled={loading}
          className="btn-primary w-full py-3 disabled:opacity-50"
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 size={16} className="animate-spin" /> 조회 중...
            </span>
          ) : (
            "주문 조회"
          )}
        </button>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>

      {order && badge && (
        <div className="mt-4 bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-xs text-gray-400">{order.sellerName}</p>
              <p className="text-sm font-bold text-gray-900">{order.orderNumber}</p>
              <p className="text-[11px] text-gray-400">
                {new Date(order.createdAt).toLocaleDateString("ko-KR")} 주문
              </p>
            </div>
            <span className={`text-[11px] font-semibold px-2 py-1 rounded-full ${badge.color}`}>
              {badge.label}
            </span>
          </div>

          <div className="border-t border-gray-100 pt-3 space-y-2">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-start justify-between text-sm">
                <div className="min-w-0 pr-2">
                  <p className="text-gray-900 truncate">{item.productName}</p>
                  <p className="text-[11px] text-gray-400">
                    {item.variantName ? `${item.variantName} · ` : ""}
                    {formatPrice(item.price)} × {item.quantity}
                  </p>
                </div>
                <span className="font-medium flex-shrink-0">{formatPrice(item.totalPrice)}</span>
              </div>
            ))}
          </div>

          <div className="border-t border-gray-100 mt-3 pt-3 space-y-1.5 text-sm">
            <div className="flex justify-between text-gray-500">
              <span>상품 금액</span>
              <span>{formatPrice(order.totalAmount)}</span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-brand-600">
                <span>할인</span>
                <span>-{formatPrice(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-gray-500">
              <span>배송비</span>
              <span>{orderShippingText(order.shippingFee)}</span>
            </div>
            <div className="flex justify-between font-bold text-gray-900 pt-1">
              <span>총 결제금액</span>
              <span>{formatPrice(order.finalAmount)}</span>
            </div>
          </div>

          {(order.shippingName || order.shippingAddress) && (
            <div className="border-t border-gray-100 mt-3 pt-3">
              <p className="text-xs font-semibold text-gray-700 mb-1">배송 정보</p>
              {order.shippingName && (
                <p className="text-[12px] text-gray-500">{order.shippingName}</p>
              )}
              {order.shippingAddress && (
                <p className="text-[12px] text-gray-500">{order.shippingAddress}</p>
              )}
              {order.deliveryTracking && (
                <p className="text-[12px] text-gray-600 mt-1">
                  {order.deliveryCourier ? `${courierLabel(order.deliveryCourier)} · ` : ""}운송장{" "}
                  {order.deliveryTracking}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-6 text-center">
        <Link href="/" className="text-xs text-gray-400 underline">
          쇼핑 계속하기
        </Link>
      </div>
    </div>
  );
}
