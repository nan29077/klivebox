"use client";
import { CREW_LABEL } from "@/lib/accountLabels";

import { useMemo, useState } from "react";
import { Search, Check, Users, UserCheck, X } from "lucide-react";

export interface QuickFan {
  userId: string;
  name: string;
  email?: string | null;
  phone?: string | null;
}

/**
 * 간편 상품을 볼 수 있는 구매자(팬) 선택.
 *
 *  - 전체 팬 공개  : 이 셀러의 주문서를 여는 모든 구매자에게 보인다
 *  - 특정 구매자   : 아래 목록에서 고른 사람에게만 보인다 (검색으로 찾는다)
 *
 * 값은 부모가 들고 있고(제어 컴포넌트) 저장 시점도 부모가 정한다.
 * 등록 폼과 수정 폼이 같은 UI 를 쓰기 때문이다.
 */
export default function QuickProductFanSelector({
  fans,
  isAllFans,
  selectedIds,
  onChangeAllFans,
  onChangeSelected,
  disabled = false,
}: {
  /** 이 셀러의 구매자(팬) 전체 목록 */
  fans: QuickFan[];
  isAllFans: boolean;
  selectedIds: string[];
  onChangeAllFans: (v: boolean) => void;
  onChangeSelected: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const [q, setQ] = useState("");

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // 이름·이메일·연락처로 찾는다. 대소문자는 구분하지 않는다.
  const filtered = useMemo(() => {
    const key = q.trim().toLowerCase();
    if (!key) return fans;
    const digits = key.replace(/[^0-9]/g, "");
    return fans.filter((f) => {
      if (f.name?.toLowerCase().includes(key)) return true;
      if (f.email?.toLowerCase().includes(key)) return true;
      if (digits && (f.phone || "").replace(/[^0-9]/g, "").includes(digits)) return true;
      return false;
    });
  }, [fans, q]);

  const toggle = (userId: string) => {
    if (disabled) return;
    const next = new Set(selectedSet);
    if (next.has(userId)) next.delete(userId);
    else next.add(userId);
    onChangeSelected([...next]);
  };

  return (
    <div className="space-y-2.5">
      {/* 공개 범위 */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChangeAllFans(true)}
          className={`flex items-center justify-center gap-1.5 h-10 rounded-xl border text-[12.5px] font-bold transition-colors disabled:opacity-50 ${
            isAllFans
              ? "bg-brand-600 border-brand-500 text-white tone-on"
              : "bg-white border-gray-200 text-gray-500 hover:border-brand-300"
          }`}
        >
          <Users size={14} strokeWidth={1.8} /> 전체 {CREW_LABEL}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChangeAllFans(false)}
          className={`flex items-center justify-center gap-1.5 h-10 rounded-xl border text-[12.5px] font-bold transition-colors disabled:opacity-50 ${
            !isAllFans
              ? "bg-brand-600 border-brand-500 text-white tone-on"
              : "bg-white border-gray-200 text-gray-500 hover:border-brand-300"
          }`}
        >
          <UserCheck size={14} strokeWidth={1.8} /> 특정 구매자
        </button>
      </div>

      {isAllFans ? (
        <p className="text-[11.5px] text-gray-400 leading-relaxed">
          주문서를 여는 모든 구매자에게 이 상품이 보입니다.
        </p>
      ) : (
        <>
          {/* 구매자 찾기 */}
          <div className="flex items-center gap-2 h-10 px-3 rounded-xl border border-gray-200 bg-white">
            <Search size={14} className="text-gray-400 shrink-0" strokeWidth={1.8} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="구매자 찾기 (이름·이메일·연락처)"
              disabled={disabled}
              className="flex-1 min-w-0 text-[12.5px] outline-none bg-transparent disabled:opacity-50"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                className="p-0.5 text-gray-300 hover:text-gray-500"
                aria-label="검색어 지우기"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* 선택 요약 */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11.5px] text-gray-500">
              선택 <b className="text-brand-700">{selectedIds.length}</b>명 · 검색 결과{" "}
              {filtered.length}명
            </p>
            {selectedIds.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChangeSelected([])}
                className="text-[11.5px] text-gray-400 hover:text-gray-600 font-semibold disabled:opacity-50"
              >
                선택 해제
              </button>
            )}
          </div>

          {/* 구매자 목록 */}
          <div className="rounded-xl border border-gray-200 bg-white max-h-56 overflow-y-auto">
            {fans.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12px] text-gray-400">
                아직 등록된 구매자가 없습니다.
              </p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12px] text-gray-400">
                검색 결과가 없습니다.
              </p>
            ) : (
              filtered.map((f, i) => {
                const on = selectedSet.has(f.userId);
                return (
                  <button
                    key={f.userId}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggle(f.userId)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors disabled:opacity-50 ${
                      i > 0 ? "border-t border-gray-50" : ""
                    } ${on ? "bg-brand-50/70" : "hover:bg-gray-50"}`}
                  >
                    <span
                      className={`w-4 h-4 rounded flex-none flex items-center justify-center border ${
                        on ? "bg-brand-500 border-brand-500" : "bg-white border-gray-300"
                      }`}
                    >
                      {on && <Check size={11} className="text-gray-900" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-semibold text-gray-800 truncate">
                        {f.name}
                      </span>
                      <span className="block text-[11px] text-gray-400 truncate">
                        {[f.email, f.phone].filter(Boolean).join(" · ") || "-"}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
