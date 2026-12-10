import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 셀러 관리자 페이지 제목 줄. 서버/클라이언트 어디서나 사용 가능(훅 없음).
 * h1 문구 = 사이드바 메뉴 이름 (예: "주문 관리", "정산·출금").
 *   <PageHeader title="주문 관리" description="..." actions={<Button>...</Button>} />
 */
export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** 오른쪽 버튼 영역 (좁으면 다음 줄로 내려간다) */
  actions?: ReactNode;
  /** 제목 바로 옆에 붙는 작은 요소 (예: <StatusBadge>) */
  titleAddon?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, actions, titleAddon, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-3 gap-y-2 mb-5", className)}>
      <div className="min-w-0 flex-1 basis-[12rem]">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">{title}</h1>
          {titleAddon}
        </div>
        {description && <p className="text-xs sm:text-sm text-gray-500 mt-1">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">{actions}</div>}
    </div>
  );
}

export default PageHeader;
