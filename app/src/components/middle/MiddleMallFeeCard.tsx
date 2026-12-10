// 파트너 정산 › K 브랜드몰 수수료 (K 라이브 박스 2026-11-30)
// 소속 셀러가 K 브랜드몰에서 판 금액(카드 결제 수수료를 뺀 금액) × K 브랜드몰 수수료. 본사가 주고 K 라이브 박스가 대신 지급한다.
import { formatPrice } from "@/lib/utils";

export type MallFeeRow = { orderNumber: string; paidAt: string | null; baseAmount: number; rate: number; amount: number; status: string; settled: boolean };
export type MallFeeSummary = { pending: number; payable: number; clawback: number; net: number; settledTotal: number };

const STATUS: Record<string, string> = { PENDING: "적립 예정", CONFIRMED: "정산 가능", CANCELLED: "취소" };

export default function MiddleMallFeeCard({ summary, rows, rate, cardRate }: { summary: MallFeeSummary; rows: MallFeeRow[]; rate: number; cardRate: number }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4" data-testid="middle-mall-fee">
      <h2 className="text-base font-bold text-gray-900">K 브랜드몰 수수료</h2>
      <p className="mt-1 text-[12px] leading-relaxed text-gray-500">
        소속 셀러가 K 브랜드몰에서 판 금액에서 카드 결제 수수료({cardRate}%)를 뺀 금액 × {rate}%예요. 구매 확정되면 정산 가능으로 바뀌고, 취소·반품된 주문은 빠져요(이미 정산한 뒤 취소되면 다음 정산에서 빼요).
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-[11px] text-gray-500">적립 예정</p><p className="mt-0.5 text-sm font-bold text-gray-900" data-testid="mall-fee-pending">{formatPrice(summary.pending)}</p></div>
        <div className="rounded-xl bg-[#f3f8ff] p-3"><p className="text-[11px] text-gray-500">정산 가능</p><p className="mt-0.5 text-sm font-bold text-[#0050c8]" data-testid="mall-fee-payable">{formatPrice(summary.net)}</p></div>
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-[11px] text-gray-500">취소 차감 예정</p><p className="mt-0.5 text-sm font-bold text-rose-600">{summary.clawback ? `− ${formatPrice(summary.clawback)}` : formatPrice(0)}</p></div>
        <div className="rounded-xl bg-gray-50 p-3"><p className="text-[11px] text-gray-500">정산 완료</p><p className="mt-0.5 text-sm font-bold text-gray-900">{formatPrice(summary.settledTotal)}</p></div>
      </div>
      {rows.length > 0 ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-[12px]">
            <thead className="text-left text-gray-500">
              <tr className="border-b border-gray-100"><th className="py-1.5 font-medium">주문</th><th className="text-right font-medium">기준 금액</th><th className="text-right font-medium">수수료</th><th className="text-right font-medium">상태</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((r) => (
                <tr key={r.orderNumber}>
                  <td className="py-1.5">{r.orderNumber}{r.paidAt ? <span className="ml-1 text-gray-400">{r.paidAt.slice(0, 10)}</span> : null}</td>
                  <td className="text-right">{formatPrice(r.baseAmount)}</td>
                  <td className="text-right font-semibold">{formatPrice(r.amount)} <span className="font-normal text-gray-400">({r.rate}%)</span></td>
                  <td className={`text-right ${r.status === "CANCELLED" ? "text-rose-600" : "text-gray-700"}`}>{r.settled && r.status !== "CANCELLED" ? "정산 완료" : STATUS[r.status] ?? r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 rounded-xl bg-gray-50 py-4 text-center text-[12px] text-gray-500">아직 K 브랜드몰 수수료가 없어요.</p>
      )}
    </section>
  );
}
