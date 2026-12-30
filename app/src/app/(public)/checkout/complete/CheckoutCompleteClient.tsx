"use client";

import { Icon } from '@/components/shared/Icon';
import { useEffect, useState } from "react";
import { ShippingNoticeText } from "@/components/shared/ShippingNotice";
import Link from "next/link";
import { useAppDialog } from "@/components/shared/AppDialog";
import {Loader2} from 'lucide-react';

interface InitialOrder {
  id: string;
  orderNumber: string;
  finalAmount: number;
  discountAmount: number;
  paymentStatus: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  pgTid: string | null;
}

interface Props {
  initialOrder: InitialOrder;
  initialStatusQuery: string | null;
  initialMsg: string | null;
  /** 나눠 결제한 주문의 배송비 안내 */
  shippingNotice?: string | null;
  // 비회원 주문 — 주문 내역 대신 비회원 주문 조회 안내를 노출한다.
  isGuest?: boolean;
  /** 결제창만 열고 결제하지 않은 주문 — 구매자가 취소하고 다시 주문할 수 있다 */
  canAbort?: boolean;
}

const formatPrice = (n: number) => n.toLocaleString("ko-KR") + "원";

// ONGI 등 비동기 콜백 PG 는 사용자 redirect 가 서버 콜백보다 빨리 도착하므로
// PENDING 상태로 페이지가 열릴 수 있다. 최대 30초 동안 2초 간격으로 폴링.
const POLL_INTERVAL_MS = 2000;
const POLL_MAX_MS = 30000;

export default function CheckoutCompleteClient({
  initialOrder,
  initialStatusQuery,
  initialMsg,
  shippingNotice = null,
  isGuest = false,
  canAbort = false,
}: Props) {
  const { appAlert, appConfirm } = useAppDialog();
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [order, setOrder] = useState(initialOrder);
  const [polling, setPolling] = useState(
    initialStatusQuery !== "fail" && initialOrder.paymentStatus === "PENDING",
  );
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    const startedAt = Date.now();

    const tick = async () => {
      if (stopped) return;
      try {
        const res = await fetch(`/api/orders/${initialOrder.id}/status`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          if (data.paymentStatus && data.paymentStatus !== "PENDING") {
            setOrder((prev) => ({
              ...prev,
              paymentStatus: data.paymentStatus,
              pgTid: data.pgTid ?? prev.pgTid,
            }));
            setPolling(false);
            return;
          }
        }
      } catch {
        // ignore — 다음 tick 에서 재시도
      }

      if (Date.now() - startedAt >= POLL_MAX_MS) {
        setTimedOut(true);
        setPolling(false);
        return;
      }
      setTimeout(tick, POLL_INTERVAL_MS);
    };

    setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      stopped = true;
    };
  }, [polling, initialOrder.id]);

  const abortOrder = async () => {
    if (cancelling || !await appConfirm("이미 입금했거나 결제를 마쳤다면 취소하지 말고 기다려 주세요. 아직 결제하지 않았다면 이 주문을 취소할까요?")) return;
    setCancelling(true);
    try {
      const response = await fetch(`/api/orders/${initialOrder.id}/abort`, { method: "POST" });
      if (response.ok) {
        setPolling(false);
        setTimedOut(false);
        setCancelled(true);
        setOrder((prev) => ({ ...prev, paymentStatus: "FAILED" }));
      } else {
        await appAlert((await response.json().catch(() => ({}))).error || "주문 상태를 확인해 주세요.");
        window.location.reload();
      }
    } catch {
      await appAlert("취소 여부를 확인하지 못했어요. 잠시 후 다시 확인해 주세요.");
    }
    setCancelling(false);
  };

  const isSuccess = order.paymentStatus === "COMPLETED";
  const isPending = polling;

  return (
    <div className="text-center py-16 px-4">
      {isPending ? (
        <>
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gray-50 flex items-center justify-center">
            <Loader2 size={32} strokeWidth={1.5} className="text-gray-500 animate-spin" />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">결제 결과를 확인하고 있습니다</h2>
          <p className="text-sm text-gray-500 mb-1">주문번호: {order.orderNumber}</p>
          <p className="text-xs text-gray-400 mb-4">잠시만 기다려 주세요. 자동으로 갱신됩니다.</p>
        </>
      ) : timedOut && order.paymentStatus === "PENDING" ? (
        <>
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-brand-50 flex items-center justify-center">
            <Loader2 size={32} strokeWidth={1.5} className="text-brand-500" />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">결제 결과 확인이 지연되고 있습니다</h2>
          <p className="text-sm text-gray-500 mb-1">주문번호: {order.orderNumber}</p>
          <p className="text-xs text-gray-500 mb-4">
            결제는 정상 처리되었을 수 있습니다. 잠시 후 주문 내역에서 확인해주세요.
          </p>
        </>
      ) : isSuccess ? (
        <>
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-green-50 flex items-center justify-center">
            <Icon name="Check" size={32} strokeWidth={1.5} className="text-green-500" />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">결제가 완료되었습니다!</h2>
          <p className="text-sm text-gray-500 mb-1">주문번호: {order.orderNumber}</p>
          <p className="text-sm text-gray-700 mb-1">결제금액: {formatPrice(Number(order.finalAmount))}</p>
          {order.pgTid && (
            <p className="text-[11px] text-gray-400 mb-4">거래 ID: {order.pgTid}</p>
          )}
          {Number(order.discountAmount) > 0 && (
            <p className="text-xs text-brand-600 mb-4">
              할인 혜택 {formatPrice(Number(order.discountAmount))}이 적용되었습니다!
            </p>
          )}
          {shippingNotice && <ShippingNoticeText text={shippingNotice} className="mx-auto mb-4 mt-3 max-w-xs" />}
        </>
      ) : (
        <>
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-red-50 flex items-center justify-center">
            <Icon name="Close" size={32} strokeWidth={1.5} className="text-red-500" />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">{cancelled ? "결제를 취소했어요" : "결제에 실패했습니다"}</h2>
          <p className="text-sm text-gray-500 mb-1">주문번호: {order.orderNumber}</p>
          {cancelled ? <p className="text-sm text-gray-600 mb-4">상품을 다시 주문할 수 있어요.</p>
            : initialMsg && <p className="text-xs text-gray-500 mb-4">{initialMsg}</p>}
        </>
      )}

      {canAbort && order.paymentStatus === "PENDING" && (
        <div className="mx-auto mb-4 max-w-xs text-sm text-gray-600">
          <p className="mb-2">{initialMsg || "결제하지 않고 돌아오셨나요?"}</p>
          <button type="button" onClick={abortOrder} disabled={cancelling} data-testid="abort-payment"
            className="min-h-11 w-full rounded-xl border border-gray-300 px-4 font-semibold text-gray-800 disabled:opacity-50">결제 취소하고 다시 주문하기</button>
        </div>
      )}

      {isGuest && (
        <div className="max-w-xs mx-auto mt-4 bg-brand-50 border border-brand-200 rounded-xl p-3 text-left">
          <p className="text-xs font-bold text-brand-800 mb-1">주문번호를 꼭 보관해 주세요</p>
          <p className="text-[11px] text-brand-700 leading-relaxed">
            비회원 주문은 <b>주문번호 + 주문 시 입력한 연락처</b>로 배송 상태를 확인할 수 있습니다.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2 max-w-xs mx-auto mt-4">
        {isGuest ? (
          <Link href="/guest/orders" className="btn-primary w-full py-3 text-center">
            비회원 주문 조회
          </Link>
        ) : (
          <Link href="/my/orders" className="btn-primary w-full py-3 text-center">
            주문 내역 보기
          </Link>
        )}
        <Link href="/" className="btn-outline w-full py-3 text-center">
          쇼핑 계속하기
        </Link>
      </div>
    </div>
  );
}
