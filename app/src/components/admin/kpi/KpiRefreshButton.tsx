"use client";
// 핵심 지표 새로 계산(1시간 캐시 무시) — 2026-12-06
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function KpiRefreshButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      {err && <span className="text-[11px] text-red-500">{err}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            const r = await fetch("/api/admin/kpi?force=1", { cache: "no-store" });
            if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || "다시 계산하지 못했어요.");
            router.refresh();
          } catch (e: any) {
            setErr(e?.message || "다시 계산하지 못했어요.");
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        data-testid="kpi-refresh"
      >
        {busy ? "계산 중…" : "지금 다시 계산"}
      </button>
    </span>
  );
}
