"use client";

import type React from "react";
import { Hourglass, ReceiptText } from "lucide-react";
import {
  summarizePartialCancel,
  type PartialCancelSource,
} from "@/lib/partialCancelDisplay";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/**
 * 부분취소 요약 — "얼마 결제했고, 얼마 취소됐고, 얼마 남았는지"
 *
 * 관리자·셀러·구매자 화면이 모두 이 컴포넌트를 쓴다. 따로 그리면 숫자가 어긋난다.
 * 부분취소가 한 번도 없으면 아무것도 그리지 않는다(기존 화면과 똑같이 보인다).
 *
 *   tone="admin"  : 승인 판단에 필요한 '승인 시 남는 금액' 까지 보여 준다
 *   tone="seller" : 셀러가 자기 매출을 확인하는 용도
 *   tone="buyer"  : 구매자가 환불받은 금액을 확인하는 용도 (말투를 구매자 쪽으로)
 */
export default function PartialCancelSummary({
  source,
  tone = "seller",
  reason,
  className = "",
}: {
  source: PartialCancelSource;
  tone?: "admin" | "seller" | "buyer";
  /** 대기 중인 요청의 사유 (있으면 함께 보여 준다) */
  reason?: string | null;
  className?: string;
}) {
  const s = summarizePartialCancel(source);
  if (!s.hasAny) return null;

  const cancelledLabel = tone === "buyer" ? "환불 완료" : "부분취소 완료";
  const pendingLabel = tone === "buyer" ? "환불 요청 중" : "부분취소 요청 중";
  const netLabel = tone === "buyer" ? "최종 결제금액" : "실결제";

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 text-[12px] ${
        s.hasPending ? "border-brand-200 bg-brand-50" : "border-gray-200 bg-gray-50"
      } ${className}`}
    >
      <p
        className={`mb-1.5 flex items-center gap-1 text-[11.5px] font-bold ${
          s.hasPending ? "text-brand-700" : "text-gray-600"
        }`}
      >
        {s.hasPending ? (
          <Hourglass size={12} strokeWidth={2} />
        ) : (
          <ReceiptText size={12} strokeWidth={2} />
        )}
        {s.hasPending ? pendingLabel : cancelledLabel}
      </p>

      <dl className="space-y-0.5 tabular-nums">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-gray-500">결제금액</dt>
          <dd className="font-semibold text-gray-700">{won(s.gross)}</dd>
        </div>
        {s.hasCancelled && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-gray-500">{cancelledLabel}</dt>
            <dd className="font-semibold text-red-500">−{won(s.cancelled)}</dd>
          </div>
        )}
        {s.hasPending && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-700">{pendingLabel}</dt>
            <dd className="font-semibold text-brand-700">−{won(s.pending)}</dd>
          </div>
        )}
        <div className="mt-1 flex items-center justify-between gap-3 border-t border-gray-200/80 pt-1">
          <dt className="font-bold text-gray-700">{netLabel}</dt>
          <dd className="text-[13px] font-extrabold text-gray-900">{won(s.net)}</dd>
        </div>
        {/* 관리자는 '승인하면 얼마가 남는지' 를 보고 판단해야 한다 */}
        {tone === "admin" && s.hasPending && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-[11px] text-brand-700">승인 시 남는 금액</dt>
            <dd className="text-[11.5px] font-bold text-brand-700">{won(s.netAfterPending)}</dd>
          </div>
        )}
      </dl>

      {reason && s.hasPending && (
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-brand-700">사유: {reason}</p>
      )}
      {s.overCancelled && tone === "admin" && (
        <p className="mt-1.5 text-[11px] font-semibold text-red-600">
          취소 누적액이 결제금액을 넘는 기록입니다. 장부 확인이 필요합니다.
        </p>
      )}
    </div>
  );
}

/**
 * 목록의 금액 칸 — 부분취소가 있으면 실결제를 크게, 원래 금액은 작게 줄 그어 보여 준다.
 *
 * ★ 부분취소가 없으면 children(기존 금액 표시)을 그대로 그린다.
 *   금액이 비어 있는 주문서('-' 나 '미정')까지 이 컴포넌트가 다시 그리면
 *   기존 화면이 바뀌어 버리므로, 원래 표시는 화면 쪽이 그대로 들고 있게 한다.
 */
export function NetAmount({
  source,
  className = "",
  children,
}: {
  source: PartialCancelSource;
  className?: string;
  children: React.ReactNode;
}) {
  const s = summarizePartialCancel(source);
  if (!s.hasCancelled) return <>{children}</>;
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={className}>{won(s.net)}</span>
      <span className="text-[10.5px] font-medium text-gray-400 line-through">{won(s.gross)}</span>
    </span>
  );
}
