"use client";

// 시드페이(지급대행) 입금 예정 금액 — 최고관리자 수동이체(지급대행 확인) 화면 상단 패널.
// 계산은 서버(lib/seedpayPayoutForecast.ts)에서 하고, 여기서는 보여 주기·기준 수정만 한다.

import { Fragment, useCallback, useEffect, useState } from "react";
import { CalendarClock, RefreshCw, Settings2, Info } from "lucide-react";

interface ForecastSale {
  date: string;
  count: number;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
}

interface ForecastDay extends ForecastSale {
  sales: ForecastSale[];
}

interface Forecast {
  settleDays: number;
  feeRate: number;
  today: string;
  todayNet: number;
  upcomingNet: number;
  upcomingCount: number;
  days: ForecastDay[];
}

const fmt = (n: number) => Math.round(n).toLocaleString();
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const label = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  const dow = DOW[new Date(y, m - 1, d).getDay()];
  return `${m}/${d}(${dow})`;
};

export default function SeedpayForecastPanel() {
  const [data, setData] = useState<Forecast | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ settleDays: "", feeRate: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/deposit-transfer/seedpay-forecast");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "조회에 실패했습니다.");
      setData(json);
      setForm({ settleDays: String(json.settleDays), feeRate: String(json.feeRate) });
    } catch (e: any) {
      setError(e?.message || "조회에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/deposit-transfer/seedpay-forecast", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settleDays: Number(form.settleDays), feeRate: Number(form.feeRate) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "저장에 실패했습니다.");
      setData(json);
      setEditing(false);
    } catch (e: any) {
      setError(e?.message || "저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const past = data?.days.filter((d) => d.date < data.today) ?? [];
  const pastNet = past.reduce((s, d) => s + d.netAmount, 0);

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-[15px] font-bold text-gray-900 flex items-center gap-1.5">
            <CalendarClock size={16} className="text-brand-600" /> 시드페이 지급대행 입금 예정
          </h2>
          {data && (
            <p className="text-[12px] text-gray-400 mt-0.5">
              결제일 다음 영업일{data.settleDays > 1 ? ` ${data.settleDays}일째` : ""} 입금 · 수수료 {data.feeRate}% 차감 (토·일·공휴일 제외 — 금·토·일 결제분은 월요일 입금)
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setEditing((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[12px] text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50"
          >
            <Settings2 size={13} /> 계산 기준
          </button>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[12px] text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> 새로고침
          </button>
        </div>
      </div>

      {editing && (
        <div className="flex items-end gap-3 flex-wrap p-3 bg-gray-50 rounded-lg">
          <div>
            <label className="block text-[12px] font-medium text-gray-500 mb-1">정산 주기 (영업일 D+N, 시드페이 1)</label>
            <input
              type="number"
              min={0}
              max={60}
              value={form.settleDays}
              onChange={(e) => setForm((f) => ({ ...f, settleDays: e.target.value }))}
              className="w-28 px-3 py-2 text-[13px] border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-300"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-gray-500 mb-1">시드페이 수수료율 (%, 부가세 포함)</label>
            <input
              type="number"
              step="0.01"
              min={0}
              value={form.feeRate}
              onChange={(e) => setForm((f) => ({ ...f, feeRate: e.target.value }))}
              className="w-28 px-3 py-2 text-[13px] border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-300"
            />
          </div>
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-2 text-[13px] font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? "저장 중..." : "저장"}
          </button>
          <p className="text-[11px] text-gray-400 w-full">시드페이 계약서의 정산 주기·수수료와 맞춰 주세요.</p>
        </div>
      )}

      {error && <p className="text-[13px] text-red-600">{error}</p>}

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
            <div className="p-4 rounded-lg bg-brand-50">
              <p className="text-[12px] text-gray-500">오늘 입금 예정 ({label(data.today)})</p>
              <p className="text-xl font-bold text-gray-900 mt-1">{fmt(data.todayNet)}<span className="text-sm font-medium text-gray-400 ml-1">원</span></p>
            </div>
            <div className="p-4 rounded-lg bg-gray-50">
              <p className="text-[12px] text-gray-500">내일 이후 입금 예정 합계</p>
              <p className="text-xl font-bold text-gray-900 mt-1">{fmt(data.upcomingNet)}<span className="text-sm font-medium text-gray-400 ml-1">원</span></p>
              <p className="text-[11px] text-gray-400 mt-0.5">결제 {data.upcomingCount}건</p>
            </div>
            <div className="p-4 rounded-lg bg-gray-50">
              <p className="text-[12px] text-gray-500">최근 7일 입금됐어야 할 금액</p>
              <p className="text-xl font-bold text-gray-900 mt-1">{fmt(pastNet)}<span className="text-sm font-medium text-gray-400 ml-1">원</span></p>
              <p className="text-[11px] text-gray-400 mt-0.5">통장 입금 내역과 대조용</p>
            </div>
          </div>

          {data.days.length === 0 ? (
            <p className="text-[13px] text-gray-400 py-2">표시할 시드페이 결제가 없습니다.</p>
          ) : (
            <>
            {/* 모바일: 입금 예정일별 카드 */}
            <div className="sm:hidden space-y-2.5">
              {data.days.map((d) => {
                const isToday = d.date === data.today;
                const isPast = d.date < data.today;
                return (
                  <div
                    key={d.date}
                    className={`rounded-lg border p-3 ${isToday ? "border-brand-200 bg-brand-50/60" : "border-gray-100"} ${isPast ? "opacity-60" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[14px] font-bold text-gray-900 whitespace-nowrap">{label(d.date)} 입금</span>
                        {isToday && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-600 text-white shrink-0">오늘</span>}
                        {isPast && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 shrink-0">지남</span>}
                      </div>
                      <span className="text-[15px] font-bold text-gray-900 whitespace-nowrap">{fmt(d.netAmount)}원</span>
                    </div>
                    <div className="mt-2 divide-y divide-gray-100 border-t border-gray-100">
                      {d.sales.map((sale) => (
                        <div key={sale.date} className="pt-2 pb-1.5 text-[12px]">
                          <div className="flex items-center justify-between text-gray-700">
                            <span className="font-medium">{label(sale.date)} 결제 · {sale.count}건</span>
                            <span className="font-semibold text-gray-900">{fmt(sale.netAmount)}원</span>
                          </div>
                          <div className="flex items-center justify-between text-gray-400 mt-0.5">
                            <span>결제금액 {fmt(sale.grossAmount)}원</span>
                            <span>수수료 -{fmt(sale.feeAmount)}원</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    {d.sales.length > 1 && (
                      <div className="flex items-center justify-between pt-1.5 mt-0.5 border-t border-gray-100 text-[12px] text-gray-500">
                        <span>합계 {d.count}건 · 결제 {fmt(d.grossAmount)}원</span>
                        <span>수수료 -{fmt(d.feeAmount)}원</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* PC: 표 */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[12px] text-gray-500 border-b border-gray-100">
                    <th className="text-left font-medium py-2 pr-3">입금 예정일</th>
                    <th className="text-left font-medium py-2 pr-3">결제일</th>
                    <th className="text-right font-medium py-2 pr-3">건수</th>
                    <th className="text-right font-medium py-2 pr-3">결제금액</th>
                    <th className="text-right font-medium py-2 pr-3">수수료</th>
                    <th className="text-right font-medium py-2">입금 예정액</th>
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => {
                    const isToday = d.date === data.today;
                    const isPast = d.date < data.today;
                    const multi = d.sales.length > 1;
                    const rowCls = `${isToday ? "bg-brand-50/60" : ""} ${isPast ? "text-gray-400" : "text-gray-700"}`;
                    return (
                      <Fragment key={d.date}>
                        {d.sales.map((sale, i) => (
                          <tr key={sale.date} className={`${rowCls} ${!multi ? "border-b border-gray-100" : ""}`}>
                            {i === 0 && (
                              <td rowSpan={d.sales.length + (multi ? 1 : 0)} className="py-2 pr-3 font-medium whitespace-nowrap align-top border-b border-gray-100">
                                {label(d.date)}
                                {isToday && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-brand-600 text-white">오늘</span>}
                                {isPast && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">지남</span>}
                              </td>
                            )}
                            <td className="py-2 pr-3 whitespace-nowrap">{label(sale.date)}</td>
                            <td className="py-2 pr-3 text-right">{sale.count}건</td>
                            <td className="py-2 pr-3 text-right">{fmt(sale.grossAmount)}</td>
                            <td className="py-2 pr-3 text-right">-{fmt(sale.feeAmount)}</td>
                            <td className={`py-2 text-right ${multi ? "" : `font-bold ${isPast ? "" : "text-gray-900"}`}`}>{fmt(sale.netAmount)}</td>
                          </tr>
                        ))}
                        {multi && (
                          <tr className={`${rowCls} border-b border-gray-100 font-semibold`}>
                            <td className="py-2 pr-3 text-[12px] text-gray-500">합계</td>
                            <td className="py-2 pr-3 text-right">{d.count}건</td>
                            <td className="py-2 pr-3 text-right">{fmt(d.grossAmount)}</td>
                            <td className="py-2 pr-3 text-right">-{fmt(d.feeAmount)}</td>
                            <td className={`py-2 text-right font-bold ${isPast ? "" : "text-gray-900"}`}>{fmt(d.netAmount)}</td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}

          <p className="flex items-start gap-1.5 text-[11px] text-gray-400">
            <Info size={12} className="mt-0.5 shrink-0" />
            우리 결제 기록으로 계산한 추정치입니다. 부분취소는 차감했고 전액취소 건은 뺐지만, 결제 후 취소된 금액은 시드페이가 다음 정산에서 상계할 수 있어 실제 입금액과 차이가 날 수 있습니다.
          </p>
        </>
      )}
    </div>
  );
}
