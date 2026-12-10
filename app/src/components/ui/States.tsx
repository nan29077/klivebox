import type { ReactNode } from "react";
import { AlertCircle, Inbox, Loader2, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 빈 화면 / 오류 / 불러오는 중 표시. 훅이 없어 서버 컴포넌트에서도 렌더 가능
 * (ErrorState 의 onRetry 같은 함수 prop 은 클라이언트 컴포넌트에서만 넘길 수 있다).
 * 기본은 흰 카드 모양(bg-white rounded-xl border). 이미 카드 안이면 card={false}.
 */
const CARD = "bg-white rounded-xl border border-gray-100";

export interface EmptyStateProps {
  /** 기본: lucide Inbox. 예: <Package size={24} /> */
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** 예: <Button size="sm">상품 등록</Button> */
  action?: ReactNode;
  card?: boolean;
  /** 위아래 여백을 줄인 작은 모양 */
  compact?: boolean;
  className?: string;
}

export function EmptyState({ icon, title, description, action, card = true, compact = false, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center px-4",
        compact ? "py-8" : "py-14",
        card && CARD,
        className,
      )}
    >
      <div className="w-12 h-12 rounded-2xl bg-gray-50 flex items-center justify-center mb-3 text-gray-300">
        {icon ?? <Inbox size={24} />}
      </div>
      <p className="text-sm font-semibold text-gray-600">{title}</p>
      {description && <p className="text-xs text-gray-400 mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  message?: ReactNode;
  /** 있으면 [다시 시도] 버튼 표시 */
  onRetry?: () => void;
  retryText?: string;
  card?: boolean;
  compact?: boolean;
  className?: string;
}

export function ErrorState({
  title = "불러오지 못했어요",
  message = "잠시 후 다시 시도해 주세요.",
  onRetry,
  retryText = "다시 시도",
  card = true,
  compact = false,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center text-center px-4",
        compact ? "py-8" : "py-14",
        card && CARD,
        className,
      )}
    >
      <div className="w-12 h-12 rounded-2xl bg-red-50 flex items-center justify-center mb-3 text-red-400">
        <AlertCircle size={24} />
      </div>
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      {message && <p className="text-xs text-gray-500 mt-1 max-w-sm">{message}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
        >
          <RotateCw size={13} /> {retryText}
        </button>
      )}
    </div>
  );
}

export interface LoadingStateProps {
  /** 예: "주문을 불러오는 중..." (없으면 스피너만) */
  label?: ReactNode;
  card?: boolean;
  compact?: boolean;
  className?: string;
}

export function LoadingState({ label, card = false, compact = false, className }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-2 text-center px-4",
        compact ? "py-8" : "py-14",
        card && CARD,
        className,
      )}
    >
      <Loader2 size={24} className="animate-spin text-brand-500" aria-hidden />
      {label ? <p className="text-xs text-gray-500">{label}</p> : <span className="sr-only">불러오는 중</span>}
    </div>
  );
}
