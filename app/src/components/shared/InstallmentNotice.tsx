"use client";

import { AlertTriangle } from "lucide-react";
import { installmentPartialCancelNotice } from "@/lib/seedpayCancelHint";

/**
 * 할부 결제 부분취소 제한 안내.
 * 부분취소 요청(셀러)·승인(관리자) 화면에서, 할부 건(2개월 이상)일 때만 그려진다.
 * 일시불·확인 불가(null)면 아무것도 그리지 않는다.
 */
export default function InstallmentNotice({
  months,
  className = "",
}: {
  months: number | null | undefined;
  className?: string;
}) {
  const text = installmentPartialCancelNotice(months);
  if (!text) return null;
  return (
    <div
      role="note"
      className={`flex items-start gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5 text-[11px] leading-relaxed text-brand-800 ${className}`}
    >
      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" aria-hidden />
      <p>
        <span className="font-bold">{months}개월 할부 결제</span> · {text.replace(/^이 결제는 \d+개월 할부 건입니다\. /, "")}
      </p>
    </div>
  );
}
