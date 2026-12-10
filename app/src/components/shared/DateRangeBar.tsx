"use client";
// 기간 고르기 한 줄 (2026-11-24) — [기간 선택 ▾] [📅 시작일] ~ [📅 종료일]
// 날짜 칸을 누르면 휴대폰·PC 기본 달력이 열린다. 빈 칸 대신 '시작일·종료일' 글자와 달력 아이콘을 보여 준다.
import { useRef } from "react";

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const monthStart = (offset = 0) => {
  const d = new Date(Date.now() + 9 * 3600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
};
const monthEnd = (offset = 0) => {
  const d = new Date(Date.now() + 9 * 3600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 0)).toISOString().slice(0, 10);
};
export type DateRange = { from: string; to: string };
export const DATE_PRESETS: { key: string; label: string; range: () => DateRange }[] = [
  { key: "all", label: "전체", range: () => ({ from: "", to: "" }) },
  { key: "month", label: "이번 달", range: () => ({ from: monthStart(0), to: kstToday() }) },
  { key: "prev", label: "지난달", range: () => ({ from: monthStart(-1), to: monthEnd(-1) }) },
  { key: "3m", label: "최근 3개월", range: () => ({ from: monthStart(-2), to: kstToday() }) },
];
const dot = (s: string) => (s ? s.replace(/-/g, ".") : "");

function CalendarIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-gray-400" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4" strokeLinecap="round" />
    </svg>
  );
}

export function DateBox({ value, onChange, placeholder, min, max, label }: { value: string; onChange: (v: string) => void; placeholder: string; min?: string; max?: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label
      className="relative flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 text-[13px] hover:border-gray-300 sm:w-36 sm:flex-none"
      onClick={() => {
        try {
          ref.current?.showPicker?.();
        } catch {
          /* 기본 동작(포커스)으로 */
        }
      }}
    >
      <CalendarIcon />
      <span className={`truncate ${value ? "font-medium text-gray-900" : "text-gray-400"}`}>{value ? dot(value) : placeholder}</span>
      <input
        ref={ref}
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </label>
  );
}

export default function DateRangeBar({ value, onChange, label = "기간" }: { value: DateRange; onChange: (v: DateRange) => void; label?: string }) {
  const preset = DATE_PRESETS.find((p) => {
    const r = p.range();
    return r.from === value.from && r.to === value.to;
  });
  return (
    <div className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white p-2 sm:gap-2 sm:p-2.5" data-testid="date-range">
      <span className="hidden shrink-0 pl-1 text-sm font-semibold text-gray-700 sm:inline">{label}</span>
      <select
        value={preset?.key ?? "custom"}
        onChange={(e) => {
          const p = DATE_PRESETS.find((x) => x.key === e.target.value);
          if (p) onChange(p.range());
        }}
        className="h-9 w-[84px] shrink-0 rounded-lg border border-gray-200 bg-gray-50 px-1.5 text-[13px] font-semibold text-gray-800 sm:w-28"
        aria-label={`${label} 선택`}
      >
        {DATE_PRESETS.map((p) => (
          <option key={p.key} value={p.key}>{p.label}</option>
        ))}
        <option value="custom" disabled={!!preset}>직접 선택</option>
      </select>
      <DateBox value={value.from} max={value.to || undefined} onChange={(v) => onChange({ ...value, from: v })} placeholder="시작일" label="시작일" />
      <span className="shrink-0 text-gray-400">~</span>
      <DateBox value={value.to} min={value.from || undefined} onChange={(v) => onChange({ ...value, to: v })} placeholder="종료일" label="종료일" />
    </div>
  );
}

/** 월 고르기: ‹ 2026년 11월 › (달력 칸이 비어 보이는 문제 없이) */
export function MonthStepper({ value, onChange, max }: { value: string; onChange: (v: string) => void; max?: string }) {
  const shift = (n: number) => {
    const [y, m] = value.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    if (max && d > max) return;
    onChange(d);
  };
  const [y, m] = value.split("-");
  const atMax = !!max && value >= max;
  return (
    <div className="inline-flex h-9 items-center rounded-lg border border-gray-200 bg-white" data-testid="month-stepper">
      <button type="button" onClick={() => shift(-1)} className="h-full px-3 text-gray-500 hover:text-gray-900" aria-label="이전 달">‹</button>
      <span className="min-w-[96px] text-center text-sm font-semibold text-gray-900">{y}년 {Number(m)}월</span>
      <button type="button" onClick={() => shift(1)} disabled={atMax} className="h-full px-3 text-gray-500 hover:text-gray-900 disabled:opacity-30" aria-label="다음 달">›</button>
    </div>
  );
}
