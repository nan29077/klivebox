"use client";

import { Check } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

/**
 * 최고관리자 — 취소 / 부분취소 요청 "승인 완료" 알림 모달.
 * 예전에는 화면 위 검은 토스트가 3초 떴다 사라져, 어떤 주문이 얼마 환불됐는지 확인하기 어려웠다.
 * 성공 시에만 쓴다(확인창·실패 안내는 기존 appConfirm/appAlert 그대로).
 */
export interface CancelApprovedLine {
  label: string;
  value: string;
  /** minus = 빨강(차감), strong = 굵게(최종 금액) */
  tone?: "default" | "minus" | "strong";
}

export interface CancelApprovedInfo {
  kind: "full" | "partial";
  /** 주문 이름 또는 주문번호 */
  subject: string;
  /** 보조 표기 (예: 샵 이름) */
  subjectSub?: string;
  lines: CancelApprovedLine[];
  /** auto = 시드페이 자동 환불, manual = 시드페이에서 직접 처리(승인만 기록), none = PG 환불 없는 주문 */
  refund: "auto" | "manual" | "none";
  /** 상자 아래 안내 문구 (예: 정산 차감 시점) */
  note?: string;
}

/** 전액취소 승인 공통 안내 — 출금 가능 금액은 셀러가 요청한 순간 이미 빠지고, 승인은 숫자를 더 바꾸지 않는다 */
export const SETTLEMENT_NOTE_FULL =
  "정산 차감은 취소 요청 시점에 이미 반영되어, 셀러 출금 가능 금액은 승인으로 바뀌지 않아요.";

const REFUND_TEXT: Record<CancelApprovedInfo["refund"], string | null> = {
  auto: "시드페이 자동 환불",
  manual: "시드페이 직접 처리 (수동 기록)",
  none: null,
};

export default function CancelApprovedModal({
  info,
  onClose,
}: {
  info: CancelApprovedInfo | null;
  onClose: () => void;
}) {
  const title = info?.kind === "partial" ? "부분취소 승인 완료" : "취소 승인 완료";
  const desc =
    info?.refund === "manual"
      ? "시드페이 환불은 직접 처리한 것으로 기록했어요."
      : info?.refund === "none"
        ? "주문이 취소 처리되었어요."
        : info?.kind === "partial"
          ? "요청한 금액만큼 환불이 완료되었어요."
          : "결제 금액 전액이 환불되었어요.";
  const refundText = info ? REFUND_TEXT[info.refund] : null;

  return (
    <Modal open={!!info} onClose={onClose} size="sm" hideCloseButton closeOnBackdrop bodyClassName="px-6 pt-8 pb-6">
      {info && (
        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-emerald-50 ring-8 ring-emerald-50/60 flex items-center justify-center">
            <div className="w-9 h-9 rounded-full bg-emerald-500 flex items-center justify-center">
              <Check size={20} strokeWidth={3} className="text-white" />
            </div>
          </div>

          <h2 className="mt-5 text-lg font-bold text-gray-900">{title}</h2>
          <p className="mt-1 text-sm text-gray-500">{desc}</p>

          <div className="mt-5 w-full rounded-xl border border-gray-100 bg-gray-50 text-left">
            <div className="px-4 pt-3 pb-2.5 border-b border-gray-100">
              <p className="text-sm font-semibold text-gray-900 break-all line-clamp-2">{info.subject}</p>
              {info.subjectSub && <p className="mt-0.5 text-xs text-gray-500 truncate">{info.subjectSub}</p>}
            </div>
            <dl className="px-4 py-3 space-y-2">
              {info.lines.map((l) => (
                <div key={l.label} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-gray-500 shrink-0">{l.label}</dt>
                  <dd
                    className={cn(
                      "tabular-nums text-right",
                      l.tone === "minus" && "font-semibold text-red-600",
                      l.tone === "strong" && "font-bold text-gray-900",
                      (!l.tone || l.tone === "default") && "text-gray-800",
                    )}
                  >
                    {l.value}
                  </dd>
                </div>
              ))}
              {refundText && (
                <div className="flex items-center justify-between gap-3 text-sm pt-2 border-t border-dashed border-gray-200">
                  <dt className="text-gray-500 shrink-0">환불 방식</dt>
                  <dd className={cn("text-right", info.refund === "manual" ? "text-brand-700" : "text-gray-800")}>
                    {refundText}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {info.note && (
            <p className="mt-3 w-full rounded-lg bg-brand-50 px-3 py-2 text-left text-xs leading-relaxed text-gray-600">
              {info.note}
            </p>
          )}

          <Button size="lg" fullWidth className="mt-6" onClick={onClose} autoFocus>
            확인
          </Button>
        </div>
      )}
    </Modal>
  );
}
