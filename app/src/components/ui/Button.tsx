import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 공용 버튼. 훅을 쓰지 않으므로 서버/클라이언트 컴포넌트 어디서나 import 할 수 있다
 * (단, 서버 컴포넌트에서는 onClick 같은 함수 prop 을 넘길 수 없다 — type="submit" 등만 가능).
 * <a>/<Link> 에는 buttonClass(variant, size) 로 같은 모양을 입힌다.
 */
export type ButtonVariant = "primary" | "secondary" | "dark" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold whitespace-nowrap select-none transition-colors " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-1 " +
  "disabled:opacity-50 disabled:cursor-not-allowed";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white hover:bg-brand-700 disabled:hover:bg-brand-700",
  secondary: "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:hover:bg-white",
  dark: "bg-gray-900 text-white hover:bg-gray-800 disabled:hover:bg-gray-900",
  danger: "bg-white border border-red-200 text-red-600 hover:bg-red-50 disabled:hover:bg-white",
  ghost: "bg-transparent text-gray-500 hover:bg-gray-100 disabled:hover:bg-transparent",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-10 px-4 text-sm",
  lg: "h-11 px-5 text-sm",
};

/** 버튼 모양 클래스 문자열 — <Link className={buttonClass("primary","md")}> 처럼 쓴다 */
export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  opts?: { fullWidth?: boolean; className?: string },
): string {
  return cn(BASE, VARIANT[variant], SIZE[size], opts?.fullWidth && "w-full", opts?.className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** true 면 스피너를 보이고 클릭을 막는다 */
  loading?: boolean;
  /** 글자 앞 아이콘 (예: <Plus size={16} />). loading 중에는 스피너로 바뀐다 */
  icon?: ReactNode;
  /** 글자 뒤 아이콘 */
  iconRight?: ReactNode;
  fullWidth?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    loading = false,
    icon,
    iconRight,
    fullWidth,
    className,
    disabled,
    type = "button",
    children,
    ...rest
  },
  ref,
) {
  const spinnerSize = size === "sm" ? 14 : 16;
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, { fullWidth, className })}
      {...rest}
    >
      {loading ? <Loader2 size={spinnerSize} className="animate-spin shrink-0" aria-hidden /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  );
});

export default Button;
