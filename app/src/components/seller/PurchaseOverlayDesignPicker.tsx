import { Check, ExternalLink, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { getPurchaseSticker, PURCHASE_STICKERS } from "@/lib/purchaseOverlayDesign";

interface Props {
  value: string;
  saved: string;
  disabled: boolean;
  saving: boolean;
  previewUrl: string;
  onChange: (id: string) => void;
  onSave: () => void;
}

export default function PurchaseOverlayDesignPicker({value, saved, disabled, saving, previewUrl, onChange, onSave}: Props) {
  const selected = getPurchaseSticker(value);
  return (
    <section aria-labelledby="purchase-design-heading" className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4">
      <div>
        <h3 id="purchase-design-heading" className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Sparkles aria-hidden="true" size={15} className="text-brand-600" /> 구매 알림 스티커
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-gray-600">스티커를 고르고 저장하면 기존 OBS 주소에 적용돼요.</p>
      </div>
      <div className="flex items-center gap-3 rounded-xl border border-brand-100 bg-brand-50 px-3 py-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={selected.src} width={64} height={64} alt="" className="h-16 w-16 shrink-0 object-contain" />
        <div>
          <p aria-live="polite" className="text-sm font-bold text-gray-900">{selected.label}</p>
          <a href={previewUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
            알림으로 미리보기 <ExternalLink aria-hidden="true" size={12} />
          </a>
        </div>
      </div>
      <fieldset disabled={disabled} className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        <legend className="sr-only">구매 알림 스티커 선택</legend>
        {[getPurchaseSticker(""), ...PURCHASE_STICKERS].map((sticker) => (
          <label key={sticker.id} className="group relative cursor-pointer">
            <input type="radio" className="peer sr-only" name="purchase-sticker" aria-label={sticker.label}
              checked={value === sticker.id} onChange={() => onChange(sticker.id)} />
            <span className="flex min-h-[98px] h-full flex-col items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-1.5 py-2 text-center transition-colors group-hover:border-brand-400 peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-checked:ring-1 peer-checked:ring-brand-600 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sticker.src} loading="lazy" decoding="async" width={48} height={48} alt="" className="h-12 w-12 object-contain" />
              <span className="text-[11px] font-semibold leading-tight text-gray-800">{sticker.label}</span>
              {value === sticker.id && <Check aria-hidden="true" size={13} className="absolute right-1.5 top-1.5 text-brand-700" />}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex justify-end">
        <Button size="sm" onClick={onSave} disabled={disabled || value === saved} loading={saving}>스티커 저장</Button>
      </div>
    </section>
  );
}
