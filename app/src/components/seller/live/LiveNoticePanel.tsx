"use client";

import { useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

/**
 * 라이브 알림톡 나눠 보내기 패널(2026-12-16, 인수인계 A6)
 *  · 방송 전: 알림톡 대상 수(신청·구매·대문 로그인·구독자와 알림 받기)와 잔액을 미리 보여 준다. 잔액이 모자라면 먼저 보낼 수와 남는 수를 알려 준다
 *  · 방송 중: 보낸 수 / 남은 수, 잔액 부족으로 멈춤 여부. [이어서 보내기]·[그만 보내기]
 *  · '충전하면 자동으로 이어 보내기' 스위치
 */
type Overview = {
  status: string;
  plan: { state: "IDLE" | "RUNNING" | "WAITING_BALANCE" | "DONE" | "STOPPED" | "FAILED"; autoResume: boolean; reason: string | null };
  counts: { total: number; pending: number; sent: number; failed: number; skipped: number };
  expected: { total: number; reminder: number; buyer: number; viewer: number; follower: number } | null;
  balance: number;
  batch: number;
};

const n = (v: number) => v.toLocaleString("ko-KR");

export default function LiveNoticePanel({ liveId, status }: { liveId: string; status: string }) {
  const links = useRoomLinks();
  const toast = useToast();
  const isLive = status === "LIVE";
  const [open, setOpen] = useState(isLive);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await roomFetch(`/api/seller/live/notice?liveId=${encodeURIComponent(liveId)}`, { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } catch { /* 다음에 다시 */ } finally { setLoading(false); }
  }, [liveId]);

  useEffect(() => { if (open) void load(); }, [open, load, status]);
  // 방송 중 보내는 동안은 30초마다 새로 읽는다
  const active = isLive && !!data && data.counts.pending > 0 && (data.plan.state === "RUNNING" || data.plan.state === "WAITING_BALANCE");
  useEffect(() => {
    if (!open || !active) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => clearInterval(t);
  }, [open, active, load]);

  const post = async (action: string, extra: Record<string, unknown> = {}) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await roomFetch("/api/seller/live/notice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId, action, ...extra }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(body.error || "처리하지 못했어요."); await load(); return; }
      setData(body);
      if (action === "resume") toast.success("남은 알림톡을 이어서 보내고 있어요.");
      if (action === "stop") toast.success("남은 알림톡은 보내지 않아요.");
    } catch { toast.error("처리 결과를 확인하지 못했어요."); } finally { setBusy(false); }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 text-[11px] font-semibold text-gray-500 underline underline-offset-2 hover:text-gray-700">
        방송 알림톡 대상·잔액 미리 보기
      </button>
    );
  }

  if (!data) {
    return (
      <p className="mt-1.5 flex items-center gap-1 text-[11px] text-gray-400">
        {loading ? <><Loader2 size={11} className="animate-spin" /> 알림톡 대상을 확인하고 있어요</> : "알림톡 대상을 불러오지 못했어요."}
      </p>
    );
  }

  const { counts, expected, balance, plan } = data;
  const sentSoFar = counts.sent;
  const showProgress = counts.total > 0 && isLive;
  const target = expected?.total ?? 0;
  const short = !showProgress && target > balance;
  const autoToggle = (
    <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-gray-600">
      <input type="checkbox" className="h-3.5 w-3.5 accent-brand-600" checked={plan.autoResume} disabled={busy}
        onChange={(e) => void post("auto_resume", { value: e.target.checked })} />
      잔액을 충전하면 남은 알림톡을 자동으로 이어 보내기
    </label>
  );

  return (
    <div className="mt-1.5 rounded-lg border border-yellow-200 bg-yellow-50/60 px-3 py-2 text-[11px] leading-relaxed text-gray-700" data-testid="live-notice-panel">
      {showProgress ? (
        <>
          <p className="font-bold text-gray-800">
            방송 알림톡 · 보냄 {n(sentSoFar)}명 / 전체 {n(counts.total)}명
            {counts.pending > 0 && <span className="text-amber-700"> · 남음 {n(counts.pending)}명</span>}
            <span className="font-semibold text-gray-500"> · 잔액 {n(balance)}건</span>
          </p>
          {plan.state === "RUNNING" && counts.pending > 0 && <p>1분마다 {n(data.batch)}명씩 이어서 보내고 있어요.</p>}
          {plan.state === "WAITING_BALANCE" && (
            <p className="font-semibold text-amber-800">
              잔액이 부족해 멈췄어요. {plan.autoResume ? "충전하면 1분 안에 자동으로 이어서 보내요." : "충전한 뒤 [이어서 보내기]를 눌러 주세요."}{" "}
              <Link href={links.tool("alimtalk")} className="underline underline-offset-2">알림톡 충전하기</Link>
            </p>
          )}
          {plan.state === "FAILED" && <p className="font-semibold text-red-700">보내지 못했어요: {plan.reason}</p>}
          {plan.state === "STOPPED" && counts.pending > 0 && <p className="text-gray-500">{plan.reason}</p>}
          {plan.state === "DONE" && <p className="text-green-700">모두 보냈어요.</p>}
          {(counts.skipped > 0 || counts.failed > 0) && (
            <p className="text-gray-500">수신 거부·방송 종료로 건너뜀 {n(counts.skipped)}명{counts.failed > 0 ? ` · 확인 불가 ${n(counts.failed)}명` : ""}</p>
          )}
          {counts.pending > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {plan.state !== "RUNNING" && (
                <button type="button" disabled={busy} onClick={() => void post("resume")} className={buttonClass("primary", "sm", { className: "h-8 px-3 text-[11px]" })}>
                  {busy ? <Loader2 size={11} className="animate-spin" /> : null} 이어서 보내기
                </button>
              )}
              {plan.state !== "STOPPED" && (
                <button type="button" disabled={busy} onClick={() => void post("stop")} className={buttonClass("secondary", "sm", { className: "h-8 px-3 text-[11px]" })}>
                  그만 보내기
                </button>
              )}
            </div>
          )}
          {counts.pending > 0 && autoToggle}
        </>
      ) : (
        <>
          <p className="font-bold text-gray-800">
            방송 알림톡 대상 {n(target)}명 <span className="font-semibold text-gray-500">· 잔액 {n(balance)}건</span>
          </p>
          {expected && target > 0 && (
            <p className="text-gray-500">
              보내는 순서: 방송 알림 신청 {n(expected.reminder)} → 구매한 사람 {n(expected.buyer)} → 라이브 대문 로그인 {n(expected.viewer)} → 구독자·알림 받기 {n(expected.follower)}
            </p>
          )}
          {target === 0 && <p className="text-gray-500">지금은 알림톡 수신에 동의한 대상이 없어요.</p>}
          {short && (
            <p className="font-semibold text-amber-800">
              잔액이 {n(target - balance)}건 모자라요. 방송을 시작하면 {n(balance)}명에게 먼저 보내고, 나머지는 충전하면 이어서 보내요.{" "}
              <Link href={links.tool("alimtalk")} className="underline underline-offset-2">알림톡 충전하기</Link>
            </p>
          )}
          {target > 0 && autoToggle}
        </>
      )}
    </div>
  );
}
