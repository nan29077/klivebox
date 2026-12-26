import {MotionPicker} from "./StickerStudio";
import { alertShapes, type AlertShape, type Motion } from "@/lib/stickerMotion";
import { Check, ExternalLink, Sparkles } from "lucide-react";
import PurchaseAlertContent from "@/components/shared/PurchaseAlertContent";
import { Button } from "@/components/ui/Button";
import { DEFAULT_STICKER, getPurchaseSticker, GIFT_STICKER, PURCHASE_STICKERS } from "@/lib/purchaseOverlayDesign";

interface Props {
  motion:Motion; shape: AlertShape; setShape: (v: AlertShape) => void; changed:boolean; photo:string; setMotion:(v:Motion)=>void; children?:React.ReactNode;
  value: string;
  saved: string;
  disabled: boolean;
  saving: boolean;
  previewUrl: string;
  onChange: (id: string) => void;
  onSave: () => void;
}

export default function PurchaseOverlayDesignPicker({ value, motion, shape, setShape, changed, photo, setMotion, children, saved, disabled, saving, previewUrl, onChange, onSave }: Props) {
  const selected = getPurchaseSticker(value);
  return (
    <section aria-labelledby="purchase-design-heading" className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4">
      <div>
        <h3 id="purchase-design-heading" className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Sparkles aria-hidden="true" size={15} className="text-brand-600" /> 구매 알림 디자인
        </h3>
        <p className="mt-1 break-keep text-xs leading-relaxed text-gray-600">저장하면 기존 OBS 주소에 바로 적용돼요.</p>
      </div>
      <figure className="overflow-hidden rounded-xl border border-brand-100">
        <div aria-hidden="true" className="bg-[#101c36] bg-[radial-gradient(ellipse_at_bottom,#193b76,transparent_75%)] px-2 py-5">
          <PurchaseAlertContent settings={motion} sticker={selected.src} purchase={{ name: "송이팬", product: "블랙 오버핏 티셔츠" }} preview shape={shape} />
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 bg-brand-50 px-3 py-2.5 text-xs">
          <span aria-live="polite" className="font-bold text-gray-900">{selected.label}</span>
          <a href={previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline">
            알림으로 미리보기 <ExternalLink aria-hidden="true" size={12} />
          </a>
        </figcaption>
      </figure>
      <fieldset disabled={disabled} className="min-w-0">
        <legend className="mb-2 text-sm font-bold text-gray-900">알림 모양</legend>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {alertShapes.map(([id, label, desc]) => (
            <label key={id} className={disabled ? "cursor-wait" : "cursor-pointer"}>
              <input type="radio" className="peer sr-only" name="purchase-shape" value={id} checked={shape === id} onChange={() => setShape(id)} />
              <span className="flex h-full flex-col overflow-hidden rounded-xl border border-gray-200 bg-white transition-colors hover:border-brand-400 peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-checked:ring-1 peer-checked:ring-brand-600 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600">
                <span aria-hidden="true" className="flex h-[104px] items-center justify-center overflow-hidden bg-[#33415f] px-1">
                  <span className="block shrink-0" style={{ zoom: 0.72 }}>
                    <PurchaseAlertContent compact settings={{ motion: "none", speed: 1 }} sticker={selected.src} purchase={{ name: "송이팬", product: id === "card" ? null : "블랙 티셔츠" }} shape={id} />
                  </span>
                </span>
                <span className="px-2 py-2">
                  <span className="flex items-center gap-1 text-xs font-bold text-gray-900">
                    {label}{shape === id && <Check aria-hidden="true" size={13} strokeWidth={3} className="text-brand-600" />}
                  </span>
                  <span className="mt-0.5 block break-keep text-[11px] leading-snug text-gray-500">{desc}</span>
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {children}
      <fieldset disabled={disabled} className="grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        <legend className="sr-only">구매 알림 스티커 선택</legend>
        {[...(photo?[getPurchaseSticker(photo)]:[]), DEFAULT_STICKER, ...PURCHASE_STICKERS].map((sticker) => (
          <label key={sticker.id} className={`group relative ${sticker.id ? "" : "col-span-2"} ${disabled ? "cursor-wait" : "cursor-pointer"}`}>
            <input
              type="radio"
              className="peer sr-only"
              name="purchase-sticker"
              value={sticker.id}
              checked={value === sticker.id}
              onChange={() => onChange(sticker.id)}
            />
            <span className="flex h-full min-h-[104px] flex-col items-center justify-center gap-2 rounded-xl border border-gray-200 bg-[#f8faff] px-1 py-2.5 text-center text-gray-800 transition-colors group-hover:border-brand-400 peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-checked:text-brand-700 peer-checked:ring-1 peer-checked:ring-brand-600 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600">
              <span className="flex justify-center drop-shadow-sm motion-safe:transition-transform motion-safe:group-hover:-translate-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={sticker.src} width={60} height={60} alt="" className="h-14 w-14 object-contain sm:h-[60px] sm:w-[60px]" />
                {!sticker.id && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={GIFT_STICKER.src} width={60} height={60} alt="" className="-ml-2 h-14 w-14 rotate-6 object-contain sm:h-[60px] sm:w-[60px]" />
                )}
              </span>
              <span className="break-keep text-[11px] font-semibold leading-tight sm:text-xs">
                {sticker.label}{!sticker.id && " · 번갈아 표시"}
              </span>
              {value === sticker.id && (
                <span className="absolute right-1 top-1 rounded-full bg-brand-600 p-0.5 text-white">
                  <Check aria-hidden="true" size={12} strokeWidth={3} />
                </span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <MotionPicker value={motion} onChange={setMotion}/>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500">적용 중 <strong className="ml-1 text-gray-800">{getPurchaseSticker(saved).label}</strong></p>
        <Button size="sm" onClick={onSave} disabled={disabled || !changed} loading={saving}>디자인 저장</Button>
      </div>
    </section>
  );
}
