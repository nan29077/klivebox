"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/utils";
import { TAX_TYPE_LABELS } from "@/lib/taxAdmin";

const PERIODS = [
  { key: "1_PRELIM", label: "1기 예정 (1~3월)" },
  { key: "1_FINAL", label: "1기 확정 (1~6월)" },
  { key: "2_PRELIM", label: "2기 예정 (7~9월)" },
  { key: "2_FINAL", label: "2기 확정 (7~12월)" },
];

export default function VatReportTab() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [period, setPeriod] = useState(PERIODS[0].key);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    fetch(`/api/admin/tax/vat-report?year=${year}&period=${period}`)
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, period]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg">
          {[year - 1, year, year + 1].map((y) => (
            <option key={y} value={y}>{y}년</option>
          ))}
        </select>
        <div className="flex gap-1.5 flex-wrap">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full border ${
                period === p.key ? "bg-brand-600 text-white border-brand-600 tone-on" : "bg-white text-gray-600 border-gray-200"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <a
          href={`/api/admin/tax/export?type=vat-report&year=${year}&period=${period}`}
          className="ml-auto text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600"
        >
          엑셀 다운로드 (요약+상세)
        </a>
      </div>

      <div className="mb-4 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 text-xs px-3 py-2 leading-relaxed">
        이 자료는 K 라이브 박스의 부가세 신고 보조자료입니다. 담당 세무사에게 이 파일을 전달하거나, 홈택스 직접 신고 시 참고하세요.
        <br />
        K 라이브 박스의 과세 매출은 중개수수료(공급가액)만 해당됩니다. 소비자 결제금 전체는 신고 대상이 아닙니다.
      </div>

      {loading || !data ? (
        <div className="text-center py-10 text-gray-400 text-sm">불러오는 중…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">과세표준(공급가액)</p>
              <p className="text-base font-bold text-gray-900">{formatPrice(data.summary.taxableSupply)}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">세율</p>
              <p className="text-base font-bold text-gray-900">10%</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">납부세액</p>
              <p className="text-base font-bold text-gray-900">{formatPrice(data.summary.vatPayable)}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">세금계산서 발행</p>
              <p className="text-base font-bold text-gray-900">
                {data.invoiceStatus.issued}/{data.invoiceStatus.total}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-gray-100 text-gray-500 text-xs">
                  <th className="text-left px-3 py-2.5 font-medium">셀러명</th>
                  <th className="text-left px-3 py-2.5 font-medium">과세유형</th>
                  <th className="text-right px-3 py-2.5 font-medium">수수료율</th>
                  <th className="text-right px-3 py-2.5 font-medium">공급가액</th>
                  <th className="text-right px-3 py-2.5 font-medium">VAT</th>
                  <th className="text-right px-3 py-2.5 font-medium">합계</th>
                </tr>
              </thead>
              <tbody>
                {data.detail.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-8 text-gray-400">해당 과세기간 수수료 매출이 없습니다.</td></tr>
                ) : (
                  data.detail.map((d: any) => (
                    <tr key={d.sellerId} className="border-b border-gray-50 last:border-0">
                      <td className="px-3 py-2.5 font-medium text-gray-900">{d.shopName}</td>
                      <td className="px-3 py-2.5 text-gray-600">{TAX_TYPE_LABELS[d.taxType]}</td>
                      <td className="px-3 py-2.5 text-right">{d.commissionRate}%</td>
                      <td className="px-3 py-2.5 text-right">{formatPrice(d.supplyAmount)}</td>
                      <td className="px-3 py-2.5 text-right">{formatPrice(d.vatAmount)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">{formatPrice(d.totalAmount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
