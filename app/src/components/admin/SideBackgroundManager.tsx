"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SIDE_BACKGROUNDS, type SideBackgroundId } from "@/lib/sideBackgrounds";

export default function SideBackgroundManager({ initialImageId }: { initialImageId: SideBackgroundId }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<SideBackgroundId>(initialImageId);
  const [savedId, setSavedId] = useState<SideBackgroundId>(initialImageId);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const save = async () => {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/side-background", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageId: selectedId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "저장에 실패했습니다");
      setSavedId(selectedId);
      setMessage("여백 이미지가 모든 공개 페이지와 로그인 화면에 적용되었습니다.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장에 실패했습니다");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900">여백 이미지 관리</h2>
        <p className="mt-1 text-sm text-gray-500">PC 화면의 좌우 여백에 표시할 이미지를 선택하세요. 메인, 공개 서브페이지, 로그인·회원가입 화면에 함께 적용됩니다.</p>
      </div>

      {(["photo", "illustration"] as const).map((category) => (
        <div key={category}>
          <h3 className="mb-3 text-sm font-bold text-gray-700">{category === "photo" ? "실사 이미지" : "애니메이션 스타일 이미지"}</h3>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {SIDE_BACKGROUNDS.filter((option) => option.category === category).map((option) => {
              const selected = selectedId === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => { setSelectedId(option.id); setMessage(""); }}
                  className={`overflow-hidden rounded-xl border-2 bg-white text-left transition-colors ${selected ? "border-brand-500 shadow-sm" : "border-gray-200 hover:border-brand-200"}`}
                >
                  <img
                    src={option.src}
                    alt=""
                    className={`w-full object-cover ${category === "photo" ? "aspect-[3/1]" : "aspect-[16/9]"}`}
                  />
                  <span className="block p-3">
                    <span className="flex items-center justify-between gap-2 text-sm font-semibold text-gray-900">
                      {option.label}
                      {savedId === option.id && <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] text-brand-700">현재 적용</span>}
                    </span>
                    <span className="mt-1 block text-xs text-gray-500">{option.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || selectedId === savedId}
          className="rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "적용 중..." : "선택한 이미지 적용"}
        </button>
        {message && <p role="status" className="text-sm text-gray-600">{message}</p>}
      </div>
    </section>
  );
}
