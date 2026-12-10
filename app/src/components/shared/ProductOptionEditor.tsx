"use client";

import { ListFilter, Plus, Trash2, X } from "lucide-react";
import type { QuickProductOption } from "@/lib/quickProduct";

/** 옵션 편집기 — 옵션명과 옵션값(추가금·품절) 을 관리한다 */
export default function ProductOptionEditor({
  options,
  onChange,
  disabled,
}: {
  options: QuickProductOption[];
  onChange: (opts: QuickProductOption[]) => void;
  disabled: boolean;
}) {
  const addOption = () => {
    if (options.length >= 5) return;
    onChange([...options, { name: "", values: [{ label: "", addPrice: 0, soldOut: false }] }]);
  };

  const removeOption = (oi: number) => {
    onChange(options.filter((_, i) => i !== oi));
  };

  const updateOption = (oi: number, patch: Partial<QuickProductOption>) => {
    onChange(options.map((o, i) => (i === oi ? { ...o, ...patch } : o)));
  };

  const addValue = (oi: number) => {
    const o = options[oi];
    if (!o || o.values.length >= 20) return;
    updateOption(oi, { values: [...o.values, { label: "", addPrice: 0, soldOut: false }] });
  };

  const removeValue = (oi: number, vi: number) => {
    const o = options[oi];
    if (!o) return;
    updateOption(oi, { values: o.values.filter((_, i) => i !== vi) });
  };

  const updateValue = (
    oi: number,
    vi: number,
    patch: Partial<QuickProductOption["values"][number]>,
  ) => {
    const o = options[oi];
    if (!o) return;
    updateOption(oi, {
      values: o.values.map((v, i) => (i === vi ? { ...v, ...patch } : v)),
    });
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <ListFilter size={13} className="text-gray-500" strokeWidth={1.8} />
          <p className="text-[12px] font-bold text-gray-700">상품 옵션</p>
          <span className="text-[11px] text-gray-400 font-normal ml-1">최대 5개</span>
        </div>
        <button
          type="button"
          onClick={addOption}
          disabled={disabled || options.length >= 5}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-50 hover:bg-violet-100 disabled:opacity-40 text-violet-700 text-[11px] font-bold transition-colors"
        >
          <Plus size={11} strokeWidth={2.4} /> 옵션 추가
        </button>
      </div>

      {options.length === 0 && (
        <p className="text-[11.5px] text-gray-400">
          옵션이 없으면 구매자가 상품을 선택만 합니다.
        </p>
      )}

      {options.map((opt, oi) => (
        <div key={oi} className="rounded-lg border border-violet-100 bg-violet-50/40 p-3 space-y-2">
          {/* 옵션명 */}
          <div className="flex items-center gap-2">
            <input
              value={opt.name}
              onChange={(e) => updateOption(oi, { name: e.target.value.slice(0, 50) })}
              disabled={disabled}
              placeholder="옵션명 (예: 색상, 사이즈)"
              className="flex-1 h-9 px-3 rounded-lg border border-gray-200 bg-white text-[12.5px] focus:outline-none focus:border-violet-400 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => removeOption(oi)}
              disabled={disabled}
              className="p-2 rounded-lg bg-white border border-gray-200 hover:bg-red-50 hover:border-red-200 disabled:opacity-40 text-gray-400 hover:text-red-500 transition-colors"
              aria-label="옵션 삭제"
            >
              <Trash2 size={12} strokeWidth={1.8} />
            </button>
          </div>

          {/* 옵션 값 목록 */}
          <div className="space-y-1.5">
            {opt.values.map((val, vi) => (
              // 좁은 모바일 시트에서는 값·추가금이 한 줄, 품절·삭제가 다음 줄 오른쪽으로 내려간다
              <div key={vi} className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                <input
                  value={val.label}
                  onChange={(e) => updateValue(oi, vi, { label: e.target.value.slice(0, 50) })}
                  disabled={disabled}
                  placeholder="값 (예: 블랙)"
                  className="flex-1 min-w-[120px] h-8 px-2.5 rounded-lg border border-gray-200 bg-white text-[12px] focus:outline-none focus:border-violet-400 disabled:opacity-60"
                />
                <div className="relative w-24 shrink-0">
                  <input
                    value={val.addPrice > 0 ? val.addPrice.toLocaleString("ko-KR") : ""}
                    onChange={(e) =>
                      updateValue(oi, vi, {
                        addPrice: Math.max(0, Number(e.target.value.replace(/[^0-9]/g, "")) || 0),
                      })
                    }
                    disabled={disabled}
                    placeholder="추가금"
                    inputMode="numeric"
                    className="w-full h-8 pl-2.5 pr-7 rounded-lg border border-gray-200 bg-white text-[12px] focus:outline-none focus:border-violet-400 disabled:opacity-60"
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-gray-400">
                    원
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-0">
                  <label className="flex items-center gap-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={val.soldOut}
                      onChange={(e) => updateValue(oi, vi, { soldOut: e.target.checked })}
                      disabled={disabled}
                      className="w-3.5 h-3.5 rounded accent-violet-500"
                    />
                    <span className="text-[11px] text-gray-500">품절</span>
                  </label>
                  {opt.values.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeValue(oi, vi)}
                      disabled={disabled}
                      className="p-1 rounded text-gray-400 hover:text-red-500 disabled:opacity-40 transition-colors"
                      aria-label="값 삭제"
                    >
                      <X size={11} strokeWidth={2.2} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {opt.values.length < 20 && (
            <button
              type="button"
              onClick={() => addValue(oi)}
              disabled={disabled}
              className="text-[11px] text-violet-600 hover:text-violet-800 disabled:opacity-40 font-semibold flex items-center gap-1"
            >
              <Plus size={11} strokeWidth={2.4} /> 값 추가
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
