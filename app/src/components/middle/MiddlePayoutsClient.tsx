"use client";
// 파트너 › 정산·출금 (2026-12-04, K 라이브 박스)
//  정산 예정(확정일 전) → 정산 확정(출금 가능) → 출금 신청 → 최고관리자 지급
//  정산액 = 셀러와 나눈 우리 몫 + 본사 추가 수수료 − 소속 에이전시 몫 + 우리가 보낸 주문의 배송비
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";

type State = {
  ruleText: string;
  ruleOwn: boolean;
  scheduled: number;
  confirmed: number;
  paid: number;
  inProgress: number;
  withdrawable: number;
  deficit: number;
  bank: { bankName: string | null; accountMasked: string | null; accountHolder: string | null };
  history: { id: string; label: string; amount: number; status: string; isRequest: boolean; memo: string | null; createdAt: string; paidAt: string | null }[];
};
const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const STATUS: Record<string, { t: string; c: string }> = {
  PENDING: { t: "처리 대기", c: "bg-amber-50 text-amber-700" },
  APPROVED: { t: "처리 중", c: "bg-blue-50 text-blue-700" },
  CALCULATED: { t: "처리 중", c: "bg-blue-50 text-blue-700" },
  PAID: { t: "지급 완료", c: "bg-emerald-50 text-emerald-700" },
  REJECTED: { t: "반려", c: "bg-rose-50 text-rose-700" },
};

export default function MiddlePayoutsClient() {
  const { appAlert, appConfirm } = useAppDialog();
  const [d, setD] = useState<State | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/middle/payouts", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      setD(j);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const request = async () => {
    if (!d || busy) return;
    if (!(await appConfirm({ title: "출금 신청", message: `출금 가능 금액 ${won(d.withdrawable)}을 신청할까요?\n최고관리자가 확인 후 등록된 계좌로 보내 드려요.`, confirmText: "신청하기" }))) return;
    setBusy(true);
    try {
      const r = await fetch("/api/middle/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "신청하지 못했어요.");
      setD(j.state);
      await appAlert("출금을 신청했어요.");
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>;
  const pendingReq = d.history.some((h) => h.isRequest && ["PENDING", "APPROVED", "CALCULATED"].includes(h.status));
  // 출금 신청 버튼을 못 누르는 이유 안내 (2026-12-05)
  const blockReason = pendingReq
    ? "처리 중인 출금 신청이 끝나면 다시 신청할 수 있어요."
    : !d.bank.bankName
      ? "받을 계좌를 먼저 넣어 주세요."
      : d.withdrawable < 1000
        ? "출금 가능 금액이 1,000원 이상일 때 신청할 수 있어요."
        : "";
  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="middle-payouts">
      <div>
        <h1 className="text-xl font-bold text-gray-900">정산·출금</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-600">
          확정일 전에는 정산 예정 금액으로 보이고, 확정일(낮 12시)이 지나면 출금 가능 금액이 돼요. 정산 확정일: <b>{d.ruleText}</b>
          {d.ruleOwn ? " (우리에게만 정한 값)" : ""}
        </p>
        <p className="mt-1 text-[12px] text-gray-500">정산액 = 셀러와 나눈 우리 몫 + 본사 추가 수수료 − 소속 에이전시 몫 + 우리가 보낸 주문의 배송비</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["정산 예정", d.scheduled, "text-gray-900"],
          ["정산 확정(누적)", d.confirmed, "text-gray-900"],
          ["지급 완료(누적)", d.paid, "text-gray-500"],
          ["출금 가능", d.withdrawable, "text-[#0050c8]"],
        ].map(([label, v, c]) => (
          <div key={label as string} className="rounded-2xl border border-gray-200 bg-white p-4">
            <p className="text-[11px] text-gray-500">{label}</p>
            <p className={`mt-1 text-lg font-bold ${c}`} data-testid={`payout-${label}`}>{won(v as number)}</p>
          </div>
        ))}
      </div>
      {d.inProgress > 0 && <p className="text-[12px] text-amber-700">출금 처리 중 {won(d.inProgress)}</p>}
      {d.deficit > 0 && <p className="rounded-xl bg-amber-50 px-4 py-2 text-[12px] text-amber-800">취소 등으로 이미 받은 금액이 확정 금액보다 {won(d.deficit)} 많아요. 다음 정산에서 먼저 차감돼요.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4">
        <p className="text-[13px] text-gray-600">
          받을 계좌: {d.bank.bankName ? `${d.bank.bankName} ${d.bank.accountMasked ?? ""} ${d.bank.accountHolder ?? ""}` : <Link href="/middle/settings" className="font-semibold text-[#0050c8] underline">설정에서 계좌 넣기</Link>}
        </p>
        <button className="rounded-lg bg-[#0050c8] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" data-strong="" disabled={busy || d.withdrawable < 1000 || pendingReq || !d.bank.bankName} onClick={request} data-testid="payout-request">
          {pendingReq ? "출금 처리 중" : "출금 신청"}
        </button>
        {blockReason && <p className="w-full text-right text-[12px] text-gray-500" data-testid="payout-block-reason">{blockReason}</p>}
      </div>
      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <p className="text-sm font-bold text-gray-900">출금·지급 내역</p>
        {d.history.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-500">아직 내역이 없어요.</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-50">
            {d.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <p className="font-semibold text-gray-900">{h.label}</p>
                  <p className="text-[11px] text-gray-500">{new Date(h.createdAt).toLocaleDateString("ko-KR")}{h.paidAt ? ` · 지급 ${new Date(h.paidAt).toLocaleDateString("ko-KR")}` : ""}{h.memo ? ` · ${h.memo}` : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  <b>{won(h.amount)}</b>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS[h.status]?.c ?? "bg-gray-100 text-gray-600"}`}>{STATUS[h.status]?.t ?? h.status}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-[12px] text-gray-500">주문별 정산 내역은 <Link href="/middle/settlements" className="font-semibold text-[#0050c8] underline">마진 정산</Link>에서 볼 수 있어요.</p>
    </div>
  );
}
