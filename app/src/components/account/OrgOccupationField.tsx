"use client";
// 에이전시·파트너 '하는 일' 고르기 (2026-11-28) — 기타를 고르면 바로 아래에 직접 입력 칸
import { ORG_OCCUPATIONS } from "@/lib/accountLabels";
import { ORG_OTHER, ORG_OTHER_MAX, type OrgOccupationPick } from "@/lib/orgOccupation";

export default function OrgOccupationField({
  value,
  onChange,
  testid,
  inputClass = "input-field text-sm py-2.5",
  labelClass = "block text-xs font-semibold text-gray-600 mb-1.5",
  required = true,
  placeholderOption = "골라 주세요",
}: {
  value: OrgOccupationPick;
  onChange: (v: OrgOccupationPick) => void;
  testid: string;
  inputClass?: string;
  labelClass?: string;
  required?: boolean;
  placeholderOption?: string;
}) {
  return (
    <div>
      <label className={labelClass}>
        하는 일 {required && <span className="text-red-500">*</span>}
      </label>
      <select className={inputClass} value={value.choice} onChange={(e) => onChange({ choice: e.target.value, other: e.target.value === ORG_OTHER ? value.other : "" })} data-testid={`${testid}-occupation`} aria-label="하는 일">
        {(!value.choice || !required) && <option value="">{placeholderOption}</option>}
        {ORG_OCCUPATIONS.map((o) => (
          <option key={o} value={o}>
            {o === ORG_OTHER ? "기타(직접 입력)" : o}
          </option>
        ))}
      </select>
      {value.choice === ORG_OTHER && (
        <input
          className={`${inputClass} mt-2`}
          value={value.other}
          onChange={(e) => onChange({ ...value, other: e.target.value.slice(0, ORG_OTHER_MAX) })}
          maxLength={ORG_OTHER_MAX}
          placeholder="하는 일을 적어 주세요 (예: 뷰티 교육업체)"
          data-testid={`${testid}-occupation-other`}
          aria-label="하는 일 직접 입력"
        />
      )}
    </div>
  );
}
