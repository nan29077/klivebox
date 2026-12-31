"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/utils";
import { TAX_TYPE_LABELS } from "@/lib/taxAdmin";

interface InvoiceRow {
  sellerId: string;
  shopName: string;
  taxType: string;
  businessRegistrationNo: string;
  commissionRate: number;
  yearMonth: string;
  supplyAmount: number;
  vatAmount: number;
  totalAmount: number;
  status: string;
  issuedAt: string | null;
}

function currentYearMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function invoiceDueDate(yearMonth: string) {
  const [y, m] = yearMonth.split("-").map(Number);
  const nextM = m === 12 ? new Date(y + 1, 0, 10) : new Date(y, m, 10);
  return nextM;
}

export default function InvoicesTab() {
  const [yearMonth, setYearMonth] = useState(currentYearMonth());
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = () => {
    setLoading(true);
    fetch(`/api/admin/tax/invoices?yearMonth=${yearMonth}`)
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    setSelected(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearMonth]);

  const unissuedCount = rows.filter((r) => r.status !== "ISSUED").length;
  const due = invoiceDueDate(yearMonth);
  const isOverdue = new Date() >= new Date(due.getFullYear(), due.getMonth(), due.getDate() + 1); // 10일 당일까지는 기한 안

  const issue = async (targets: InvoiceRow[]) => {
    if (targets.length === 0) return;
    const res = await fetch("/api/admin/tax/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: targets.map((t) => ({
          sellerId: t.sellerId,
          yearMonth: t.yearMonth,
          supplyAmount: t.supplyAmount,
          vatAmount: t.vatAmount,
          totalAmount: t.totalAmount,
        })),
      }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error);
    alert(data.message);
    load();
  };

  const toggle = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const totalSupply = rows.reduce((s, r) => s + r.supplyAmount, 0);
  const totalVat = rows.reduce((s, r) => s + r.vatAmount, 0);

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
        <input
          type="month"
          value={yearMonth}
          min="2026-01"
          onChange={(e) => setYearMonth(e.target.value)}
          className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
        />
        <div className="flex items-center gap-2 ml-auto">
          <a
            href={`/api/admin/tax/export?type=invoices&yearMonth=${yearMonth}`}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600"
          >
            엑셀 다운로드
          </a>
          <button
            onClick={() => issue(rows.filter((r) => selected.has(r.sellerId) && r.status !== "ISSUED"))}
            disabled={selected.size === 0}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-brand-600 text-white disabled:bg-gray-200 disabled:text-gray-400"
          >
            선택 일괄 발행완료 ({selected.size})
          </button>
        </div>
      </div>

      {unissuedCount > 0 && (
        <div className={`mb-4 rounded-lg border text-xs px-3 py-2 ${isOverdue ? "bg-red-50 border-red-200 text-red-700" : "bg-brand-50 border-brand-200 text-brand-800"}`}>
          미발행 {unissuedCount}건 · 발행 기한 {due.toLocaleDateString("ko-KR")}
          {isOverdue ? " (기한 초과 — 공급가액의 2% 가산세 부과 가능)" : ""}
          <br />
          세금계산서는 매월 10일까지 전월분을 발행해야 합니다. 홈택스(hometax.go.kr)에서 전자세금계산서를 발행하거나 담당 세무사에게 의뢰하세요.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-gray-100 p-3">
          <p className="text-xs text-gray-500">공급가액 합계</p>
          <p className="text-lg font-bold text-gray-900">{formatPrice(totalSupply)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-3">
          <p className="text-xs text-gray-500">VAT 합계</p>
          <p className="text-lg font-bold text-gray-900">{formatPrice(totalVat)}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-gray-100 text-gray-500 text-xs">
              <th className="px-3 py-2.5"></th>
              <th className="text-left px-3 py-2.5 font-medium">셀러명</th>
              <th className="text-left px-3 py-2.5 font-medium">과세유형</th>
              <th className="text-right px-3 py-2.5 font-medium">수수료율</th>
              <th className="text-right px-3 py-2.5 font-medium">공급가액</th>
              <th className="text-right px-3 py-2.5 font-medium">VAT</th>
              <th className="text-right px-3 py-2.5 font-medium">합계</th>
              <th className="text-center px-3 py-2.5 font-medium">발행상태</th>
              <th className="text-center px-3 py-2.5 font-medium">액션</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="text-center py-8 text-gray-400">불러오는 중…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="text-center py-8 text-gray-400">해당 월 수수료 발생 내역이 없습니다.</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.sellerId} className={`border-b border-gray-50 last:border-0 ${r.status !== "ISSUED" ? "bg-red-50/30" : ""}`}>
                  <td className="px-3 py-2.5">
                    <input type="checkbox" checked={selected.has(r.sellerId)} onChange={() => toggle(r.sellerId)} disabled={r.status === "ISSUED"} />
                  </td>
                  <td className="px-3 py-2.5 font-medium text-gray-900">{r.shopName}</td>
                  <td className="px-3 py-2.5 text-gray-600">{TAX_TYPE_LABELS[r.taxType]}</td>
                  <td className="px-3 py-2.5 text-right">{r.commissionRate}%</td>
                  <td className="px-3 py-2.5 text-right">{formatPrice(r.supplyAmount)}</td>
                  <td className="px-3 py-2.5 text-right">{formatPrice(r.vatAmount)}</td>
                  <td className="px-3 py-2.5 text-right font-semibold">{formatPrice(r.totalAmount)}</td>
                  <td className="px-3 py-2.5 text-center">
                    {r.status === "ISSUED" ? (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">발행완료</span>
                    ) : (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">미발행</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {r.status !== "ISSUED" && (
                      <button onClick={() => issue([r])} className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-gray-900 text-white">
                        발행완료 처리
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
