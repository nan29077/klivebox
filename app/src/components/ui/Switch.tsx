"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 켜기/끄기 스위치. 켜짐 = brand-500, 꺼짐 = gray-200.
 * 글자 라벨은 바깥에서 붙이고, 스위치에는 label(aria-label) 을 꼭 준다.
 */
export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** 스크린리더용 이름 (예: "배송 알림톡 사용") */
  label?: string;
  disabled?: boolean;
  /** 저장 중: 손잡이에 스피너, 클릭 막음 */
  loading?: boolean;
  size?: "sm" | "md";
  id?: string;
  className?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  loading = false,
  size = "md",
  id,
  className,
}: SwitchProps) {
  const sm = size === "sm";
  const off = disabled || loading;
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={off}
      onClick={() => {
        if (!off) onChange(!checked);
      }}
      className={cn(
        "relative inline-flex shrink-0 items-center rounded-full transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-1",
        sm ? "h-5 w-9" : "h-6 w-11",
        checked ? "bg-brand-500" : "bg-gray-200",
        off && "cursor-not-allowed",
        disabled && !loading && "opacity-50",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "inline-flex items-center justify-center rounded-full bg-white shadow transition-transform",
          sm ? "h-4 w-4" : "h-5 w-5",
          "translate-x-0.5",
          checked && (sm ? "translate-x-[1.125rem]" : "translate-x-[1.375rem]"),
        )}
      >
        {loading && <Loader2 size={sm ? 10 : 12} className="animate-spin text-gray-400" />}
      </span>
    </button>
  );
}

export default Switch;
