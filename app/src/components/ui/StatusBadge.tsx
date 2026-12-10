import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { StatusTone } from "@/lib/statusLabels";

/**
 * 상태 배지. 서버/클라이언트 어디서나 사용 가능(훅 없음).
 *   <StatusBadge tone="success">배송 완료</StatusBadge>
 *   <StatusBadge {...getOrderStatus(order.status)} />   // { label, tone } 그대로 펼쳐 넣기
 */
export type { StatusTone };

export const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  success: "bg-emerald-50 text-emerald-700",
  pending: "bg-brand-50 text-brand-700",
  info: "bg-sky-50 text-sky-700",
  danger: "bg-red-50 text-red-600",
  neutral: "bg-gray-100 text-gray-600",
  live: "bg-red-500 text-white",
};

export interface StatusBadgeProps {
  tone?: StatusTone;
  /** children 대신 쓸 수 있는 라벨 (getXxxStatus() 결과를 펼쳐 넣을 때) */
  label?: ReactNode;
  children?: ReactNode;
  /** 글자 앞 작은 아이콘 (lucide size={11} 권장) */
  icon?: ReactNode;
  className?: string;
  title?: string;
}

export function StatusBadge({ tone = "neutral", label, children, icon, className, title }: StatusBadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap shrink-0",
        STATUS_TONE_CLASS[tone] ?? STATUS_TONE_CLASS.neutral,
        className,
      )}
    >
      {tone === "live" && !icon && <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
      {icon}
      {children ?? label}
    </span>
  );
}

export default StatusBadge;
