"use client";

// 최고관리자 — 알림톡 충전 결제 내역(2026-12-20 구영 님 지시).
// 셀러가 카드로 알림톡 크레딧을 충전한 기록을 모든 셀러 한 목록으로 본다(날짜·셀러·충전 건수·결제 금액·부가세·결제번호·상태).
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { fmtDateTime } from "@/lib/format";

type Row = {
  id: string; sellerId: string; shopName: string; sellerName: string | null; email: string | null;
  amount: number; vat: number; totalAmount: number; credits: number; payMethod: string; payStatus: string;
  pgTid: string | null; balance: number; createdAt: string; updatedAt: string;
};
type Summary = { paidCount: number; paidTotal: number; paidAmount: number; paidVat: number; paidCredits: number; failedCount: number; pendingCount: number };
type Preset = "TODAY" | "7D" | "30D" | "MONTH" | "ALL";
const PRESETS: { key: Preset; label: string }[] = [
  { key: "TODAY", label: "오늘" }, { key: "7D", label: "최근 7일" }, { key: "30D", label: "최근 30일" }, { key: "MONTH", label: "이번 달" }, { key: "ALL", label: "전체" },
];
const STATUSES = [{ key: "ALL", label: "전체 상태" }, { key: "PAID", label: "결제 완료" }, { key: "FAILED", label: "실패" }, { key: "PENDING", label: "결제 미완료" }];
const won = (n: number) => `${n.toLocaleString()}원`;

function range(p: Preset): { from?: string; to?: string } {
  if (p === "ALL") return {};
  // 한국 시간 기준 날짜 경계
  const kst = new Date(Date.now() + 9 * 3600_000);
  const y = kst.getUTCFullYear(), m = kst.getUTCMonth(), d = kst.getUTCDate();
  const startDay = p === "TODAY" ? d : p === "7D" ? d - 6 : p === "30D" ? d - 29 : 1;
  const from = new Date(Date.UTC(y, m, startDay) - 9 * 3600_000);
  return { from: from.toISOString() };
}

export function chargeStatusBadge(status: string, createdAt: string): { label: string; tone: StatusTone } {
  if (status === "PAID") return { label: "결제 완료", tone: "success" };
  if (status === "FAILED") return { label: "실패", tone: "danger" };
  // 결제창을 닫고 끝내면 대기 상태로 남는다 — 30분이 지나면 미완료로 본다
  return Date.now() - new Date(createdAt).getTime() > 30 * 60_000 ? { label: "결제 미완료", tone: "neutral" } : { label: "결제 중", tone: "pending" };
}

export default function AlimtalkChargeHistory({ active }: { active: boolean }) {
  const latestRequest = useRef(0);
  const [preset, setPreset] = useState<Preset>("30D");
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [pages, setPages] = useState({ total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ status, page: String(page), ...range(preset), ...(query ? { q: query } : {}) });
      const res = await fetch(`/api/admin/alimtalk/charges?${qs}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "충전 내역을 불러오지 못했어요.");
      if (latestRequest.current !== request) return;
      setRows(data.rows);
      setSummary(data.summary);
      setPages({ total: data.pagination.total, totalPages: data.pagination.totalPages });
    } catch (e: any) {
      if (latestRequest.current === request) setError(e?.message || "충전 내역을 불러오지 못했어요.");
    } finally {
      if (latestRequest.current === request) setLoading(false);
    }
  }, [preset, status, page, query]);
  useEffect(() => { if (active) load(); }, [active, load]);

  return (
    <div className="space-y-4" data-testid="alimtalk-charge-history">
      <div className="bg-white rounded-lg shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button key={p.key} type="button" onClick={() => { setPreset(p.key); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${preset === p.key ? "bg-brand-500 text-white border-brand-500" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}>
              {p.label}
            </button>
          ))}
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="결제 상태"
            className="border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs">
            {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <form className="flex min-w-0 items-center gap-1 ml-auto max-sm:w-full" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상호·이름·이메일" aria-label="셀러 검색"
              className="border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs min-w-0 flex-1 sm:w-40" />
            <button type="submit" className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="검색"><Search size={14} /></button>
            <button type="button" onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="새로고침"><RefreshCw size={14} /></button>
          </form>
        </div>
        {summary && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2" data-testid="alimtalk-charge-summary">
            {[
              { label: "결제 완료", value: `${summary.paidCount.toLocaleString()}건` },
              { label: "결제액(부가세 포함)", value: won(summary.paidTotal) },
              { label: "부가세", value: won(summary.paidVat) },
              { label: "충전된 알림톡", value: `${summary.paidCredits.toLocaleString()}건` },
              { label: "실패·미완료", value: `${summary.failedCount.toLocaleString()}건 · ${summary.pendingCount.toLocaleString()}건` },
            ].map((c) => (
              <div key={c.label} className="rounded-lg bg-gray-50 px-3 py-2 max-md:last:col-span-2">
                <p className="text-[11px] text-gray-500">{c.label}</p>
                <p className="text-sm font-bold text-gray-900">{c.value}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
        ) : error ? (
          <p className="p-6 text-sm text-red-600">{error}</p>
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-400">이 기간에는 알림톡 충전 결제가 없어요.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">결제 시각</th>
                  <th className="px-4 py-2.5 text-left font-medium">셀러</th>
                  <th className="px-4 py-2.5 text-right font-medium">충전 건수</th>
                  <th className="px-4 py-2.5 text-right font-medium">결제 금액</th>
                  <th className="px-4 py-2.5 text-right font-medium">부가세</th>
                  <th className="px-4 py-2.5 text-left font-medium">결제번호</th>
                  <th className="px-4 py-2.5 text-center font-medium">상태</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => {
                  const b = chargeStatusBadge(r.payStatus, r.createdAt);
                  return (
                    <tr key={r.id} data-testid="alimtalk-charge-row">
                      <td className="px-4 py-2.5 text-xs text-gray-600 whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-4 py-2.5">
                        <div>
                          <p className="font-medium text-gray-900">{r.shopName}</p>
                          <p className="text-[11px] text-gray-400">{r.sellerName ?? ""}{r.email ? ` · ${r.email}` : ""} · 지금 잔여 {r.balance.toLocaleString()}건</p>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">{r.credits.toLocaleString()}건</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap font-semibold">{won(r.totalAmount)}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap text-gray-500">{won(r.vat)}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-500 break-all">{r.pgTid ?? "-"}</td>
                      <td className="px-4 py-2.5 text-center"><StatusBadge tone={b.tone}>{b.label}</StatusBadge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between">
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg disabled:opacity-40">이전</button>
            <span className="text-xs text-gray-500">{page} / {pages.totalPages} 페이지 · 전체 {pages.total.toLocaleString()}건</span>
            <button type="button" onClick={() => setPage((p) => Math.min(pages.totalPages, p + 1))} disabled={page >= pages.totalPages} className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg disabled:opacity-40">다음</button>
          </div>
        )}
      </div>
    </div>
  );
}
