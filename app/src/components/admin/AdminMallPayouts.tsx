"use client";
// 정산 관리 — 몰(K 브랜드몰) 셀러 출금 신청 (2026-11-25)
// K 라이브 박스(본 사이트) 라이브 셀러 출금과 표·처리 API 를 나눠, 누가 어디서 신청했는지 구분한다.
// 처리: 승인 → (관리자가 계좌로 이체) → 지급 완료 표시 / 반려(사유 필수 → 금액은 셀러 출금 가능으로 돌아감)
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppDialog } from "@/components/shared/AppDialog";
import { MALL_NAME } from "@/lib/accountLabels";

export type AdminMallPayoutRow = {
  id: string; sellerName: string; mallName: string; amount: number; commissionAmount: number; withholdingTaxAmount: number; actualPayoutAmount: number;
  status: "REQUESTED" | "APPROVED" | "PAID" | "REJECTED"; isBusiness: boolean; bizNumber: string | null; companyName: string | null; residentMask?: string | null;
  bankName: string | null; accountNumber: string | null; accountHolder: string | null; note: string | null; requestedAt: string; processedAt: string | null;
};
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const STATUS: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: "요청됨", cls: "bg-amber-50 text-amber-700" },
  APPROVED: { label: "승인됨", cls: "bg-sky-50 text-sky-700" },
  PAID: { label: "지급완료", cls: "bg-emerald-50 text-emerald-700" },
  REJECTED: { label: "반려됨", cls: "bg-red-50 text-red-600" },
};
const FILTERS = ["all", "REQUESTED", "APPROVED", "PAID", "REJECTED"] as const;

export default function AdminMallPayouts({ rows, ready }: { rows: AdminMallPayoutRow[]; ready: boolean }) {
  const router = useRouter();
  const { appConfirm, appAlert, appPrompt } = useAppDialog();
  const pendingAction = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const list = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const sum = (s: string) => rows.filter((r) => r.status === s).reduce((a, r) => a + r.amount, 0);
  const act = async (r: AdminMallPayoutRow, action: "approve" | "pay" | "reject") => {
    if (pendingAction.current) return;
    pendingAction.current = true;
    setBusy(r.id);
    try {
      let note: string | undefined;
      if (action === "reject") {
        const reason = await appPrompt({ title: "출금 신청 반려", message: "반려 사유를 입력해 주세요. 셀러에게 그대로 보여요.", required: true, maxLength: 500, type: "warning", confirmText: "반려하기" });
        if (reason === null) return;
        note = reason;
      } else {
        if (action === "pay") {
          const res = await fetch("/api/admin/mall-payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, action: "check" }) });
          if (!res.ok) { await appAlert((await res.json()).error || "출금 가능 잔액을 확인하지 못했어요."); return; }
        }
        const ok = await appConfirm(
          action === "approve"
            ? `${r.sellerName} 출금 ${won(r.amount)}을 승인할까요?`
            : { title: "지급 완료 표시", type: "warning", confirmText: "지급완료 표시", message: `${r.bankName ?? ""} ${r.accountNumber ?? ""} (${r.accountHolder ?? "-"})\n실지급 ${won(r.actualPayoutAmount)}을 이체한 뒤 눌러 주세요.\n(이 버튼은 이체를 하지 않고 상태만 바꿔요)` },
        );
        if (!ok) return;
      }
      const res = await fetch("/api/admin/mall-payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, action, note }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) await appAlert(d.error || "처리하지 못했어요.");
      router.refresh();
    } catch {
      await appAlert("연결을 확인한 뒤 처리 상태를 새로고침해 주세요.");
      router.refresh();
    } finally {
      pendingAction.current = false;
      setBusy(null);
    }
  };
  return (
    <section id="mall-payouts" className="my-5 scroll-mt-20 overflow-hidden rounded-2xl border border-gray-100 bg-white" data-testid="admin-mall-payouts">
      {/* 2026-11-26 모바일 정리: 구분 표시를 앞에 두고 제목을 짧게(한 줄), 상태 필터는 아래 한 줄 칸 나눔 */}
      <div className="border-b border-gray-50 px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
          <span className="shrink-0 rounded-full bg-pink-50 px-2 py-0.5 text-[10px] font-semibold text-pink-700">{MALL_NAME}</span>
          <span className="truncate">셀러 출금 신청</span>
        </h2>
        <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
            K 브랜드몰·공동구매 판매 적립금 출금 · 요청 {won(sum("REQUESTED"))} · 승인 {won(sum("APPROVED"))} · 지급 누적 {won(sum("PAID"))}
        </p>
        <div className="mt-2.5 grid grid-cols-5 gap-1 rounded-xl bg-gray-100 p-1 sm:w-fit sm:grid-cols-[repeat(5,minmax(76px,auto))]" role="tablist" aria-label="출금 신청 상태">
          {FILTERS.map((f) => {
            const cnt = f === "all" ? rows.length : rows.filter((r) => r.status === f).length;
            return (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilter(f)}
                className={`flex min-w-0 flex-col items-center justify-center rounded-lg px-1 py-1.5 leading-tight transition-colors sm:flex-row sm:gap-1 ${
                  filter === f ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:text-gray-800"
                }`}
              >
                <span className="whitespace-nowrap text-[12px] font-semibold">{f === "all" ? "전체" : STATUS[f].label}</span>
                <span className={`text-[10px] font-semibold ${filter === f ? "text-gray-700" : "text-gray-400"}`}>{cnt}</span>
              </button>
            );
          })}
        </div>
      </div>
      {!ready ? (
        <p className="px-4 py-8 text-center text-xs text-gray-500">출금 표가 아직 없어요. npm run db:local 로 DB 스키마를 맞추면 이 목록이 동작해요.</p>
      ) : list.length === 0 ? (
        <p className="px-4 py-10 text-center text-xs text-gray-400">{MALL_NAME} 셀러 출금 신청이 없어요.</p>
      ) : (
        <div className="divide-y divide-gray-50">
          {list.map((r) => {
            const st = STATUS[r.status] ?? STATUS.REQUESTED;
            return (
              <div key={r.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-gray-900">{r.sellerName}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-medium ${st.cls}`}>{st.label}</span>
                      <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-medium text-gray-600">{r.isBusiness ? "사업자" : "개인"}</span>
                      <span className="text-[10px] text-gray-400">{new Date(r.requestedAt).toLocaleDateString("ko-KR")}</span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-gray-500">{r.bankName || "-"} {r.accountNumber || ""} ({r.accountHolder || "-"})</p>
                    <p className="mt-0.5 text-[11px] text-gray-400">
                      {r.isBusiness ? `상호 ${r.companyName || "-"} · 사업자번호 ${r.bizNumber || "-"}` : `개인 · 주민번호 ${r.residentMask || "미등록"} · 원천징수 3.3% 적용`} · 수수료 {won(r.commissionAmount)}{r.withholdingTaxAmount ? ` · 원천징수 ${won(r.withholdingTaxAmount)}` : ""}
                    </p>
                    {r.note && <p className={`mt-1 text-[10px] ${r.status === "REJECTED" ? "text-red-500" : "text-gray-400"}`}>{r.status === "REJECTED" ? "반려사유: " : "비고: "}{r.note}</p>}
                  </div>
                  <div className="flex-shrink-0 text-right">
                    <p className="text-base font-extrabold text-gray-900">{won(r.actualPayoutAmount)}</p>
                    <p className="text-[9px] text-gray-400">요청액 {won(r.amount)}</p>
                  </div>
                </div>
                {(r.status === "REQUESTED" || r.status === "APPROVED") && (
                  <div className="mt-3 flex items-center gap-2">
                    {r.status === "REQUESTED" && (
                      <button onClick={() => act(r, "approve")} disabled={busy !== null} className="flex-1 rounded-lg bg-blue-50 py-2 text-[12px] font-bold text-blue-600 hover:bg-blue-100 disabled:opacity-50">승인</button>
                    )}
                    <button onClick={() => act(r, "pay")} disabled={busy !== null} className="flex-1 rounded-lg bg-emerald-500 py-2 text-[12px] font-bold text-white hover:bg-emerald-600 disabled:opacity-50">잔액 확인·지급 처리</button>
                    <button onClick={() => act(r, "reject")} disabled={busy !== null} className="rounded-lg bg-red-50 px-3 py-2 text-[12px] font-bold text-red-600 hover:bg-red-100 disabled:opacity-50">반려</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
