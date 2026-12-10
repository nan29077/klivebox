import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 흰 카드 (bg-white rounded-xl border border-gray-100). 서버/클라이언트 어디서나 사용 가능.
 *   <Card>...</Card>                          // 기본 padding="md" (p-4 sm:p-5)
 *   <Card padding="none">표/목록</Card>
 *   <Card title="입금 계좌" actions={<Button size="sm">수정</Button>}>...</Card>
 */
export type CardPadding = "none" | "sm" | "md" | "lg";

const PADDING: Record<CardPadding, string> = {
  none: "",
  sm: "p-3",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
};

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  padding?: CardPadding;
  /** 카드 머리 제목 (text-sm font-bold) */
  title?: ReactNode;
  /** 제목 아래 회색 설명 */
  description?: ReactNode;
  /** 제목 줄 오른쪽 */
  actions?: ReactNode;
}

export function Card({ padding = "md", title, description, actions, className, children, ...rest }: CardProps) {
  const hasHeader = title != null || actions != null;
  return (
    <div className={cn("bg-white rounded-xl border border-gray-100", PADDING[padding], className)} {...rest}>
      {hasHeader && (
        <div className={cn("flex items-start justify-between gap-3", padding === "none" ? "px-4 pt-4 pb-3" : "mb-3")}>
          <div className="min-w-0">
            {title != null && <h2 className="text-sm font-bold text-gray-900">{title}</h2>}
            {description != null && <p className="text-xs text-gray-500 mt-0.5">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export default Card;
