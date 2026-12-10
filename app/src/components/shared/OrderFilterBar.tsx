"use client";

import type { ReactNode } from "react";
import { X, Search, SlidersHorizontal } from "lucide-react";
import { Icon } from "@/components/shared/Icon";

/**
 * 주문 목록 공통 필터 UI
 * 카드 결제 주문서 탭(SocialOrderPanel)의 검색·필터 UI/UX 를 기준으로 추출했다.
 * 주문관리·장바구니 탭에서 같은 조각을 써서 탭을 옮겨도 조작 방법이 달라지지 않게 한다.
 */

/** 흰 카드 형태의 필터 패널 — 검색창과 필터 줄들을 한 덩어리로 묶는다 */
export function FilterPanel({ children }: { children: ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 sm:p-4 mb-3">
      {children}
    </div>
  );
}

/** 검색창 (돋보기 + 지우기) */
export function FilterSearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300 pointer-events-none" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full h-10 pl-9 pr-9 rounded-xl border border-gray-200 bg-gray-50/60 text-[13px] placeholder:text-gray-300 focus:outline-none focus:bg-white focus:border-brand-400 focus:ring-1 focus:ring-brand-200 transition-colors"
      />
      {value && (
        <button
          onClick={() => onChange("")}
          aria-label="검색어 지우기"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-gray-300 hover:text-gray-600 hover:bg-gray-100 transition-colors"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** 라벨이 붙은 필터 한 줄 */
export function FilterRow({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-3">
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-400 mr-0.5">
        {icon ?? <SlidersHorizontal size={11} />} {label}
      </span>
      {children}
    </div>
  );
}

/** 알약(pill) 버튼 — 셀렉박스 대신 쓰는 필터 버튼 */
export function FilterPill({
  active,
  onClick,
  tone = "dark",
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  tone?: "dark" | "amber";
  children: ReactNode;
  title?: string;
}) {
  const on =
    tone === "amber"
      ? "bg-brand-600 border-brand-500 text-white"
      : "bg-gray-900 border-gray-900 text-white";
  const off =
    tone === "amber"
      ? "bg-white border-brand-200 text-brand-700 hover:bg-brand-50"
      : "bg-white border-gray-200 text-gray-500 hover:bg-brand-50 hover:border-brand-200";
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`px-2.5 py-1 rounded-full text-[11.5px] font-bold border transition-colors ${active ? on : off}`}
    >
      {children}
    </button>
  );
}

// 브랜드 테마 날짜 입력 — 브라우저 기본 캘린더 아이콘을 투명 처리하고
// 그 위에 공용 캘린더 아이콘을 겹쳐 표시한다.
// (아이콘 영역 클릭 시 투명한 네이티브 인디케이터가 눌려 DatePicker가 그대로 열림)
export function BrandDateInput({ value, onChange, ariaLabel }: { value: string; onChange: (v: string) => void; ariaLabel?: string }) {
  return (
    <div className="relative">
      <input
        type="date"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="text-xs border border-gray-200 rounded-xl pl-2.5 pr-8 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:right-1.5 [&::-webkit-calendar-picker-indicator]:top-1/2 [&::-webkit-calendar-picker-indicator]:-translate-y-1/2 [&::-webkit-calendar-picker-indicator]:w-5 [&::-webkit-calendar-picker-indicator]:h-5 [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
      />
      <span className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none flex items-center">
        <Icon name="Calendar" size={15} />
      </span>
    </div>
  );
}

/** 필터가 하나라도 켜져 있을 때 보여주는 초기화 버튼 */
export function FilterResetButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-bold text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
    >
      <X size={12} /> 초기화
    </button>
  );
}

/** 검색 결과 없음 */
export function NoFilterResult({
  message,
  hint = "검색어나 상태 필터를 바꿔 보세요",
  onReset,
}: {
  message: string;
  hint?: string;
  onReset: () => void;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center justify-center py-14 text-center">
      <div className="w-14 h-14 rounded-2xl bg-gray-50 flex items-center justify-center mb-3">
        <Search size={24} className="text-gray-300" />
      </div>
      <p className="text-[13px] font-semibold text-gray-500">{message}</p>
      <p className="text-[11.5px] text-gray-400 mt-1">{hint}</p>
      <button
        onClick={onReset}
        className="mt-4 px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-[12px] font-bold transition-colors"
      >
        검색 조건 초기화
      </button>
    </div>
  );
}

/** 배송/진행 상태 필터에 공통으로 쓰는 pill 목록 */
export function FilterPillGroup({
  options,
  value,
  onChange,
  tone = "dark",
}: {
  options: { value: string; label: string; count?: number }[];
  value: string;
  onChange: (v: string) => void;
  tone?: "dark" | "amber";
}) {
  return (
    <>
      {options.map((o) => (
        <FilterPill key={o.value} active={value === o.value} onClick={() => onChange(o.value)} tone={tone}>
          {o.label}
          {o.count != null && o.count > 0 ? ` ${o.count}` : ""}
        </FilterPill>
      ))}
    </>
  );
}
