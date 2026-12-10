"use client";

import { Check } from "lucide-react";
import ImageUploader from "@/components/shared/ImageUploader";
import { DEFAULT_SHOP_BANNER } from "@/lib/defaults";
import { getLiveMarginDesignBySrc } from "@/lib/liveSiteSettings";
import { SHOP_BANNER_PRESETS, SHOP_MARGIN_PRESETS } from "@/lib/shopAppearance";

interface ShopImagePickerProps {
  kind: "banner" | "margin";
  value: string;
  onChange: (src: string) => void;
  onUploadingChange: (uploading: boolean) => void;
  disabled: boolean;
}

export default function ShopImagePicker({ kind, value, onChange, onUploadingChange, disabled }: ShopImagePickerProps) {
  const isBanner = kind === "banner";
  const title = isBanner ? "샵 배너 이미지" : "PC 여백 이미지";
  const presets = isBanner ? SHOP_BANNER_PRESETS : SHOP_MARGIN_PRESETS;
  const selected = presets.find((preset) => preset.src === value);
  const status = selected?.label ?? (value ? "직접 등록한 이미지" : "사이트 기본 이미지");
  const preview = value || (isBanner ? DEFAULT_SHOP_BANNER : "");
  const wideScene = isBanner ? undefined : getLiveMarginDesignBySrc(value);
  const titleId = `shop-${kind}-title`;

  return (
    <section aria-labelledby={titleId} className="space-y-3 border-t border-gray-100 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={titleId} className="text-sm font-bold text-gray-900">{title}</h4>
        <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-900" aria-live="polite">
          {status}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-gray-600">
        {isBanner ? "셀러샵 상단에 표시됩니다. 가로 1200 × 400px 권장" : "PC에서 셀러샵 화면 좌우에 표시됩니다. 세로 800 × 1200px 권장"}
      </p>

      {isBanner ? (
        <div className="aspect-[3/1] max-h-48 overflow-hidden rounded-xl border border-brand-100 bg-brand-50">
          <img src={preview} alt="선택한 배너 미리보기" className="h-full w-full object-cover" />
        </div>
      ) : (
        <div className="grid h-32 grid-cols-[1fr_44%_1fr] overflow-hidden rounded-xl border border-brand-100 bg-brand-50" aria-label="PC 여백 미리보기" role="img">
          {["왼쪽", "오른쪽"].map((side) => (
            <div key={side} className={`min-w-0 overflow-hidden ${side === "왼쪽" ? "col-start-1" : "col-start-3"} row-start-1`}>
              {wideScene ? (
                <div className="h-full bg-no-repeat" style={{
                  backgroundImage: `url("${wideScene.thumbnail}")`,
                  backgroundPosition: side === "왼쪽" ? "left center" : "right center",
                  backgroundSize: "max(357%, 192px) auto",
                }} />
              ) : preview && <img src={preview} alt="" className="h-full w-full object-cover" />}
            </div>
          ))}
          <div className="col-start-2 row-start-1 flex items-center justify-center border-x border-brand-100 bg-white/95 px-2 text-xs font-medium text-gray-600">
            셀러샵 본문
          </div>
        </div>
      )}

      <div role="group" aria-label={`${title} 템플릿`} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {presets.map((preset) => (
          <button
            key={preset.src}
            type="button"
            disabled={disabled}
            aria-pressed={value === preset.src}
            onClick={() => onChange(preset.src)}
            className={`overflow-hidden rounded-lg border bg-white text-left text-xs font-medium transition-colors disabled:opacity-60 ${
              value === preset.src ? "border-brand-600 text-brand-950 ring-1 ring-brand-600" : "border-gray-200 text-gray-700 hover:border-brand-500"
            }`}
          >
            <div className="relative aspect-[3/2] bg-brand-50">
              <img src={preset.thumbnail} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              {value === preset.src && <Check size={17} className="absolute right-1 top-1 rounded-full bg-brand-100 p-0.5 text-brand-950" aria-hidden="true" />}
            </div>
            <span className="block px-1.5 py-2 leading-snug sm:px-2">{preset.label}</span>
          </button>
        ))}
      </div>

      <ImageUploader
        images={value ? [value] : []}
        onChange={(images) => onChange(images[0] ?? "")}
        label="직접 등록"
        maxImages={1}
        compact
        replaceSingle
        disabled={disabled}
        onUploadingChange={onUploadingChange}
      />
      {value && (
        <button type="button" disabled={disabled} onClick={() => onChange("")} className="text-xs font-medium text-gray-600 underline underline-offset-2 hover:text-brand-800 disabled:opacity-50">
          기본 이미지로 되돌리기
        </button>
      )}
    </section>
  );
}
