"use client";

import { useId } from "react";
import { Truck } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { liveShippingData, parseLiveShipping, type LiveShipping } from "@/lib/live/liveShipping";

export type { LiveShipping };
export type ShippingDraft = { shippingFee: number | null; freeShippingThreshold: number | null };
export type ShippingForm = {
  mode: "" | "free" | "paid" | "conditional";
  fee: string;
  threshold: string;
};

/** 배송비 미설정과 무료배송(0원)을 구분한다. */
export function shippingForm(value?: ShippingDraft | null): ShippingForm {
  if (!value || (value.shippingFee == null && value.freeShippingThreshold == null)) {
    return { mode: "", fee: "", threshold: "" };
  }
  const { shippingFee, freeShippingThreshold } = value;
  return {
    mode: freeShippingThreshold != null ? "conditional" : shippingFee === 0 ? "free" : "paid",
    fee: shippingFee != null && shippingFee > 0 ? String(shippingFee) : "",
    threshold: freeShippingThreshold == null ? "" : String(freeShippingThreshold),
  };
}

// 붙여넣은 "3,000"은 받되, 음수나 소수에서 부호·점을 떼어 다른 금액으로 저장하지 않는다.
function amount(text: string) {
  const s = text.trim();
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s) ? Number(s.replace(/,/g, "")) : NaN;
}

export function parseShipping(form: ShippingForm):
  | { ok: true; value: LiveShipping & { freeShipping: boolean } }
  | { ok: false; error: string } {
  if (!form.mode) return { ok: false, error: "배송 방식을 선택해 주세요." };
  const shippingFee = form.mode === "free" ? 0 : amount(form.fee);
  if (form.mode !== "free" && !(shippingFee >= 1)) {
    return { ok: false, error: "배송비를 1원 이상 입력하거나 무료배송을 선택해 주세요." };
  }
  const freeShippingThreshold = form.mode === "conditional" ? amount(form.threshold) : null;
  try {
    return { ok: true, value: liveShippingData(parseLiveShipping({ shippingFee, freeShippingThreshold })) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "배송비와 무료배송 기준을 확인해 주세요." };
  }
}

export function describeShipping({ shippingFee, freeShippingThreshold }: LiveShipping) {
  if (shippingFee === 0) return "무료배송";
  const price = formatPrice(shippingFee);
  return freeShippingThreshold ? `${price} · ${formatPrice(freeShippingThreshold)} 이상 무료배송` : price;
}

const OPTIONS = [
  ["free", "무료배송"],
  ["paid", "유료배송"],
  ["conditional", "조건부 무료배송"],
] as const;

export default function LiveShippingField({ value, onChange, disabled, label = "배송 방식", error }: {
  value: ShippingForm;
  onChange: (value: ShippingForm) => void;
  disabled?: boolean;
  label?: string;
  error?: string;
}) {
  const id = useId();
  const conditional = value.mode === "conditional";
  const input = "input-field mt-1 h-11 min-w-0 bg-white px-2.5 !text-base font-medium tabular-nums text-gray-900 disabled:opacity-60";
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={error ? id : undefined}
      data-testid="live-shipping-field"
      className="min-w-0 break-keep text-[13px] text-gray-700"
    >
      <legend className="flex items-center gap-1.5 font-bold text-gray-900">
        <Truck size={16} className="shrink-0 text-brand-600" aria-hidden="true" /> {label}
      </legend>
      <div className="mt-2 grid grid-cols-[1fr_1fr_1.4fr] gap-1.5">
        {OPTIONS.map(([mode, title]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={value.mode === mode}
            onClick={() => onChange({ ...value, mode })}
            className="min-h-11 min-w-0 rounded-xl border border-gray-200 bg-white px-1 py-2 text-xs font-bold leading-snug text-gray-600 hover:border-brand-300 focus-visible:outline-brand-600 disabled:opacity-60 aria-pressed:border-brand-600 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-brand-600 sm:text-[13px]"
          >
            {title}
          </button>
        ))}
      </div>
      {(value.mode === "paid" || conditional) && (
        <div className={conditional ? "mt-3 grid grid-cols-2 gap-2" : "mt-3"}>
          <label className="block min-w-0 text-xs font-semibold">
            배송비(원)
            <input
              className={input}
              inputMode="numeric"
              name="shippingFee"
              placeholder="예: 3000"
              value={value.fee}
              onChange={e => onChange({ ...value, fee: e.target.value })}
            />
          </label>
          {conditional && (
            <label className="block min-w-0 text-xs font-semibold">
              무료배송 기준(원)
              <input
                className={input}
                inputMode="numeric"
                name="freeShippingThreshold"
                placeholder="예: 50000"
                value={value.threshold}
                onChange={e => onChange({ ...value, threshold: e.target.value })}
              />
            </label>
          )}
        </div>
      )}
      {conditional && <p className="mt-1.5 text-xs leading-relaxed text-gray-600">상품 금액이 기준 이상이면 배송비가 무료예요.</p>}
      {error && <p id={id} role="alert" className="mt-2 text-xs font-medium leading-relaxed text-red-600">{error}</p>}
    </fieldset>
  );
}
