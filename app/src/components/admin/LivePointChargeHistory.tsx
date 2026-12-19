"use client";

// 최고관리자 — 자체 송출 포인트 충전 요청·결제 내역(2026-12-20 구영 님 지시).
// 모든 셀러·파트너·에이전시의 충전 요청, 카드 결제, 본사 지급(면제 포함)을 한 목록으로 본다.
// 열린 충전 요청은 여기서 바로 [지급](입금 확인) 또는 [닫기]를 할 수 있다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { useAppDialog } from "@/components/shared/AppDialog";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { fmtDateTime } from "@/lib/format";

type Row = {
  id: string; source: "REQUEST" | "CARD" | "GRANT" | "WAIVE"; walletId: string; name: string; reason: string | null;
  points: number; amount: number; vat: number; totalAmount: number; pgTid: string | null; status: string; failReason: string | null;
  balanceAtRequest: number | null; memo: string | null; createdAt: string; handledAt: string | null; requesterName: string | null; handlerName: string | null;
};
type Summary = { openRequests: number; cardPaidCount: number; cardPaidTotal: number; cardPaidPoints: number; cardVat: number; grantedPoints: number; failedCount: number };
type Filter = "ALL" | "REQUEST" | "CARD" | "GRANT";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "ALL", label: "전체" }, { key: "REQUEST", label: "충전 요청" }, { key: "CARD", label: "카드 결제" }, { key: "GRANT", label: "본사 지급" },
];
const won = (n: number) => `${n.toLocaleString()}원`;
const pt = (n: number) => `${Math.round(n).toLocaleString()}P`;

function thisMonth() {
  const k = new Date(Date.now() + 9 * 3600_000);
  return `${k.getUTCFullYear()}-${String(k.getUTCMonth() + 1).padStart(2, "0")}`;
}
function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function kindLabel(r: Row): string {
  if (r.source === "REQUEST") return r.reason === "debt" ? "미납 결제 요청" : "충전 요청";
  if (r.source === "CARD") return "카드 결제";
  if (r.source === "WAIVE") return "미납 면제";
  return "본사 지급";
}
function statusBadge(r: Row): { label: string; tone: StatusTone } {
  if (r.source === "REQUEST") {
    if (r.status === "REQUESTED") return { label: "지급 대기", tone: "danger" };
    if (r.status === "DONE") return { label: "지급 완료", tone: "success" };
    return { label: "닫음", tone: "neutral" };
  }
  if (r.source === "CARD") {
    if (r.status === "PAID") return { label: "결제 완료", tone: "success" };
    if (r.status === "FAILED") return { label: "실패", tone: "danger" };
    return Date.now() - new Date(r.createdAt).getTime() > 30 * 60_000 ? { label: "결제 미완료", tone: "neutral" } : { label: "결제 중", tone: "pending" };
  }
  return { label: "완료", tone: "success" };
}

export default function LivePointChargeHistory() {
  const toast = useToast();
  const router = useRouter();
  const { appAlert, appPrompt } = useAppDialog();
  const [month, setMonth] = useState(thisMonth);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/live-costs?charges=1&month=${month}`, { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "내역을 불러오지 못했어요.");
      setRows(d.rows);
      setSummary(d.summary);
    } catch (e: any) {
      appAlert({ message: e?.message || "내역을 불러오지 못했어요.", type: "warning" });
    } finally {
      setLoading(false);
    }
  }, [month, appAlert]);
  useEffect(() => { load(); }, [load]);

  const post = async (body: Record<string, unknown>, key: string) => {
    setBusy(key);
    try {
      const r = await fetch("/api/admin/live-costs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "처리하지 못했어요.");
      return d;
    } catch (e: any) {
      appAlert({ message: e?.message || "처리하지 못했어요.", type: "warning" });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const grant = async (r: Row) => {
    const amt = await appPrompt({
      title: "입금을 확인하고 포인트를 지급할까요?",
      message: `${r.name}${r.balanceAtRequest != null ? ` · 요청 때 잔액 ${pt(r.balanceAtRequest)}` : ""}\n확인한 입금 금액(1원 = 1P)을 숫자로 입력하세요. 미납이 있으면 먼저 빠져요.`,
      placeholder: "예: 50000",
      required: true,
      confirmText: "지급",
    });
    if (amt == null) return;
    const n = parseInt(amt.replace(/[^0-9]/g, ""), 10);
    if (!Number.isFinite(n) || n <= 0) { appAlert({ message: "1 이상의 숫자로 입력해 주세요.", type: "warning" }); return; }
    const d = await post({ action: "grant", sellerId: r.walletId, amount: n, memo: `[충전 요청] 입금 확인 ${n.toLocaleString()}원` }, r.id);
    // 탭의 빨간 숫자(지급 대기 요청)도 다시 센다
    if (d) { toast.success(`${pt(n)}를 지급했어요. 지금 잔액 ${pt(d.balance)}`); load(); router.refresh(); }
  };
  const close = async (r: Row) => {
    const memo = await appPrompt({ title: "지급 없이 이 요청을 닫을까요?", message: `${r.name}의 ${kindLabel(r)}을 닫습니다. 이유를 남겨 주세요.`, placeholder: "예: 중복 요청, 셀러가 취소함", required: true, confirmText: "닫기" });
    if (!memo) return;
    const d = await post({ action: "close_request", id: r.id, memo }, r.id);
    if (d) { toast.success("요청을 닫았어요."); load(); router.refresh(); }
  };

  const shown = useMemo(() => rows.filter((r) => filter === "ALL" || (filter === "GRANT" ? r.source === "GRANT" || r.source === "WAIVE" : r.source === filter)), [rows, filter]);

  return (
    <div className="space-y-4" data-testid="live-point-charge-history">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">자체 송출 충전 요청·결제 내역</h1>
          <p className="text-xs text-gray-500 mt-0.5">셀러·파트너·에이전시의 충전 요청, 카드 결제, 본사 지급을 한 목록으로 봐요. 요청과 카드 결제는 종 알림으로도 알려 드려요.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setMonth(shiftMonth(month, -1))} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="이전 달"><ChevronLeft size={16} /></button>
          <span className="text-sm font-bold text-gray-800 w-20 text-center">{month}</span>
          <button onClick={() => setMonth(shiftMonth(month, 1))} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="다음 달"><ChevronRight size={16} /></button>
          <button onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="새로고침"><RefreshCw size={16} /></button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3" data-testid="live-point-charge-summary">
          {[
            { label: "지급 대기 요청(전체 기간)", value: `${summary.openRequests.toLocaleString()}건`, alert: summary.openRequests > 0 },
            { label: "카드 결제", value: `${summary.cardPaidCount.toLocaleString()}건 · ${won(summary.cardPaidTotal)}`, sub: `부가세 ${won(summary.cardVat)}` },
            { label: "카드로 충전된 포인트", value: pt(summary.cardPaidPoints) },
            { label: "본사 지급 포인트", value: pt(summary.grantedPoints) },
            { label: "카드 결제 실패", value: `${summary.failedCount.toLocaleString()}건` },
          ].map((c) => (
            <div key={c.label} className={`rounded-xl border p-3 ${c.alert ? "border-red-200 bg-red-50" : "border-gray-100 bg-white"}`}>
              <p className="text-[11px] text-gray-500">{c.label}</p>
              <p className={`text-base font-bold mt-0.5 ${c.alert ? "text-red-600" : "text-gray-900"}`}>{c.value}</p>
              {c.sub && <p className="text-[10px] text-gray-400">{c.sub}</p>}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${filter === f.key ? "bg-brand-500 text-white border-brand-500" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}>
            {f.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-gray-400"><Loader2 size={18} className="animate-spin inline" /></div>
        ) : shown.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-400">이 달에는 내역이 없어요.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[900px]">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">날짜</th>
                  <th className="px-3 py-2 text-left font-medium">계정</th>
                  <th className="px-3 py-2 text-left font-medium">구분</th>
                  <th className="px-3 py-2 text-right font-medium">포인트</th>
                  <th className="px-3 py-2 text-right font-medium">결제 금액</th>
                  <th className="px-3 py-2 text-right font-medium">부가세</th>
                  <th className="px-3 py-2 text-left font-medium">결제번호·메모</th>
                  <th className="px-3 py-2 text-center font-medium">상태</th>
                  <th className="px-3 py-2 text-right font-medium">처리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((r) => {
                  const b = statusBadge(r);
                  const open = r.source === "REQUEST" && r.status === "REQUESTED";
                  return (
                    <tr key={`${r.source}-${r.id}`} className={open ? "bg-red-50/40" : ""} data-testid="live-point-charge-row" data-source={r.source}>
                      <td className="px-3 py-2 whitespace-nowrap text-gray-600">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-gray-900">{r.name}</p>
                        {r.requesterName && <p className="text-[10px] text-gray-400">요청·결제한 사람 {r.requesterName}</p>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{kindLabel(r)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                        {r.source === "REQUEST" ? (r.balanceAtRequest != null ? <span className="font-normal text-gray-500">요청 때 잔액 {pt(r.balanceAtRequest)}</span> : "-") : pt(r.points)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{r.source === "CARD" ? won(r.totalAmount) : "-"}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-gray-500">{r.source === "CARD" ? won(r.vat) : "-"}</td>
                      <td className="px-3 py-2 text-gray-500 max-w-[220px] break-all">
                        {r.pgTid && <p>결제번호 {r.pgTid}</p>}
                        {r.failReason && <p className="text-red-600">{r.failReason}</p>}
                        {r.memo && <p>{r.memo}</p>}
                        {r.handlerName && <p className="text-[10px] text-gray-400">처리 {r.handlerName}{r.handledAt ? ` · ${fmtDateTime(r.handledAt)}` : ""}</p>}
                        {!r.pgTid && !r.failReason && !r.memo && !r.handlerName && "-"}
                      </td>
                      <td className="px-3 py-2 text-center"><StatusBadge tone={b.tone}>{b.label}</StatusBadge></td>
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                        {open ? (
                          <>
                            <button type="button" disabled={busy !== null} onClick={() => grant(r)} className="px-2 py-1 rounded bg-brand-500 text-white font-semibold disabled:opacity-40">
                              {busy === r.id ? <Loader2 size={12} className="animate-spin inline" /> : "지급"}
                            </button>
                            <button type="button" disabled={busy !== null} onClick={() => close(r)} className="px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40">닫기</button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-[10px] text-gray-400 leading-relaxed">
        카드 결제는 1P = 1원이고 부가세 10%가 더해져요. 결제가 승인되면 포인트가 바로 들어가고 미납이 있으면 먼저 빠져요.
        본사가 포인트를 지급하면 그 계정의 지급 대기 요청은 자동으로 &quot;지급 완료&quot;가 돼요.
      </p>
    </div>
  );
}
