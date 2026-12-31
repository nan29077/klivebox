"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/utils";
import { kstDayRange, kstYm } from "@/lib/kstDate";

interface AggRow {
  sellerId: string;
  shopName: string;
  businessRegistrationNo: string;
  commissionRate: number;
  totalPaid: number;
  cancelAmount: number;
  confirmedAmount: number;
  supplyAmount: number;
  vatAmount: number;
  feeTotal: number;
  settleable: number;
  paidOut: number;
  unpaidBalance: number;
}

// 화면에 보이는 종료일까지 포함한다(12월 = 12/1 ~ 12/31).
function rangeOf(monthStart: number, months: number, year: number) {
  const day = (m: number, d: number) => new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
  return { start: day(monthStart, 1), end: day(monthStart + months, 0) };
}
function preset(type: "month" | "quarter" | "year") {
  const [y, m] = kstYm().split("-").map(Number);
  if (type === "month") return rangeOf(m - 1, 1, y);
  if (type === "quarter") return rangeOf(Math.floor((m - 1) / 3) * 3, 3, y);
  return rangeOf(0, 12, y);
}
function rangeQuery(start: string, end: string) {
  const range = kstDayRange(start, end);
  return { start: range.start.toISOString(), end: range.end.toISOString() };
}

export default function SettlementsTab() {
  const [start, setStart] = useState(() => preset("month").start);
  const [end, setEnd] = useState(() => preset("month").end);
  const [sellerId, setSellerId] = useState("");
  const [sellerOptions, setSellerOptions] = useState<{ id: string; shopName: string }[]>([]);
  const [rows, setRows] = useState<AggRow[]>([]);
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/admin/tax/sellers")
      .then((r) => r.json())
      .then((d) => setSellerOptions((d.sellers || []).map((s: any) => ({ id: s.id, shopName: s.shopName }))));
  }, []);

  const validRange = !!start && !!end && start <= end;
  const load = () => {
    if (!validRange) return setRows([]);
    setLoading(true);
    const params = new URLSearchParams(rangeQuery(start, end));
    if (sellerId) params.set("sellerId", sellerId);
    fetch(`/api/admin/tax/settlements?${params}`)
      .then((r) => r.json())
      .then((d) => {
        setRows(d.rows || []);
        setDetail(d.detail || null);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, end, sellerId]);

  const setPreset = (type: "month" | "quarter" | "year") => {
    const next = preset(type);
    setStart(next.start);
    setEnd(next.end);
  };

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          totalPaid: acc.totalPaid + r.totalPaid,
          confirmedAmount: acc.confirmedAmount + r.confirmedAmount,
          supplyAmount: acc.supplyAmount + r.supplyAmount,
          vatAmount: acc.vatAmount + r.vatAmount,
          feeTotal: acc.feeTotal + r.feeTotal,
          settleable: acc.settleable + r.settleable,
          unpaidBalance: acc.unpaidBalance + r.unpaidBalance,
        }),
        { totalPaid: 0, confirmedAmount: 0, supplyAmount: 0, vatAmount: 0, feeTotal: 0, settleable: 0, unpaidBalance: 0 }
      ),
    [rows]
  );

  const single = sellerId ? rows.find((r) => r.sellerId === sellerId) : null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1.5">
          {[
            ["month", "이번 달"],
            ["quarter", "이번 분기"],
            ["year", "올해"],
          ].map(([k, l]) => (
            <button key={k} onClick={() => setPreset(k as any)} className="px-2.5 py-1.5 text-xs font-semibold rounded-full border border-gray-200 bg-white text-gray-600">
              {l}
            </button>
          ))}
        </div>
        <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg" />
        <span className="text-gray-400 text-xs">~</span>
        <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg" />
        <select value={sellerId} onChange={(e) => setSellerId(e.target.value)} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg ml-auto">
          <option value="">전체 셀러</option>
          {sellerOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.shopName}
            </option>
          ))}
        </select>
        <a
          href={validRange ? `/api/admin/tax/export?${new URLSearchParams({ type: "settlement-all", ...rangeQuery(start, end) })}` : undefined}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600"
        >
          전체 엑셀 다운로드
        </a>
        {sellerId && (
          <a
            href={`/admin/tax/print/settlement?sellerId=${sellerId}&start=${start}&end=${end}`}
            target="_blank"
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-gray-900 text-white"
          >
            PDF 생성
          </a>
        )}
      </div>

      <div className="mb-4 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 text-xs px-3 py-2">
        미출금 잔액은 K 라이브 박스 매출이 아닙니다. 셀러에게 지급해야 할 정산채무(부채)로 회계 처리하세요. 이 명세서는 세무사에게 부가세/법인세 기장 자료로 제출할 수 있습니다.
      </div>

      {!sellerId && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-4">
          {[
            ["총 결제금액", totals.totalPaid],
            ["확정 판매액", totals.confirmedAmount],
            ["수수료 공급가액", totals.supplyAmount],
            ["수수료 VAT", totals.vatAmount],
            ["수수료 합계", totals.feeTotal],
            ["정산가능액", totals.settleable],
            ["미출금 잔액", totals.unpaidBalance],
          ].map(([label, val]) => (
            <div key={label as string} className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">{label}</p>
              <p className="text-sm font-bold text-gray-900">{formatPrice(val as number)}</p>
            </div>
          ))}
        </div>
      )}

      {single && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
          {[
            ["총 결제금액", single.totalPaid],
            ["취소/환불", -single.cancelAmount],
            ["확정 판매액", single.confirmedAmount],
            [`수수료 공급가액 (${single.commissionRate}%)`, single.supplyAmount],
            ["수수료 VAT", single.vatAmount],
            ["수수료 합계", single.feeTotal],
            ["정산가능액", single.settleable],
            ["기출금액", single.paidOut],
            ["미출금 잔액", single.unpaidBalance],
          ].map(([label, val]) => (
            <div key={label as string} className="bg-white rounded-xl border border-gray-100 p-3">
              <p className="text-[11px] text-gray-500">{label}</p>
              <p className="text-sm font-bold text-gray-900">{formatPrice(val as number)}</p>
            </div>
          ))}
        </div>
      )}

      {!single && (
        <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-gray-100 text-gray-500 text-xs">
                <th className="text-left px-3 py-2.5 font-medium">셀러명</th>
                <th className="text-right px-3 py-2.5 font-medium">수수료율</th>
                <th className="text-right px-3 py-2.5 font-medium">확정 판매액</th>
                <th className="text-right px-3 py-2.5 font-medium">수수료 공급가액</th>
                <th className="text-right px-3 py-2.5 font-medium">수수료 VAT</th>
                <th className="text-right px-3 py-2.5 font-medium">수수료 합계</th>
                <th className="text-right px-3 py-2.5 font-medium">정산가능액</th>
                <th className="text-right px-3 py-2.5 font-medium">기출금액</th>
                <th className="text-right px-3 py-2.5 font-medium">미출금 잔액</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="text-center py-8 text-gray-400">불러오는 중…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="text-center py-8 text-gray-400">해당 기간 판매 내역이 없습니다.</td></tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.sellerId} className="border-b border-gray-50 last:border-0 cursor-pointer hover:bg-gray-50" onClick={() => setSellerId(r.sellerId)}>
                    <td className="px-3 py-2.5 font-medium text-gray-900">{r.shopName}</td>
                    <td className="px-3 py-2.5 text-right">{r.commissionRate}%</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(r.confirmedAmount)}</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(r.supplyAmount)}</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(r.vatAmount)}</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(r.feeTotal)}</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(r.settleable)}</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(r.paidOut)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatPrice(r.unpaidBalance)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {single && detail && (
        <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-gray-100 text-gray-500 text-xs">
                <th className="text-left px-3 py-2.5 font-medium">구분</th>
                <th className="text-left px-3 py-2.5 font-medium">주문</th>
                <th className="text-left px-3 py-2.5 font-medium">결제일</th>
                <th className="text-right px-3 py-2.5 font-medium">결제금액</th>
                <th className="text-right px-3 py-2.5 font-medium">취소액</th>
              </tr>
            </thead>
            <tbody>
              {[...detail.orders.map((o: any) => ({ ...o, type: "주문" })), ...detail.socialOrders.map((o: any) => ({ ...o, type: "주문서" }))]
                .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                .map((o: any) => (
                  <tr key={`${o.type}-${o.id}`} className="border-b border-gray-50 last:border-0">
                    <td className="px-3 py-2.5 text-gray-500">{o.type}</td>
                    <td className="px-3 py-2.5">{o.label}</td>
                    <td className="px-3 py-2.5">{o.date ? new Date(o.date).toLocaleDateString("ko-KR") : "-"}</td>
                    <td className="px-3 py-2.5 text-right">{formatPrice(o.amount)}</td>
                    <td className="px-3 py-2.5 text-right text-red-500">{o.cancelled ? formatPrice(o.cancelled) : "-"}</td>
                  </tr>
                ))}
              {detail.orders.length === 0 && detail.socialOrders.length === 0 && (
                <tr><td colSpan={5} className="text-center py-8 text-gray-400">해당 기간 주문 내역이 없습니다.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
