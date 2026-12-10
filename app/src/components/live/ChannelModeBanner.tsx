"use client";
// 채널 방송실 세션 띠 (2026-12-08, K 라이브 박스) — 파트너·에이전시가 방송실에 들어와 있을 때 셀러 화면 위에 보인다
import { useState } from "react";
import { signIn } from "next-auth/react";

export default function ChannelModeBanner({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const back = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/live-channel/exit", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "돌아가지 못했어요.");
      const res = await signIn("channel", { token: j.token, redirect: false });
      if (!res?.ok || res.error) throw new Error("돌아가지 못했어요. 다시 로그인해 주세요.");
      window.location.href = j.href || "/";
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-[#0050c8] px-4 py-3 text-white" data-testid="channel-mode-banner">
      <p className="flex-1 text-sm font-semibold">{label} — 채널 방송실에서 방송하는 중이에요. 매출은 채널 것이에요.</p>
      {err && <p className="text-xs text-rose-100">{err}</p>}
      <button className="rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-[#0050c8] disabled:opacity-60" disabled={busy} onClick={back} data-testid="channel-mode-exit">
        채널로 돌아가기
      </button>
    </div>
  );
}
