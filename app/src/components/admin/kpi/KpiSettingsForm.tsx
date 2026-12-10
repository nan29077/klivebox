"use client";
// 핵심 지표 설정(최고관리자) — 전환 인정 시간·기본 원가율·주문 1건당 물류비 (2026-12-06)
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { KpiSettings } from "@/lib/adminKpi/shared";

const FIELDS: { key: keyof KpiSettings; label: string; unit: string; help: string }[] = [
  { key: "convWindowMin", label: "전환 인정 시간", unit: "분", help: "방송 종료 후 이 시간 안에 결제해도 라방 구매로 셉니다 (기본 60분)" },
  { key: "defaultCostRate", label: "기본 원가율", unit: "%", help: "원가를 넣지 않은 상품은 공급가 × 이 비율을 원가로 봅니다 (0이면 원가 0원으로 계산)" },
  { key: "shipCostMain", label: "일반 주문 물류비", unit: "원/건", help: "셀러샵 주문 1건당 물류비 (본사 공급 상품이 들어 있는 주문)" },
  { key: "shipCostMall", label: "K 브랜드몰 물류비", unit: "원/건", help: "K 브랜드몰 주문 1건당 물류비" },
];

export default function KpiSettingsForm({ initial }: { initial: KpiSettings }) {
  const router = useRouter();
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(FIELDS.map((f) => [f.key, String(initial[f.key])])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-3"
      data-testid="kpi-settings-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          const r = await fetch("/api/admin/kpi/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d?.error || "저장하지 못했어요.");
          setMsg({ ok: true, text: "저장했어요. 지표를 다시 계산합니다." });
          await fetch("/api/admin/kpi?force=1", { cache: "no-store" }).catch(() => null);
          router.refresh();
        } catch (err: any) {
          setMsg({ ok: false, text: err?.message || "저장하지 못했어요." });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="text-[12px] font-semibold text-gray-700">{f.label}</span>
            <span className="mt-1 flex items-center gap-1.5">
              <input
                inputMode="decimal"
                value={v[f.key]}
                onChange={(e) => setV((p) => ({ ...p, [f.key]: e.target.value }))}
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-[13px] focus:border-gray-400 focus:outline-none"
                data-testid={`kpi-setting-${f.key}`}
              />
              <span className="flex-shrink-0 text-[12px] text-gray-500">{f.unit}</span>
            </span>
            <span className="mt-1 block text-[10px] text-gray-400">{f.help}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center justify-end gap-3">
        {msg && <span className={`text-[12px] ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</span>}
        <button type="submit" disabled={busy} className="rounded-lg bg-gray-900 px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50" data-testid="kpi-settings-save">
          {busy ? "저장 중…" : "설정 저장"}
        </button>
      </div>
    </form>
  );
}
