"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatPrice } from "@/lib/utils";
import { kstDayRange } from "@/lib/kstDate";

export default function PrintSettlementPage() {
  const sp = useSearchParams();
  const sellerId = sp?.get("sellerId") || "";
  const start = sp?.get("start") || "";
  const end = sp?.get("end") || "";
  const [data, setData] = useState<any>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!sellerId || !start || !end) return;
    const range = kstDayRange(start, end);
    if (Number.isNaN(range.start.getTime()) || Number.isNaN(range.end.getTime())) return setFailed(true);
    const params = new URLSearchParams({ sellerId, start: range.start.toISOString(), end: range.end.toISOString() });
    fetch(`/api/admin/tax/settlements?${params}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setFailed(true));
  }, [sellerId, start, end]);

  if (failed || !sellerId || !start || !end) return <div className="p-10 text-center text-gray-500 text-sm">정산 내역을 불러오지 못했어요. 세무 화면에서 셀러와 기간을 고른 뒤 다시 열어 주세요.</div>;
  if (!data) return <div className="p-10 text-center text-gray-400 text-sm">불러오는 중…</div>;

  const row = data.rows?.[0];
  if (!row) return <div className="p-10 text-center text-gray-400 text-sm">데이터가 없습니다.</div>;

  const items = [
    ...data.detail.orders.map((o: any) => ({ ...o, type: "주문" })),
    ...data.detail.socialOrders.map((o: any) => ({ ...o, type: "주문서" })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="max-w-3xl mx-auto p-8 text-[13px] text-gray-900">
      <div className="no-print flex justify-end mb-4">
        <button onClick={() => window.print()} className="px-4 py-2 bg-gray-900 text-white text-sm font-semibold rounded-lg">
          인쇄 / PDF 저장
        </button>
      </div>

      <h1 className="text-xl font-bold mb-1">셀러 정산 명세서</h1>
      <p className="text-gray-500 mb-6">
        {row.shopName} · {new Date(start).toLocaleDateString("ko-KR")} ~ {new Date(end).toLocaleDateString("ko-KR")}
      </p>

      <table className="w-full border-collapse mb-6">
        <tbody>
          {[
            ["총 결제금액 (구매자 납부액)", row.totalPaid],
            ["취소/환불", -row.cancelAmount],
            ["확정 판매액", row.confirmedAmount],
            [`수수료 공급가액 (${row.commissionRate}%)`, row.supplyAmount],
            ["수수료 VAT (10%)", row.vatAmount],
            ["수수료 합계", row.feeTotal],
            ["정산가능액", row.settleable],
            ["기출금액", row.paidOut],
            ["미출금 잔액 (정산채무)", row.unpaidBalance],
          ].map(([label, val]) => (
            <tr key={label as string} className="border-b border-gray-200">
              <td className="py-1.5 text-gray-600">{label}</td>
              <td className="py-1.5 text-right font-semibold">{formatPrice(val as number)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="text-sm font-bold mb-2">주문 내역</h2>
      <table className="w-full border-collapse text-xs mb-6">
        <thead>
          <tr className="border-b border-gray-300 text-gray-500">
            <th className="text-left py-1.5">구분</th>
            <th className="text-left py-1.5">주문</th>
            <th className="text-left py-1.5">결제일</th>
            <th className="text-right py-1.5">결제금액</th>
            <th className="text-right py-1.5">취소액</th>
          </tr>
        </thead>
        <tbody>
          {items.map((o: any) => (
            <tr key={`${o.type}-${o.id}`} className="border-b border-gray-100">
              <td className="py-1">{o.type}</td>
              <td className="py-1">{o.label}</td>
              <td className="py-1">{o.date ? new Date(o.date).toLocaleDateString("ko-KR") : "-"}</td>
              <td className="py-1 text-right">{formatPrice(o.amount)}</td>
              <td className="py-1 text-right text-red-600">{o.cancelled ? formatPrice(o.cancelled) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-[11px] text-gray-400">
        본 명세서의 미출금 잔액은 K 라이브 박스 매출이 아닌 셀러 정산채무입니다. 세무사에게 부가세/법인세 기장 자료로 제출할 수 있습니다.
      </p>

      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: white; }
        }
      `}</style>
    </div>
  );
}
