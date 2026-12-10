"use client";

import { Icon } from "@/components/shared/Icon";
import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/utils";

interface Row {
  sellerId: string;
  shopName: string;
  email: string;
  annualConfirmedAmount: number;
  recent3moAmount: number;
  monthlyAvgAmount: number;
  thisMonthAmount: number;
  startedAt: string;
  alertLevel: "danger" | "warning" | "none";
  lastNoticeAt: string | null;
}

const LEVEL_BADGE: Record<string, string> = {
  danger: "bg-red-100 text-red-700",
  warning: "bg-amber-100 text-amber-700",
  none: "bg-gray-100 text-gray-500",
};
const LEVEL_LABEL: Record<string, string> = {
  danger: "사업자등록 필요",
  warning: "주의",
  none: "정상",
};

export default function NonBusinessTab() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    fetch("/api/admin/tax/non-business")
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const sendNotice = async (sellerId: string) => {
    if (!confirm("사업자등록 안내 발송 이력을 기록할까요?")) return;
    setSending(sellerId);
    try {
      const res = await fetch("/api/admin/tax/non-business", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      alert(data.message);
      load();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSending(null);
    }
  };

  const dangerCount = rows.filter((r) => r.alertLevel === "danger").length;
  const warningCount = rows.filter((r) => r.alertLevel === "warning").length;

  return (
    <div>
      <div className="mb-4 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 text-xs px-3 py-2 leading-relaxed">
        이 셀러는 반복·계속적 판매로 세법상 사업자등록 의무가 발생할 수 있습니다.
        <br />
        비사업자 개인 상품 판매에 3.3% 원천징수를 적용하는 것은 법적 근거가 불명확합니다. 세무사 검토 후 처리하세요.
      </div>

      <div className="flex items-center gap-2 mb-4">
        <a href="/api/admin/tax/export?type=non-business" className="ml-auto text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600">
          엑셀 다운로드
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="bg-white rounded-xl border border-red-100 p-3">
          <p className="text-[11px] text-gray-500"><Icon name="Warning" size={12} className="mr-1 align-text-bottom text-red-600" />사업자등록 필요 (연 2,400만원 초과)</p>
          <p className="text-lg font-bold text-red-600">{dangerCount}명</p>
        </div>
        <div className="bg-white rounded-xl border border-brand-100 p-3">
          <p className="text-[11px] text-gray-500"><Icon name="Warning" size={12} className="mr-1 align-text-bottom text-amber-700" />주의 (당월 200만원 초과)</p>
          <p className="text-lg font-bold text-amber-600">{warningCount}명</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-gray-100 text-gray-500 text-xs">
              <th className="text-left px-3 py-2.5 font-medium">셀러명</th>
              <th className="text-right px-3 py-2.5 font-medium">연간 누적</th>
              <th className="text-right px-3 py-2.5 font-medium">최근 3개월</th>
              <th className="text-right px-3 py-2.5 font-medium">월평균</th>
              <th className="text-right px-3 py-2.5 font-medium">당월</th>
              <th className="text-center px-3 py-2.5 font-medium">경보</th>
              <th className="text-center px-3 py-2.5 font-medium">최근 안내</th>
              <th className="text-center px-3 py-2.5 font-medium">관리</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="text-center py-8 text-gray-400">불러오는 중…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8} className="text-center py-8 text-gray-400">비사업자 셀러가 없습니다.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.sellerId} className="border-b border-gray-50 last:border-0">
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-gray-900">{r.shopName}</p>
                    <p className="text-[11px] text-gray-400">{r.email}</p>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold">{formatPrice(r.annualConfirmedAmount)}</td>
                  <td className="px-3 py-2.5 text-right">{formatPrice(r.recent3moAmount)}</td>
                  <td className="px-3 py-2.5 text-right">{formatPrice(r.monthlyAvgAmount)}</td>
                  <td className="px-3 py-2.5 text-right">{formatPrice(r.thisMonthAmount)}</td>
                  <td className="px-3 py-2.5 text-center">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${LEVEL_BADGE[r.alertLevel]}`}>{r.alertLevel !== "none" && <Icon name="Warning" size={11} className="mr-1 align-text-bottom" />}{LEVEL_LABEL[r.alertLevel]}</span>
                  </td>
                  <td className="px-3 py-2.5 text-center text-[11px] text-gray-400">
                    {r.lastNoticeAt ? new Date(r.lastNoticeAt).toLocaleDateString("ko-KR") : "없음"}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <button
                      onClick={() => sendNotice(r.sellerId)}
                      disabled={sending === r.sellerId}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-gray-900 text-white"
                    >
                      안내발송
                    </button>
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
