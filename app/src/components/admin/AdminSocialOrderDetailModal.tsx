"use client";

import { useEffect, useState } from "react";
import { Loader2, X, Package, Receipt, User, CreditCard, Truck, RotateCcw, Info } from "lucide-react";
import { cancelStatusLabel } from "@/lib/socialOrderCancel";
import { shippingStatusLabel, MO_ORDER_LABEL } from "@/lib/shopOrderForm";
import { courierLabel } from "@/lib/courier";

interface QuickItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
  shippingFee: number;
  shipSeparately: boolean;
  options: { name: string; label: string; addPrice: number }[];
}

interface PartialCancel {
  id: string;
  amount: number;
  reason: string;
  status: string;
  rejectReason: string | null;
  requestedBy: string | null;
  processedBy: string | null;
  createdAt: string | null;
  processedAt: string | null;
}

interface Detail {
  id: string;
  title: string;
  orderType: string;
  orderChannel: string;
  shopName: string;
  sellerName: string;
  liveTitle: string | null;
  liveStartedAt: string | null;
  quickItems: QuickItem[];
  productNameText: string | null;
  legacyProduct: { name: string; basePrice: number } | null;
  quantity: number | null;
  amount: number | null;
  productAmount: number | null;
  shippingFee: number | null;
  shippingAdjust: number | null;
  paymentAmount: number | null;
  partialCancelledAmount: number;
  cancelAmount: number | null;
  settlementRateSnapshot: number | null;
  buyerName: string;
  phone: string;
  address: string;
  depositorName: string | null;
  snsPlatform: string | null;
  snsHandle: string | null;
  snsNickname: string | null;
  buyerAccount: { name: string; email: string } | null;
  sellerMemo: string | null;
  paymentStatus: string;
  payEnabled: boolean;
  pgProvider: string | null;
  pgTid: string | null;
  paymentPgOrderId: string | null;
  installmentMonths: number | null;
  paidAt: string | null;
  shippingStatus: string;
  deliveryCourier: string | null;
  deliveryTracking: string | null;
  shippedAt: string | null;
  cancelStatus: string | null;
  cancelReason: string | null;
  cancelRejectReason: string | null;
  cancelRequestedAt: string | null;
  cancelRequestedBy: string | null;
  cancelApprovedAt: string | null;
  cancelProcessedBy: string | null;
  cancelledAt: string | null;
  partialCancels: PartialCancel[];
  isWaiting: boolean;
  waitingAt: string | null;
  alimtalkSentAt: string | null;
  alimtalkSentCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

const won = (n: number | null | undefined) => (n == null ? "-" : `${Math.round(n).toLocaleString("ko-KR")}원`);
const fmt = (d: string | null) =>
  d
    ? new Date(d).toLocaleString("ko-KR", {
        year: "2-digit",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

const PARTIAL_STATUS: Record<string, string> = {
  REQUESTED: "요청",
  PROCESSING: "처리 중",
  APPROVED: "승인",
  REJECTED: "반려",
  WITHDRAWN: "철회",
};

export default function AdminSocialOrderDetailModal({
  orderId,
  onClose,
}: {
  orderId: string | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    setData(null);
    setError(null);
    fetch(`/api/admin/social-orders/${encodeURIComponent(orderId)}`, { cache: "no-store" })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) setError(j?.error || "주문서를 불러오지 못했습니다.");
        else setData(j.order);
      })
      .catch(() => alive && setError("주문서를 불러오지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [orderId, onClose]);

  if (!orderId) return null;
  const isCard = data?.orderType === "CARD";

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start gap-2 px-5 py-4 border-b border-gray-100 bg-white">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-extrabold text-gray-900 break-words">{data?.title || "주문서 상세"}</p>
            {data && (
              <p className="text-[11.5px] text-gray-500 mt-0.5 break-words">
                {data.shopName || data.sellerName}
                {data.shopName && data.sellerName ? ` · ${data.sellerName}` : ""}
                {" · "}
                {isCard ? "카드 결제" : "계좌 입금"}
                {data.orderChannel === "MO" ? ` · ${MO_ORDER_LABEL}` : ""}
              </p>
            )}
          </div>
          <button onClick={onClose} className="p-1.5 -m-1 rounded-lg hover:bg-gray-100 text-gray-500" aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        {!data && !error && (
          <div className="flex items-center justify-center py-16 text-gray-400">
            <Loader2 size={22} className="animate-spin" />
          </div>
        )}
        {error && <p className="py-16 text-center text-sm text-red-500">{error}</p>}

        {data && (
          <div className="p-5 space-y-4">
            {/* 주문 상품 */}
            <Section icon={<Package size={14} />} title="주문 상품">
              {data.quickItems.length > 0 ? (
                <ul className="divide-y divide-gray-100">
                  {data.quickItems.map((it, i) => (
                    <li key={`${it.id}-${i}`} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-gray-900 break-words">{it.name}</p>
                        {it.options.map((o, oi) => (
                          <p key={oi} className="text-[11.5px] text-violet-600 font-semibold mt-0.5">
                            {o.name ? `${o.name}: ` : ""}
                            {o.label}
                            {o.addPrice > 0 ? ` (+${won(o.addPrice)})` : ""}
                          </p>
                        ))}
                        <p className="text-[11.5px] text-gray-500 mt-0.5 tabular-nums">
                          {won(it.price)} × {it.quantity}개
                          {it.shippingFee > 0 ? ` · 배송비 ${won(it.shippingFee)}` : ""}
                          {it.shipSeparately ? " · 따로 보냄" : ""}
                        </p>
                      </div>
                      <span className="shrink-0 text-[13px] font-bold text-gray-800 tabular-nums">{won(it.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
              ) : data.productNameText ? (
                <div>
                  <p className="text-[13px] text-gray-900 whitespace-pre-wrap break-words">{data.productNameText}</p>
                  <p className="text-[11px] text-gray-400 mt-1">구매자가 직접 적은 상품명입니다.</p>
                </div>
              ) : data.legacyProduct ? (
                <p className="text-[13px] text-gray-900">
                  {data.legacyProduct.name}
                  {data.quantity ? <span className="text-gray-500"> × {data.quantity}개</span> : null}
                </p>
              ) : (
                <p className="text-[12.5px] text-gray-400">상품 정보가 기록되지 않은 주문서입니다.</p>
              )}
              {data.liveTitle && (
                <p className="mt-2 text-[11.5px] text-gray-500">
                  주문 당시 방송: <b className="text-gray-700">{data.liveTitle}</b>
                </p>
              )}
            </Section>

            {/* 금액 */}
            <Section icon={<Receipt size={14} />} title="금액">
              {data.productAmount != null && <Line label="상품금액" value={won(data.productAmount)} />}
              {data.shippingFee != null && data.shippingFee > 0 && <Line label="배송비" value={won(data.shippingFee)} />}
              {data.shippingAdjust != null && data.shippingAdjust > 0 && (
                <Line label="이전 주문 배송비 조정" value={`-${won(data.shippingAdjust)}`} tone="green" />
              )}
              <Line label="청구 총액" value={won(data.amount)} strong />
              {data.payEnabled && data.paymentAmount != null && data.paymentAmount !== data.amount && (
                <Line label="결제창 청구액" value={won(data.paymentAmount)} />
              )}
              {data.partialCancelledAmount > 0 && (
                <>
                  <Line label="부분취소 누적" value={`-${won(data.partialCancelledAmount)}`} tone="red" />
                  <Line label="실결제" value={won((data.amount ?? 0) - data.partialCancelledAmount)} strong />
                </>
              )}
              {data.cancelAmount != null && data.cancelStatus === "COMPLETED" && (
                <Line label="전체취소 금액" value={won(data.cancelAmount)} tone="red" />
              )}
              {data.settlementRateSnapshot != null && (
                <Line label="결제 시점 셀러 수수료율" value={`${data.settlementRateSnapshot}%`} />
              )}
            </Section>

            {/* 구매자 */}
            <Section icon={<User size={14} />} title="구매자">
              <Line label="이름" value={data.buyerName} />
              <Line label="연락처" value={data.phone} copy />
              <Line label="주소" value={data.address} copy />
              {data.depositorName && <Line label="입금자명" value={data.depositorName} />}
              {(data.snsPlatform || data.snsHandle || data.snsNickname) && (
                <Line
                  label="SNS"
                  value={[data.snsPlatform, data.snsNickname, data.snsHandle && `@${data.snsHandle.replace(/^@/, "")}`]
                    .filter(Boolean)
                    .join(" · ")}
                />
              )}
              {data.buyerAccount && (
                <Line
                  label="주문 계정"
                  value={[data.buyerAccount.name, data.buyerAccount.email].filter(Boolean).join(" · ")}
                />
              )}
              {data.sellerMemo && (
                <p className="mt-2 text-[12px] text-gray-700 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 whitespace-pre-wrap break-words">
                  <b className="text-gray-400">셀러 메모</b> {data.sellerMemo}
                </p>
              )}
            </Section>

            {/* 결제 */}
            <Section icon={<CreditCard size={14} />} title="결제">
              <Line
                label="상태"
                value={
                  data.paymentStatus === "PAID"
                    ? isCard ? "결제완료" : "입금완료"
                    : data.paymentStatus === "REFUNDED"
                      ? "환불됨"
                      : data.paymentStatus === "CANCELLED"
                        ? "취소됨"
                        : isCard ? "결제 대기" : "입금 대기"
                }
              />
              {data.pgProvider && <Line label="결제 수단" value={data.pgProvider} />}
              {data.installmentMonths != null && (
                <Line label="할부" value={data.installmentMonths === 0 ? "일시불" : `${data.installmentMonths}개월`} />
              )}
              {data.pgTid && <Line label="TID" value={data.pgTid} copy />}
              {data.paymentPgOrderId && <Line label="PG 주문번호" value={data.paymentPgOrderId} copy />}
              <Line label="결제 시각" value={fmt(data.paidAt)} />
            </Section>

            {/* 배송 */}
            {data.paymentStatus === "PAID" && (
              <Section icon={<Truck size={14} />} title="배송">
                <Line label="상태" value={shippingStatusLabel(data.shippingStatus, isCard)} />
                {data.deliveryTracking && (
                  <Line
                    label="송장"
                    value={`${courierLabel(data.deliveryCourier) || "택배"} · ${data.deliveryTracking}`}
                    copy
                  />
                )}
                {data.shippedAt && <Line label="발송일" value={fmt(data.shippedAt)} />}
              </Section>
            )}

            {/* 취소 이력 */}
            {(data.cancelStatus || data.partialCancels.length > 0) && (
              <Section icon={<RotateCcw size={14} />} title="취소 이력">
                {data.cancelStatus && (
                  <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 mb-2 space-y-0.5">
                    <p className="text-[12.5px] font-bold text-gray-800">전체취소 · {cancelStatusLabel(data.cancelStatus)}</p>
                    {data.cancelReason && <p className="text-[12px] text-gray-600 break-words">사유: {data.cancelReason}</p>}
                    {data.cancelRejectReason && (
                      <p className="text-[12px] text-red-600 break-words">반려 사유: {data.cancelRejectReason}</p>
                    )}
                    <p className="text-[11px] text-gray-400">
                      요청 {fmt(data.cancelRequestedAt)}
                      {data.cancelRequestedBy ? ` (${data.cancelRequestedBy})` : ""}
                      {data.cancelApprovedAt ? ` · 처리 ${fmt(data.cancelApprovedAt)}` : ""}
                      {data.cancelProcessedBy ? ` (${data.cancelProcessedBy})` : ""}
                    </p>
                  </div>
                )}
                {data.partialCancels.map((p) => (
                  <div key={p.id} className="rounded-lg border border-blue-100 bg-blue-50/50 px-3 py-2 mb-2 last:mb-0 space-y-0.5">
                    <p className="text-[12.5px] font-bold text-gray-800">
                      부분취소 {won(p.amount)} · {PARTIAL_STATUS[p.status] || p.status}
                    </p>
                    <p className="text-[12px] text-gray-600 break-words">사유: {p.reason}</p>
                    {p.rejectReason && <p className="text-[12px] text-red-600 break-words">반려 사유: {p.rejectReason}</p>}
                    <p className="text-[11px] text-gray-400">
                      요청 {fmt(p.createdAt)}
                      {p.requestedBy ? ` (${p.requestedBy})` : ""}
                      {p.processedAt ? ` · 처리 ${fmt(p.processedAt)}` : ""}
                      {p.processedBy ? ` (${p.processedBy})` : ""}
                    </p>
                  </div>
                ))}
              </Section>
            )}

            {/* 기타 */}
            <Section icon={<Info size={14} />} title="기타">
              <Line label="접수" value={fmt(data.createdAt)} />
              {data.isWaiting && <Line label="품절주문대기" value={fmt(data.waitingAt)} />}
              <Line
                label="주문서 알림톡"
                value={data.alimtalkSentCount > 0 ? `${data.alimtalkSentCount}회 · 마지막 ${fmt(data.alimtalkSentAt)}` : "보내지 않음"}
              />
              <Line label="최근 수정" value={fmt(data.updatedAt)} />
              <Line label="주문서 ID" value={data.id} copy />
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 overflow-hidden">
      <div className="flex items-center gap-1.5 px-3.5 py-2 bg-gray-50 border-b border-gray-200 text-gray-600">
        {icon}
        <p className="text-[12px] font-bold">{title}</p>
      </div>
      <div className="px-3.5 py-2.5">{children}</div>
    </section>
  );
}

function Line({
  label,
  value,
  strong,
  tone,
  copy,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "green" | "red";
  copy?: boolean;
}) {
  const color = tone === "green" ? "text-emerald-600" : tone === "red" ? "text-red-600" : strong ? "text-gray-900" : "text-gray-700";
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <span className="shrink-0 text-[12px] text-gray-400">{label}</span>
      <span
        className={`min-w-0 text-right text-[12.5px] break-all tabular-nums ${color} ${strong ? "font-extrabold" : "font-medium"} ${
          copy ? "select-all" : ""
        }`}
      >
        {value}
      </span>
    </div>
  );
}
