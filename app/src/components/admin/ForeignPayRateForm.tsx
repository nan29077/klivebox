"use client";

import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { Save, Loader2, Globe } from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import SavedPopup from "@/components/shared/SavedPopup";
import {
  ARON_CURRENCIES,
  ARON_CURRENCY_LABEL,
  ARON_CURRENCY_SYMBOL,
  type AronCurrency,
  type AronRates,
} from "@/lib/aronCurrency";

const PLACEHOLDER: Record<AronCurrency, string> = { CNY: "예: 195", USD: "예: 1400" };

/**
 * 알리·유니온(아론) 해외결제 고정환율 — 통화(CNY·USD)별.
 * 상품가(원) ÷ 이 값 = 구매자에게 청구하는 외화. 비워 둔 통화는 결제창에 나오지 않는다.
 */
export default function ForeignPayRateForm({
  initialRates,
  configured,
}: {
  initialRates: AronRates;
  /** 서버에 키·SID 가 들어 있는 통화 */
  configured: AronCurrency[];
}) {
  const { appAlert } = useAppDialog();
  const [rates, setRates] = useState<Record<AronCurrency, string>>(() => ({
    CNY: initialRates.CNY != null ? String(initialRates.CNY) : "",
    USD: initialRates.USD != null ? String(initialRates.USD) : "",
  }));
  const [saving, setSaving] = useState<AronCurrency | null>(null);
  const [saved, setSaved] = useState<AronCurrency | null>(null);
  const [showSavedPopup, setShowSavedPopup] = useState(false);

  const handleSave = async (currency: AronCurrency) => {
    setSaving(currency);
    setSaved(null);
    try {
      const res = await fetch("/api/admin/foreign-pay-rate", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currency, rate: rates[currency] === "" ? null : rates[currency] }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        await appAlert(d.error || "저장에 실패했습니다");
        return;
      }
      setRates((r) => ({ ...r, [currency]: d.rate != null ? String(d.rate) : "" }));
      setSaved(currency);
      setShowSavedPopup(true);
    } catch {
      await appAlert("저장 중 오류가 발생했습니다");
    } finally {
      setSaving(null);
    }
  };

  const missing = ARON_CURRENCIES.filter((c) => !configured.includes(c));

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4 mt-4">
      <SavedPopup show={showSavedPopup} onClose={() => setShowSavedPopup(false)} />
      <div className="flex items-center gap-2 mb-1">
        <Globe size={16} className="text-gray-700" />
        <h2 className="text-sm font-bold text-gray-900">해외결제 환율 (알리페이·유니온페이)</h2>
      </div>
      <p className="text-[11px] text-gray-400 mb-3">
        구매자는 위안화·달러 중 하나를 골라 상품가를 이 환율로 나눈 금액으로 결제합니다. 비워 둔 통화는 결제창에 나오지 않습니다.
      </p>

      {missing.length > 0 && (
        <div className="mb-3 p-2.5 rounded-lg bg-brand-50 border border-brand-100 text-[11px] text-brand-700">
          서버에 {missing.join("·")} 연동 키(ARON_SECRET_KEY·SID)가 아직 없습니다. 환율을 저장해도 키가 들어가기 전까지는 그 통화가 노출되지 않습니다.
        </div>
      )}

      <div className="space-y-4">
        {ARON_CURRENCIES.map((c) => {
          const n = parseFloat(rates[c]);
          const sample = Number.isFinite(n) && n > 0 ? (Math.round((10000 / n) * 100) / 100).toFixed(2) : null;
          return (
            <div key={c}>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[12px] text-gray-600 w-24">{ARON_CURRENCY_LABEL[c]} 1 {c} =</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={rates[c]}
                  placeholder={PLACEHOLDER[c]}
                  onChange={(e) => {
                    setSaved(null);
                    setRates((r) => ({ ...r, [c]: e.target.value }));
                  }}
                  className="w-28 text-right border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400/30"
                />
                <span className="text-[12px] text-gray-600">원</span>
                <button
                  type="button"
                  onClick={() => handleSave(c)}
                  disabled={saving !== null}
                  className="ml-1 inline-flex items-center gap-1.5 bg-gray-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
                >
                  {saving === c ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  저장
                </button>
                {saved === c && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
                    <Icon name="Check" size={14} /> 저장됨
                  </span>
                )}
              </div>
              {sample && (
                <p className="text-[10px] text-brand-600 mt-1.5">
                  10,000원 상품 → {ARON_CURRENCY_SYMBOL[c]}{sample}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
