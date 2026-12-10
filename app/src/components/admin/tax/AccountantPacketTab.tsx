"use client";

import { useState } from "react";

function currentQuarter() {
  const now = new Date();
  return { year: now.getFullYear(), quarter: Math.floor(now.getMonth() / 3) + 1 };
}

export default function AccountantPacketTab() {
  const cq = currentQuarter();
  const [year, setYear] = useState(cq.year);
  const [quarter, setQuarter] = useState(cq.quarter);

  return (
    <div>
      <div className="mb-4 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 text-xs px-3 py-2 leading-relaxed">
        이 자료를 담당 세무사에게 분기 종료 후 2주 이내에 제출하세요.
        <br />
        법인세 기장, 부가세 신고, 원천세 신고에 활용됩니다.
      </div>

      <div className="bg-white rounded-xl border border-gray-100 p-5 max-w-md">
        <p className="text-sm font-bold text-gray-900 mb-3">세무기장 자료 묶음 (분기)</p>
        <div className="flex items-center gap-2 mb-4">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg">
            {[year - 1, year, year + 1].map((y) => (
              <option key={y} value={y}>{y}년</option>
            ))}
          </select>
          <select value={quarter} onChange={(e) => setQuarter(Number(e.target.value))} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg">
            {[1, 2, 3, 4].map((q) => (
              <option key={q} value={q}>{q}분기</option>
            ))}
          </select>
        </div>
        <ul className="text-xs text-gray-500 space-y-1 mb-4 list-disc list-inside">
          <li>수수료 매출 집계표 (Excel)</li>
          <li>정산 명세서 (Excel)</li>
          <li>세금계산서 발행 목록 (Excel, 분기 내 각 월)</li>
          <li>환불/취소 내역 (Excel)</li>
        </ul>
        <a
          href={`/api/admin/tax/export?type=accountant-packet&year=${year}&quarter=${quarter}`}
          className="block text-center text-sm font-semibold px-4 py-2.5 rounded-lg bg-gray-900 text-white"
        >
          ZIP 다운로드
        </a>
      </div>
    </div>
  );
}
