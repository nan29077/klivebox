"use client";

import { useState } from "react";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { roomFetch } from "@/lib/live/roomClient";
import LiveShippingField, { describeShipping, parseShipping, shippingForm, type LiveShipping, type ShippingDraft } from "./LiveShippingField";

/** 기본 배송비, 등록 전 확인, 이미 등록된 상품 모두 같은 입력과 검사를 쓴다. */
export function LiveShippingEditor({ value, onApply, onCancel, action, label }: {
  value: ShippingDraft | null;
  onApply: (value: LiveShipping) => Promise<void> | void;
  onCancel: () => void;
  action: string;
  label: string;
}) {
  const [form, setForm] = useState(() => shippingForm(value));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    const parsed = parseShipping(form);
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    try {
      const { shippingFee, freeShippingThreshold } = parsed.value;
      await onApply({ shippingFee, freeShippingThreshold });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 text-left text-gray-900" data-testid="live-shipping-editor">
      <LiveShippingField label={label} value={form} onChange={next => { setError(""); setForm(next); }} disabled={busy} error={error} />
      <div className="flex gap-2">
        <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>취소</Button>
        <Button size="lg" onClick={save} loading={busy} className="flex-1">{action}</Button>
      </div>
    </div>
  );
}

export default function ShippingDefaults({ value, onSaved }: {
  value: LiveShipping | null;
  onSaved: (value: LiveShipping) => void;
}) {
  const [editing, setEditing] = useState(false);
  const toast = useToast();
  const save = async (next: LiveShipping) => {
    const res = await roomFetch("/api/seller/live/assistant/command", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_shipping_defaults", ...next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.shippingDefaults) throw new Error(data.error || "기본 배송비를 저장하지 못했어요.");
    onSaved(data.shippingDefaults);
    setEditing(false);
    toast.success("다음 등록부터 새 기본 배송비를 적용해요.");
  };
  return (
    <div className="min-w-0 break-keep" data-testid="assistant-shipping-defaults">
      <h2 className="flex items-center gap-2 text-base font-extrabold"><Truck size={19} className="text-brand-600" aria-hidden="true" /> 기본 배송비</h2>
      <p className="mb-3 mt-2 text-[13px] leading-relaxed text-gray-600">
        저장한 배송 조건은 말로 등록할 때 배송비를 생략하면 자동으로 적용해요. 빠른 등록에도 같은 조건을 사용해요. 이미 등록한 상품은 방송 상품 관리에서 바꿀 수 있어요.
      </p>
      {editing ? (
        <LiveShippingEditor label="기본 배송 조건" value={value} action="기본 배송비 저장" onApply={save} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-brand-50 pl-3 pr-1 text-sm font-bold text-brand-800">
          <span className="py-2">{value ? describeShipping(value) : "배송 조건을 설정해 주세요."}</span>
          <button type="button" className="min-h-11 shrink-0 rounded-xl px-2 font-bold text-brand-700 hover:underline" onClick={() => setEditing(true)}>변경</button>
        </div>
      )}
    </div>
  );
}
