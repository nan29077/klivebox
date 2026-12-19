"use client";

// 자체 송출 포인트 미납·남은 시간 안내(2026-12-19 구영 님 결정)
//  · 미납이 있으면 대시보드 위에 빨간 안내 + [결제하기](2026-12-20부터 카드 바로 충전 또는 계좌 입금 요청을 고르는 충전 창)
//  · showRemaining: 채널 대표 라이브 화면처럼 방송 중 남은 시간도 보여 줄 곳
// 시청자 화면에는 쓰지 않는다.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { LivePointChargeButton, LivePointChargeReturnNotice } from "@/components/shared/LivePointCharge";

type Status = { balance: number; debt: number; debtSince: string | null; minutesLeft: number | null; minStartPoints: number; live: boolean };

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" }) : "");

export function useChargeRequest() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const send = useCallback(async (kind: "charge" | "debt", url = "/api/live-points/status") => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "charge_request", kind }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) toast.success(data.message || "본사에 충전 요청을 보냈어요.");
      else toast.error(data.error || "충전 요청을 보내지 못했어요.");
    } catch {
      toast.error("충전 요청을 보내지 못했어요.");
    } finally {
      setBusy(false);
    }
  }, [busy, toast]);
  return { send, busy };
}

export default function PointDebtBanner({ showRemaining = false, liveHref }: { showRemaining?: boolean; liveHref?: string }) {
  const [st, setSt] = useState<Status | null>(null);
  const load = useCallback(() => {
    fetch("/api/live-points/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSt(d?.status ?? null))
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);
  const notice = <LivePointChargeReturnNotice onDone={load} />;
  if (!st) return notice;
  if (st.debt > 0) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800" role="alert" data-testid="point-debt-banner">
        <AlertTriangle size={16} className="shrink-0" />
        <p className="min-w-0 flex-1 basis-[240px] leading-relaxed">
          <b>자체 송출 미납 {st.debt.toLocaleString()}P</b>{st.debtSince ? ` (${date(st.debtSince)}부터)` : ""}.{" "}
          {st.live
            ? "방송은 끊지 않고 이어 가요. 방송이 끝난 뒤 결제해 주세요."
            : `결제(충전)하면 미납이 먼저 빠지고, 남은 잔액이 ${st.minStartPoints.toLocaleString()}P 이상이면 새 자체 송출 방송을 시작할 수 있어요.`}
        </p>
        {liveHref && <Link href={liveHref} className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[12px] font-bold text-red-700 ring-1 ring-red-200">방송 관리</Link>}
        <LivePointChargeButton kind="debt" label="결제하기" className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />
        {notice}
      </div>
    );
  }
  if (showRemaining && st.live && st.minutesLeft != null) {
    const low = st.minutesLeft < 30;
    return (
      <div className={`mb-4 flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-[13px] ${low ? "border-red-200 bg-red-50 text-red-800" : "border-brand-100 bg-brand-50 text-brand-900"}`} role={low ? "alert" : "status"} data-testid="point-remaining-banner">
        {low && <AlertTriangle size={16} className="shrink-0" />}
        <p className="min-w-0 flex-1 basis-[240px] leading-relaxed">
          <b>남은 방송 가능 시간 약 {st.minutesLeft.toLocaleString()}분</b> (잔액 {Math.floor(st.balance).toLocaleString()}P).
          {low ? " 포인트가 바닥나도 방송은 끊기지 않지만, 부족분은 방송이 끝난 뒤 결제해야 해요." : ""}
        </p>
        {low && <LivePointChargeButton kind="charge" label="바로 충전" className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />}
        {notice}
      </div>
    );
  }
  return notice;
}
