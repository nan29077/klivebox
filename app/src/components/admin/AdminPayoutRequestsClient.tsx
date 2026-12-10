"use client";
// 최고관리자 › 파트너·에이전시 출금 요청 (2026-12-04, K 라이브 박스)
//  파트너·에이전시가 출금 가능 금액(정산 확정분) 안에서 신청 → 계좌로 보낸 뒤 '지급 완료' / 사유와 함께 '반려'(금액은 다시 출금 가능으로)
//  셀러 출금은 기존 '정산 관리', K 브랜드몰 셀러 출금은 기존 화면 그대로.
import { useCallback, useEffect, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";

type Req = {
  id: string;
  name: string;
  sub: string;
  amount: number;
  status: "REQUESTED" | "PAID" | "REJECTED";
  bank: string;
  requestedAt: string;
  processedAt: string | null;
  rejectReason: string | null;
};
const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const BADGE: Record<string, string> = { REQUESTED: "bg-amber-50 text-amber-700", PAID: "bg-emerald-50 text-emerald-700", REJECTED: "bg-rose-50 text-rose-700" };
const LABEL: Record<string, string> = { REQUESTED: "처리 대기", PAID: "지급 완료", REJECTED: "반려" };

export default function AdminPayoutRequestsClient() {
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const [status, setStatus] = useState<"REQUESTED" | "ALL">("REQUESTED");
  const [data, setData] = useState<{ partners: Req[]; agencies: Req[]; agencyReady: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/payout-requests?status=${status}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      const bank = (x: any) => [x.bankName, x.accountNumber, x.accountHolder].filter(Boolean).join(" ") || "-";
      setData({
        agencyReady: j.agencyReady,
        partners: j.partners.map((x: any) => ({ id: x.id, name: x.partnerName, sub: "파트너", amount: x.amount, status: x.status, bank: x.legacyBank != null ? `이전 신청 기록 · ${x.legacyBank || "계좌 미기록"} (전체 계좌 별도 확인)` : bank(x), requestedAt: x.requestedAt, processedAt: x.processedAt, rejectReason: x.rejectReason })),
        agencies: j.agencies.map((x: any) => ({ id: x.id, name: x.agencyName, sub: x.partnerName ? `파트너 소속 · ${x.partnerName}` : `에이전시 · ${x.agencyCode}`, amount: x.amount, status: x.status, bank: bank(x), requestedAt: x.requestedAt, processedAt: x.processedAt, rejectReason: x.rejectReason })),
      });
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [status]);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async (type: "PARTNER" | "AGENCY", r: Req, action: "PAID" | "REJECTED") => {
    if (busy) return;
    let reason = "";
    if (action === "PAID") {
      if (!(await appConfirm({ title: "지급 완료", message: `${r.name}에 ${won(r.amount)}을 보냈나요?\n계좌: ${r.bank}`, confirmText: "지급 완료" }))) return;
    } else {
      const v = await appPrompt({ title: "반려", message: "반려 사유를 적어 주세요. 금액은 다시 출금 가능 금액으로 돌아가요.", placeholder: "반려 사유", required: true, confirmText: "반려" });
      if (v === null) return;
      reason = v;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/payout-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, id: r.id, action, reason }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "처리하지 못했어요.");
      await load();
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const List = ({ title, type, rows }: { title: string; type: "PARTNER" | "AGENCY"; rows: Req[] }) => (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <p className="text-sm font-bold text-gray-900">{title} {rows.length}건</p>
      {rows.length === 0 ? (
        <p className="py-5 text-center text-[13px] text-gray-500">{status === "REQUESTED" ? "처리할 출금 신청이 없어요." : "내역이 없어요."}</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-50">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm" data-testid={`payout-req-${type.toLowerCase()}`}>
              <div className="min-w-0">
                <p className="font-semibold text-gray-900">{r.name} <span className="text-[11px] font-normal text-gray-500">{r.sub}</span></p>
                <p className="text-[11px] text-gray-500">신청 {new Date(r.requestedAt).toLocaleString("ko-KR")} · 계좌 {r.bank}{r.rejectReason ? ` · 반려 사유: ${r.rejectReason}` : ""}</p>
              </div>
              <div className="flex items-center gap-2">
                <b>{won(r.amount)}</b>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${BADGE[r.status]}`}>{LABEL[r.status]}</span>
                {r.status === "REQUESTED" && (
                  <>
                    <button className="rounded-lg bg-[#0050c8] px-3 py-1.5 text-[12px] font-semibold text-white" data-strong="" disabled={busy} onClick={() => decide(type, r, "PAID")}>지급 완료</button>
                    <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-[12px] font-semibold text-gray-700" disabled={busy} onClick={() => decide(type, r, "REJECTED")}>반려</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5" data-testid="admin-payout-requests">
      <div>
        <h1 className="text-xl font-bold text-gray-900">파트너·에이전시 출금 요청</h1>
        <p className="mt-1 text-sm text-gray-600">정산 확정일이 지난 금액 안에서 신청한 출금이에요. 계좌로 보낸 뒤 ‘지급 완료’를 눌러 주세요. 확정일은 정산·출금 › 정산 확정일에서 바꿔요.</p>
      </div>
      <div className="flex gap-1.5">
        {(["REQUESTED", "ALL"] as const).map((s) => (
          <button key={s} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${status === s ? "bg-[#0050c8] text-white" : "bg-gray-100 text-gray-600"}`} data-strong={status === s ? "" : undefined} onClick={() => setStatus(s)}>
            {s === "REQUESTED" ? "처리 대기" : "전체 내역"}
          </button>
        ))}
      </div>
      {err && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>}
      {!data ? (
        <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>
      ) : (
        <>
          <List title="파트너 출금 요청" type="PARTNER" rows={data.partners} />
          {!data.agencyReady && <p className="rounded-xl bg-amber-50 px-4 py-2 text-[12px] text-amber-800">에이전시 출금 표가 아직 DB 에 없어요(배포 안내의 추가 SQL 실행 전).</p>}
          <List title="에이전시 출금 요청" type="AGENCY" rows={data.agencies} />
        </>
      )}
    </div>
  );
}
