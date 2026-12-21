"use client";

import { useEffect, useState } from "react";
import { Check, Palette, Monitor } from "lucide-react";
import { getLiveMarginDesign, LIVE_MARGIN_DESIGNS, LIVE_MARGIN_PATTERN } from "@/lib/liveSiteSettings";

export default function LiveMarginDesignPicker({ value, onChange, disabled }: { value: string; onChange: (id: string) => void; disabled: boolean }) {
  const selected = getLiveMarginDesign(value);
  const [screen, setScreen] = useState({ w: 1440, h: 900 });
  useEffect(() => {
    const resize = () => setScreen(window.innerWidth >= 1024 ? { w: window.innerWidth, h: window.innerHeight } : { w: 1440, h: 900 });
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const scale = Math.min(screen.w / 1536, screen.h / 1024, 1);
  return (
    <section aria-labelledby="live-margin-heading" className="space-y-4 rounded-xl border border-gray-100 bg-white p-4">
      <div>
        <h3 id="live-margin-heading" className="flex items-center gap-2 text-sm font-bold text-gray-800">
          <Palette size={15} className="text-brand-600" aria-hidden="true" />
          디자인 관리
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-gray-600">라이브 대문 양옆의 여백 디자인을 선택하고 하단의 설정 저장을 눌러 적용하세요.</p>
      </div>

      <figure className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
        <div className="relative mx-auto flex max-w-full items-stretch justify-center overflow-hidden"
          style={{ ...(selected ? { backgroundColor: selected.matte } : LIVE_MARGIN_PATTERN),
            width: 230 * screen.w / screen.h, aspectRatio: `${screen.w} / ${screen.h}` }}
          aria-hidden="true">
          {selected && <img alt="" src={selected.src} className="absolute inset-0 m-auto h-auto"
            style={{ width: `${1536 * scale / screen.w * 100}%` }} />}
          <div className="relative flex flex-col gap-[9%] bg-white px-[2%] py-[2%] shadow-sm" style={{ width: `${480 / screen.w * 100}%` }}>
            <span className="h-[10%] w-2/3 rounded-full bg-brand-200" />
            <span className="min-h-0 flex-1 rounded-md bg-gradient-to-br from-brand-50 to-gray-100" />
            <span className="h-[8%] w-1/2 rounded-full bg-gray-200" />
          </div>
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-3 py-2.5 text-xs text-gray-600">
          <span className="inline-flex items-center gap-1.5"><Monitor size={13} aria-hidden="true" /> PC 미리보기</span>
          <span aria-live="polite" className="font-semibold text-gray-800">{selected?.label ?? "선택 없음"}</span>
        </figcaption>
      </figure>

      <fieldset disabled={disabled} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        <legend className="sr-only">라이브 대문 여백 디자인</legend>
        {[{ id: "", label: "선택 없음", style: "기본 패턴", thumbnail: null }, ...LIVE_MARGIN_DESIGNS].map((design) => {
          const checked = (selected?.id ?? "") === design.id;
          return (
            <label key={design.id} className={`group relative ${disabled ? "cursor-wait" : "cursor-pointer"}`}>
              <input type="radio" name="live-margin-design" className="peer sr-only" checked={checked} onChange={() => onChange(design.id)} aria-label={`${design.label}, ${design.style}`} />
              <span className="block overflow-hidden rounded-xl border border-gray-200 bg-white transition-colors group-hover:border-brand-400 peer-checked:border-brand-600 peer-checked:ring-1 peer-checked:ring-brand-600 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600">
                <span className="relative block aspect-[3/2] overflow-hidden bg-gray-50" style={design.thumbnail ? undefined : LIVE_MARGIN_PATTERN}>
                  {design.thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={design.thumbnail} alt="" width={384} height={256} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  )}
                  {checked && <span className="absolute right-2 top-2 rounded-full bg-brand-600 p-1 text-white"><Check size={13} aria-hidden="true" /></span>}
                </span>
                <span className="flex flex-col gap-0.5 px-2.5 py-2 text-xs font-semibold text-gray-800">
                  {design.label}
                  <span className="text-[10px] font-medium text-gray-600">{design.style}</span>
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <p className="text-[11px] text-gray-500">모바일 라이브 대문은 기존 화면으로 표시됩니다.</p>
    </section>
  );
}
