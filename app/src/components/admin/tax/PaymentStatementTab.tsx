"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/utils";

export default function PaymentStatementTab() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/tax/payment-statement?year=${year}`)
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, [year]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg">
          {[year - 1, year, year + 1].map((y) => (
            <option key={y} value={y}>{y}년</option>
          ))}
        </select>
        <a
          href={`/api/admin/tax/export?type=payment-statement&year=${year}`}
          className="ml-auto text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600"
        >
          엑셀 다운로드 (홈택스 업로드용)
        </a>
      </div>

      <div className="mb-4 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 text-xs px-3 py-2 leading-relaxed">
        지급명세서는 매년 다음 해 2월 말까지 홈택스에 제출해야 합니다. 미제출 시 지급금액의 1% 가산세.
        <br />
        사업자·비사업자 셀러 모두 포함합니다.
      </div>

      {loading || !data ? (
        <div className="text-center py-10 text-gray-400 text-sm">불러오는 중…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">대상 셀러</p>
              <p className="text-base font-bold text-gray-900">{data.summary.sellerCount}명</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">연간 지급총액</p>
              <p className="text-base font-bold text-gray-900">{formatPrice(data.summary.totalPaid)}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">원천징수 합계</p>
              <p className="text-base font-bold text-gray-900">{formatPrice(data.summary.totalWithholding)}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">사업자정보 미수집</p>
              <p className="text-base font-bold text-red-600">{data.summary.missingBizInfo}명</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-gray-100 text-gray-500 text-xs">
                  <th className="text-left px-3 py-2.5 font-medium">셀러명</th>
                  <th className="text-left px-3 py-2.5 font-medium">사업자번호</th>
                  <th className="text-left px-3 py-2.5 font-medium">구분</th>
                  <th className="text-right px-3 py-2.5 font-medium">연간 지급총액</th>
                  <th className="text-right px-3 py-2.5 font-medium">원천징수세액</th>
                  <th className="text-right px-3 py-2.5 font-medium">실지급액</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-8 text-gray-400">{year}년 지급 완료 내역이 없습니다.</td></tr>
                ) : (
                  data.rows.map((r: any) => (
                    <tr key={r.sellerId} className="border-b border-gray-50 last:border-0">
                      <td className="px-3 py-2.5 font-medium text-gray-900">{r.shopName}</td>
                      <td className="px-3 py-2.5">
                        {r.bizNumber || <span className="text-red-500">미등록</span>}
                      </td>
                      <td className="px-3 py-2.5 text-gray-600">{r.isBusiness ? "사업자" : "비사업자"}</td>
                      <td className="px-3 py-2.5 text-right">{formatPrice(r.totalPaid)}</td>
                      <td className="px-3 py-2.5 text-right">{formatPrice(r.withholdingTax)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">{formatPrice(r.netPaid)}</td>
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
