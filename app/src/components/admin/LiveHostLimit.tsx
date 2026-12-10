"use client";
// 최고관리자 › 파트너·에이전시 라이브 채널 동시 방송 수 (2026-12-08, K 라이브 박스) — 목록 행마다 작게 붙인다
import { useEffect, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";

type Limits = { ready: boolean; defaultMax: number; maxLimit: number; limits: { hostType: string; hostId: string; maxConcurrent: number }[] };
let shared: Promise<Limits | null> | null = null;
function loadLimits(force = false): Promise<Limits | null> {
  if (!shared || force) shared = fetch("/api/admin/live-hosts", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return shared;
}

export default function LiveHostLimit({ hostType, hostId }: { hostType: "PARTNER" | "AGENCY"; hostId: string }) {
  const { appAlert, appPrompt } = useAppDialog();
  const [d, setD] = useState<Limits | null>(null);
  useEffect(() => {
    loadLimits().then(setD);
  }, []);
  if (!d?.ready) return null;
  const cur = d.limits.find((l) => l.hostType === hostType && l.hostId === hostId)?.maxConcurrent ?? d.defaultMax;
  const edit = async () => {
    const v = await appPrompt({ title: "동시 방송 수", message: `라이브 채널에서 동시에 방송할 수 있는 수예요(1~${d.maxLimit}). 방송실마다 진행 셀러·상품·송출이 따로예요.`, placeholder: `지금 ${cur}`, required: true });
    if (v == null || String(v).trim() === "") return;
    const r = await fetch("/api/admin/live-hosts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hostType, hostId, maxConcurrent: Number(v) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return appAlert(j.error || "저장하지 못했어요.");
    setD(await loadLimits(true));
  };
  return (
    <button type="button" onClick={edit} className="text-[11px] px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100" data-testid="live-host-limit">
      동시 방송 {cur}개
    </button>
  );
}
