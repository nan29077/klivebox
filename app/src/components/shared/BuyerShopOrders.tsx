"use client";

/**
 * 구매자가 자기 주문서를 확인하는 화면.
 *
 * 예전에는 구매자가 주문서를 쓴 뒤로 아무것도 볼 수 없었다. 금액이 얼마인지,
 * 결제는 됐는지, 배송은 어디까지 갔는지 모두 셀러가 카톡으로 알려줘야 했다.
 * 이 화면이 그 역할을 대신한다.
 *
 * 셀러샵 마이페이지와 메인 마이페이지 두 곳에서 같은 컴포넌트를 쓴다.
 * (한쪽만 고쳐지는 사고를 막기 위해 화면을 한 벌만 만든다)
 *
 * 셀러 화면과 '같은 데이터'를 읽으므로 별도 동기화가 없다.
 *  - 셀러가 금액을 넣으면 여기에 바로 보인다
 *  - 셀러가 배송중으로 바꾸면 여기 상태도 바뀐다
 *  - 카드 결제 링크는 셀러가 만든 것과 같은 링크다 (한 번만 결제된다)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PartialCancelSummary, { NetAmount } from "@/components/shared/PartialCancelSummary";
import Link from "next/link";
import {
  Loader2, Copy, Check, CreditCard, Landmark, Package, MapPin, Phone,
  User as UserIcon, ReceiptText, Pencil, X, AlertTriangle, Hourglass, Truck, ExternalLink,
} from "lucide-react";
import { Icon } from "@/components/shared/Icon";
import { useAppDialog } from "@/components/shared/AppDialog";
import { ORDER_TYPE, shippingStatusLabel } from "@/lib/shopOrderForm";
import { ORDER_STATUS_CANCELLED, orderStatusOf } from "@/lib/shopOrderFilter";
import { courierLabel, courierTrackUrl } from "@/lib/courier";

export interface BuyerShopOrder {
  id: string;
  title: string;
  orderType: string;
  sellerId: string;
  shopName: string;
  shopSlug: string;
  amount: number | null;
  /** 부분 환불된 누적액 (카드 결제 주문서) */
  partialCancelledAmount?: number | null;
  /** 승인을 기다리는 부분 환불 요청액 */
  pendingPartialCancelAmount?: number | null;
  sellerMemo: string | null;
  paymentStatus: string;
  status: string | null;
  shippingStatus: string;
  /** 택배사 (코드표 코드 또는 셀러가 직접 적은 이름) */
  deliveryCourier?: string | null;
  /** 운송장 번호 */
  deliveryTracking?: string | null;
  /** 발송일 (송장을 처음 넣은 시각) */
  shippedAt?: string | null;
  cancelStatus: string | null;
  payToken: string | null;
  paidAt: string | null;
  pgTid: string | null;
  name: string;
  phone: string;
  address: string;
  depositorName: string | null;
  createdAt: string | null;
  /** 대기 주문서 — 재고 마감 상태로 접수만 된 건 (아직 재고를 잡고 있지 않다) */
  isWaiting?: boolean | null;
}

interface BankInfo {
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
}

const won = (n?: number | null) =>
  n != null && n > 0 ? `${Math.round(n).toLocaleString("ko-KR")}원` : null;

const fmtDate = (d?: string | null) =>
  d
    ? new Date(d).toLocaleString("ko-KR", {
        year: "2-digit", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit",
      })
    : "-";

/** 진행 상태 배지 색 — 셀러 화면과 같은 판정(orderStatusOf)을 쓴다 */
function stageTone(stage: string) {
  switch (stage) {
    case ORDER_STATUS_CANCELLED:
      return "bg-gray-100 text-gray-500";
    case "PAID":
      return "bg-emerald-50 text-emerald-700";
    case "DELIVERED":
      return "bg-sky-50 text-sky-700";
    case "PENDING":
    case "PREPARING":
    case "SHIPPING":
      return "bg-brand-50 text-brand-700";
    default:
      return "bg-gray-100 text-gray-500";
  }
}

export default function BuyerShopOrders({
  sellerId,
  focusId,
  title = "내 주문서",
  emptyHint,
}: {
  /** 있으면 그 셀러샵 주문서만 (셀러샵 마이페이지) */
  sellerId?: string;
  /** 알림에서 넘어온 주문서 — 눈에 띄게 표시한다 */
  focusId?: string;
  title?: string;
  emptyHint?: string;
}) {
  const { appAlert } = useAppDialog();
  const [orders, setOrders] = useState<BuyerShopOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [banks, setBanks] = useState<Record<string, BankInfo | null>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const focusRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = sellerId ? `?sellerId=${encodeURIComponent(sellerId)}` : "";
      const res = await fetch(`/api/my/shop-orders${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "주문서를 불러오지 못했습니다.");
      setOrders(data.orders || []);
      setErr(null);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [sellerId]);

  useEffect(() => { load(); }, [load]);

  // 계좌이체 주문서에 보여줄 입금 계좌 — 셀러별로 한 번만 불러온다
  useEffect(() => {
    const need = [...new Set(
      orders
        .filter((o) => o.orderType !== ORDER_TYPE.CARD && o.cancelStatus !== "COMPLETED")
        .map((o) => o.sellerId),
    )].filter((id) => !(id in banks));
    if (need.length === 0) return;

    let alive = true;
    (async () => {
      const got: Record<string, BankInfo | null> = {};
      for (const id of need) {
        try {
          const r = await fetch(`/api/seller/bank-account?sellerId=${encodeURIComponent(id)}`);
          got[id] = r.ok ? await r.json() : null;
        } catch {
          got[id] = null;
        }
      }
      if (alive) setBanks((p) => ({ ...p, ...got }));
    })();
    return () => { alive = false; };
  }, [orders, banks]);

  // 알림에서 넘어왔으면 그 주문서로 스크롤
  useEffect(() => {
    if (!focusId || loading) return;
    focusRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, loading, orders.length]);

  const copyAccount = async (o: BuyerShopOrder) => {
    const b = banks[o.sellerId];
    if (!b?.bankAccount) return;
    const text = `${b.bankName ?? ""} ${b.bankAccount}`.trim();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedId(o.id);
    setTimeout(() => setCopiedId((c) => (c === o.id ? null : c)), 2000);
  };

  const patchOrder = async (id: string, patch: Record<string, string>) => {
    const res = await fetch(`/api/social-orders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "수정에 실패했습니다.");
    // 서버가 갱신한 title 등도 함께 반영한다 (name 변경 시 buildOrderTitle로 title도 바뀐다).
    // data.order에 없는 필드(sellerId, shopName 등)는 기존 o에서 유지된다.
    setOrders((prev) => prev.map((o) => {
      if (o.id !== id) return o;
      return { ...o, ...(data.order ?? patch) } as BuyerShopOrder;
    }));
  };

  /**
   * 대기 주문서를 일반 주문서로 바꾼다 (재고가 생겼을 때의 "주문 진행").
   * 재고 선점은 서버가 이 시점에 처리하므로, 늦게 누르면 409 로 막힐 수 있다.
   */
  const claimWaiting = async (id: string) => {
    const res = await fetch(`/api/social-orders/${encodeURIComponent(id)}/claim-waiting`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "주문 진행에 실패했습니다.");
    setOrders((prev) =>
      prev.map((o) => (o.id === id ? { ...o, isWaiting: false } : o)),
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-14 text-gray-400">
        <Loader2 size={20} className="animate-spin" />
      </div>
    );
  }

  if (err) {
    return (
      <div className="flex flex-col items-center justify-center py-14 text-center">
        <p className="text-[13px] font-semibold text-red-500">{err}</p>
        <button
          onClick={load}
          className="mt-3 px-4 py-2 rounded-lg bg-gray-900 text-white text-[12px] font-bold"
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-14 text-center">
        <div className="w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center mb-3">
          <Icon name="File" size={24} className="text-brand-300" />
        </div>
        <p className="text-[13px] font-semibold text-gray-500">작성한 주문서가 없습니다</p>
        <p className="text-[11.5px] text-gray-400 mt-1">
          {emptyHint ?? "셀러샵에서 주문서를 작성하면 여기에서 확인하실 수 있습니다"}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {orders.map((o) => (
        <OrderCard
          key={o.id}
          order={o}
          bank={banks[o.sellerId]}
          showShop={!sellerId}
          focused={o.id === focusId}
          innerRef={o.id === focusId ? focusRef : undefined}
          copied={copiedId === o.id}
          onCopy={() => copyAccount(o)}
          onPatch={patchOrder}
          onAlert={appAlert}
          onClaimWaiting={claimWaiting}
        />
      ))}
    </div>
  );
}

/* ───────────────── 주문서 한 건 ───────────────── */

function OrderCard({
  order, bank, showShop, focused, innerRef, copied, onCopy, onPatch, onAlert, onClaimWaiting,
}: {
  order: BuyerShopOrder;
  bank?: BankInfo | null;
  showShop: boolean;
  focused: boolean;
  innerRef?: React.RefObject<HTMLDivElement | null>;
  copied: boolean;
  onCopy: () => void;
  onPatch: (id: string, patch: Record<string, string>) => Promise<void>;
  onAlert: (o: any) => Promise<boolean>;
  onClaimWaiting: (id: string) => Promise<void>;
}) {
  const isCard = order.orderType === ORDER_TYPE.CARD;
  const stage = orderStatusOf(order as any);
  const cancelled = stage === ORDER_STATUS_CANCELLED;
  const paid = order.paymentStatus === "PAID" || order.status === "CONFIRMED";
  const amount = won(order.amount);
  // 재고 마감으로 대기 접수만 된 건 — 재고가 생기면 여기서 주문을 진행한다.
  const waiting = order.isWaiting === true && !paid && !cancelled;
  const [claiming, setClaiming] = useState(false);
  // 택배 송장 — 셀러 화면과 같은 판정: 결제 후 배송중·배송 완료 단계이면서 송장이 있을 때만 보여 준다
  const tracking = String(order.deliveryTracking ?? "").trim();
  const showTracking = Boolean(tracking) && (stage === "SHIPPING" || stage === "DELIVERED");
  const trackUrl = showTracking ? courierTrackUrl(order.deliveryCourier, tracking) : null;

  const claim = async () => {
    if (claiming) return;
    setClaiming(true);
    try {
      await onClaimWaiting(order.id);
      await onAlert({
        type: "success",
        title: "주문이 접수됐습니다",
        message: "재고를 확보했습니다. 셀러 안내에 따라 결제를 진행해 주세요.",
      });
    } catch (e: any) {
      await onAlert({
        type: "warning",
        title: "주문을 진행할 수 없습니다",
        message: e?.message || "잠시 후 다시 시도해 주세요.",
      });
    } finally {
      setClaiming(false);
    }
  };

  // 배송 정보 수정 — 결제(입금 확인) 전에만 열어 둔다.
  // 확정 뒤에는 셀러가 이미 발송 준비를 시작했을 수 있어 임의로 바꾸면 안 된다.
  const canEditAddress = !paid && !cancelled;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(order.name || "");
  const [phone, setPhone] = useState(order.phone || "");
  const [address, setAddress] = useState(order.address || "");
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setName(order.name || "");
    setPhone(order.phone || "");
    setAddress(order.address || "");
    setEditing(true);
  };

  const save = async () => {
    if (saving) return;
    if (!name.trim() || !phone.trim() || !address.trim()) {
      await onAlert({ type: "warning", title: "빠진 항목이 있습니다", message: "이름·연락처·배송지를 모두 입력해 주세요." });
      return;
    }
    setSaving(true);
    try {
      await onPatch(order.id, { name: name.trim(), phone: phone.trim(), address: address.trim() });
      setEditing(false);
      await onAlert({ type: "success", title: "배송 정보가 수정되었습니다", message: "셀러에게도 바로 반영됩니다.", confirmText: "확인" });
    } catch (e: any) {
      await onAlert({ type: "warning", title: "수정하지 못했습니다", message: e.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={innerRef}
      className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-colors ${
        focused ? "border-brand-400 ring-2 ring-brand-200" : "border-gray-100"
      }`}
    >
      {/* 헤더 */}
      <div className="flex items-start justify-between gap-2 px-4 py-3 bg-gray-50/70 border-b border-gray-100">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            {isCard ? (
              <CreditCard size={13} className="text-brand-500 shrink-0" />
            ) : (
              <Landmark size={13} className="text-brand-500 shrink-0" />
            )}
            <span className="text-[10.5px] font-bold text-brand-600">
              {isCard ? "카드결제 주문서" : "계좌이체 주문서"}
            </span>
          </div>
          <p className="text-[13.5px] font-bold text-gray-900 truncate">{order.title}</p>
          {showShop && order.shopName && (
            <p className="text-[11.5px] text-gray-500 mt-0.5 truncate">
              {order.shopSlug ? (
                <Link href={`/shop/${order.shopSlug}`} className="hover:underline">
                  {order.shopName}
                </Link>
              ) : (
                order.shopName
              )}
            </p>
          )}
        </div>
        <div className="text-right shrink-0">
          <span className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold ${stageTone(stage)}`}>
            {cancelled
              ? "취소됨"
              : waiting
                ? "품절주문대기"
                : shippingStatusLabel(stage, isCard)}
          </span>
          <p className="text-[10.5px] text-gray-400 mt-1">{fmtDate(order.createdAt)}</p>
        </div>
      </div>

      <div className="px-4 py-3.5 space-y-3">
        {/* 금액 */}
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-bold text-gray-500">
            {isCard ? "결제 금액" : "입금 금액"}
          </span>
          {amount ? (
            <span className="text-[17px] font-extrabold text-brand-700 tabular-nums">
              {/* 부분 환불된 건은 최종 결제금액을 크게, 원래 금액은 줄 그어 보여 준다 */}
              <NetAmount
                source={{ amount: order.amount, partialCancelledAmount: order.partialCancelledAmount }}
              >
                {amount}
              </NetAmount>
            </span>
          ) : (
            <span className="text-[12px] text-gray-400">셀러가 확정하면 안내드립니다</span>
          )}
        </div>

        {/* 셀러 메모 */}
        {order.sellerMemo && (
          <div className="rounded-xl bg-brand-50/70 border border-brand-100 px-3 py-2.5">
            <p className="text-[11px] font-bold text-brand-700 mb-1">셀러 메모</p>
            <p className="text-[12.5px] text-gray-700 leading-relaxed whitespace-pre-line">
              {order.sellerMemo}
            </p>
          </div>
        )}

        {/* 계좌이체 — 입금 계좌 + 복사 */}
        {!isCard && !cancelled && !paid && (
          <div className="rounded-xl border border-brand-200 bg-brand-50 overflow-hidden">
            <div className="px-3.5 py-2 bg-brand-100 border-b border-brand-200">
              <p className="text-[11.5px] font-bold text-brand-800">입금 계좌</p>
            </div>
            <div className="px-3.5 py-3">
              {bank?.bankAccount ? (
                <>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-gray-900 break-all">
                        {bank.bankName} {bank.bankAccount}
                      </p>
                      <p className="text-[11.5px] text-gray-500 mt-0.5">
                        예금주 {bank.bankHolder || "-"}
                      </p>
                    </div>
                    <button
                      onClick={onCopy}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-[12px] font-bold transition-colors"
                    >
                      {copied ? <Check size={13} /> : <Copy size={13} />}
                      {copied ? "복사됨" : "복사"}
                    </button>
                  </div>
                  <p className="text-[11px] text-brand-700/80 mt-2.5 leading-relaxed">
                    {amount
                      ? `입금자명을 '${order.depositorName || order.name}' 으로 해주시면 확인이 빠릅니다.`
                      : "셀러가 금액을 확정하면 알림으로 알려드립니다."}
                  </p>
                </>
              ) : (
                <p className="text-[12.5px] text-gray-500">
                  셀러가 아직 입금 계좌를 등록하지 않았습니다. 셀러에게 문의해 주세요.
                </p>
              )}
            </div>
          </div>
        )}

        {/* 대기 주문서 — 재고가 생기면 여기서 주문을 진행한다 */}
        {waiting && (
          <div className="rounded-xl border border-brand-300 bg-brand-50 px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-brand-800">
              <Hourglass size={14} strokeWidth={2} /> 재고 대기 중
            </p>
            <p className="text-[11.5px] text-brand-700/90 mt-1 leading-relaxed">
              선택하신 상품의 재고가 마감되어 대기 신청된 주문서입니다. 재고가 생기면
              알림으로 알려드리며, 아래 버튼으로 주문을 진행하실 수 있습니다.
            </p>
            <button
              type="button"
              onClick={claim}
              disabled={claiming}
              className="w-full mt-2.5 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-60 text-white text-[13px] font-bold transition-colors"
            >
              {claiming ? <Loader2 size={14} className="animate-spin" /> : <Package size={14} />}
              주문 진행
            </button>
          </div>
        )}

        {/* 카드 결제 — 셀러가 만든 것과 같은 결제창으로 간다 */}
        {isCard && !cancelled && !paid && !waiting && (
          <div>
            {order.payToken && order.amount && order.amount > 0 ? (
              <>
                <Link
                  href={`/pay/form/${order.payToken}`}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[14px] font-bold shadow-sm shadow-brand-200 transition-colors"
                >
                  <CreditCard size={16} /> 결제하기
                </Link>
                <p className="text-[11px] text-gray-400 mt-2 text-center leading-relaxed">
                  셀러가 보내드린 링크가 열리지 않으면 이 버튼으로 결제해 주세요.
                </p>
              </>
            ) : (
              <div className="rounded-xl bg-gray-50 border border-gray-100 px-3.5 py-3 text-center">
                <p className="text-[12.5px] text-gray-500">
                  셀러가 금액을 확정하면 결제하실 수 있습니다.
                </p>
              </div>
            )}
          </div>
        )}

        {/* 결제 완료 영수증 */}
        {paid && !cancelled && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-3">
            <p className="text-[11.5px] font-bold text-emerald-800 mb-1.5 flex items-center gap-1">
              <ReceiptText size={13} /> {isCard ? "결제 완료" : "입금 확인 완료"}
            </p>
            <dl className="space-y-1">
              <Row label={isCard ? "결제 금액" : "입금 금액"} value={amount || "-"} strong />
              <Row label={isCard ? "결제 일시" : "확인 일시"} value={fmtDate(order.paidAt)} />
              {isCard && order.pgTid && <Row label="승인 번호" value={order.pgTid} />}
            </dl>
            {/* 부분 환불 — "결제 얼마 중 얼마 환불 · 최종 결제금액 얼마" */}
            {isCard && (
              <PartialCancelSummary
                tone="buyer"
                className="mt-2.5 !bg-white"
                source={{
                  amount: order.amount,
                  partialCancelledAmount: order.partialCancelledAmount,
                  pendingAmount: order.pendingPartialCancelAmount,
                }}
              />
            )}
            {isCard && (order.partialCancelledAmount ?? 0) > 0 && (
              <p className="mt-1.5 text-[11px] leading-relaxed text-gray-500">
                환불금은 결제하신 카드로 돌아갑니다. 카드사 사정에 따라 3~7영업일 정도 걸릴 수 있어요.
              </p>
            )}
          </div>
        )}

        {/* 택배 송장 — 배송조회는 택배사 공식 페이지로 연결한다 (코드표에 없는 택배사는 번호만) */}
        {showTracking && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-3.5 py-3">
            <p className="text-[11.5px] font-bold text-sky-800 mb-1 flex items-center gap-1">
              <Truck size={13} /> 택배 송장
            </p>
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 text-[12.5px] text-gray-700 break-all">
                {courierLabel(order.deliveryCourier) || "택배"} ·{" "}
                <span className="font-bold tabular-nums select-all">{tracking}</span>
              </p>
              {trackUrl && (
                <a
                  href={trackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-full bg-sky-600 hover:bg-sky-700 text-white text-[12px] font-bold transition-colors"
                >
                  <ExternalLink size={12} /> 배송조회
                </a>
              )}
            </div>
            {order.shippedAt && (
              <p className="text-[11px] text-sky-700/80 mt-1.5">발송일 {fmtDate(order.shippedAt)}</p>
            )}
          </div>
        )}

        {cancelled && (
          <div className="rounded-xl bg-gray-50 border border-gray-200 px-3.5 py-3 flex items-start gap-1.5">
            <AlertTriangle size={13} className="text-gray-400 mt-0.5 shrink-0" />
            <p className="text-[12px] text-gray-500 leading-relaxed">
              취소된 주문서입니다. 궁금한 점은 셀러에게 문의해 주세요.
            </p>
          </div>
        )}

        {/* 배송 정보 */}
        <div className="pt-3 border-t border-gray-100">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[12px] font-bold text-gray-500">배송 정보</p>
            {canEditAddress && !editing && (
              <button
                onClick={startEdit}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gray-50 hover:bg-brand-50 border border-gray-200 text-gray-600 text-[11.5px] font-semibold transition-colors"
              >
                <Pencil size={11} /> 수정
              </button>
            )}
          </div>

          {editing ? (
            <div className="space-y-2">
              <EditField label="이름" value={name} onChange={setName} />
              <EditField label="연락처" value={phone} onChange={setPhone} />
              <EditField label="배송지" value={address} onChange={setAddress} />
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  onClick={save}
                  disabled={saving}
                  className="flex-1 h-10 rounded-xl bg-gray-900 hover:bg-gray-800 disabled:opacity-60 text-white text-[13px] font-bold transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                  저장
                </button>
                <button
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  className="px-4 h-10 rounded-xl bg-white border border-gray-200 text-gray-500 text-[13px] font-bold hover:bg-gray-50 transition-colors"
                >
                  취소
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <InfoLine icon={UserIcon} text={order.name} />
              <InfoLine icon={Phone} text={order.phone} />
              <InfoLine icon={MapPin} text={order.address} />
              {!canEditAddress && !cancelled && (
                <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
                  {isCard ? "결제" : "입금 확인"}이 완료되어 배송지를 직접 바꿀 수 없습니다.
                  변경이 필요하시면 셀러에게 문의해 주세요.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-[11.5px] text-emerald-700/80">{label}</dt>
      <dd className={`text-[12px] tabular-nums ${strong ? "font-bold text-emerald-900" : "text-emerald-800"}`}>
        {value}
      </dd>
    </div>
  );
}

function InfoLine({ icon: I, text }: { icon: any; text: string }) {
  return (
    <p className="text-[12.5px] text-gray-600 flex items-start gap-1.5">
      <I size={12} className="text-gray-400 shrink-0 mt-0.5" />
      <span className="break-words">{text}</span>
    </p>
  );
}

function EditField({
  label, value, onChange,
}: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold text-gray-400">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 w-full h-10 px-3 rounded-lg border border-gray-200 text-[13px] focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
      />
    </label>
  );
}
