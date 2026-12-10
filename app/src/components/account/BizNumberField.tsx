"use client";
// 사업자번호 입력 칸 (2026-11-28) — 파트너·에이전시 가입 화면이 같이 쓴다. 치는 대로 000-00-00000 모양으로 줄표가 들어간다.
import { formatBizNumberInput } from "@/lib/bizNumber";

export default function BizNumberField({
  value,
  onChange,
  testid,
  inputClass = "input-field text-sm py-2.5",
  labelClass = "block text-xs font-semibold text-gray-600 mb-1.5",
}: {
  value: string;
  onChange: (v: string) => void;
  testid: string;
  inputClass?: string;
  labelClass?: string;
}) {
  return (
    <div>
      <label className={labelClass}>
        사업자번호 <span className="text-gray-400 font-normal">(선택)</span>
      </label>
      <input
        className={inputClass}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(formatBizNumberInput(e.target.value))}
        maxLength={12}
        placeholder="000-00-00000"
        data-testid={`${testid}-biz`}
        aria-label="사업자번호"
      />
    </div>
  );
}
