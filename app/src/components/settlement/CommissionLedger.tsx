// 커미션 적립 현황 (파트너 영업 마진 · 총판 커미션 공용, 서버 컴포넌트)
// 정산 가능 / 정산 대기 / 정산 처리 중 / 지급 완료를 나눠 보여주고 최근 내역을 표로 보여준다.
import type { CommissionLedgerRow, CommissionLedgerSummary, CommissionStage } from "@/lib/commissionRules";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ko-KR", { year: "2-digit", month: "2-digit", day: "2-digit" });

const STAGE_LABEL: Record<CommissionStage, string> = {
  releasable: "정산 가능",
  waiting: "정산 대기",
  processing: "정산 처리 중",
  paid: "지급 완료",
  excluded: "제외",
};
const STAGE_STYLE: Record<CommissionStage, string> = {
  releasable: "bg-emerald-50 text-emerald-700",
  waiting: "bg-gray-100 text-gray-500",
  processing: "bg-sky-50 text-sky-700",
  paid: "bg-gray-900 text-white",
  excluded: "bg-gray-50 text-gray-300",
};

export default function CommissionLedger({
  title,
  description,
  rateLabel,
  summary,
  rows,
  emptyText = "아직 적립된 내역이 없습니다.",
}: {
  title: string;
  description: string;
  rateLabel?: string;
  summary: CommissionLedgerSummary;
  rows: CommissionLedgerRow[];
  emptyText?: string;
}) {
  const cards: { label: string; value: number; hint: string }[] = [
    { label: "정산 가능", value: summary.releasable, hint: "다음 지급 대상" },
    { label: "정산 대기", value: summary.waiting, hint: "정산일 전·취소 진행 중" },
    { label: "정산 처리 중", value: summary.processing, hint: "지급 준비 중" },
    { label: "지급 완료", value: summary.paid, hint: "누적 지급" },
  ];
  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-gray-900">{title}</h2>
          <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">{description}</p>
        </div>
        {rateLabel && (
          <span className="flex-shrink-0 text-[11px] font-semibold px-2 py-1 rounded-lg bg-gray-100 text-gray-700">
            {rateLabel}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border border-gray-100 bg-gray-50/60 p-3">
            <p className="text-[10px] text-gray-500 font-medium">{c.label}</p>
            <p className="text-base sm:text-lg font-bold text-gray-900 mt-0.5">{won(c.value)}</p>
            <p className="text-[9px] text-gray-400 mt-0.5">{c.hint}</p>
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="text-center text-xs text-gray-400 py-6">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-[11px] min-w-[520px]">
            <thead>
              <tr className="text-gray-400 border-b border-gray-100">
                <th className="text-left font-medium py-2 px-1">날짜</th>
                <th className="text-left font-medium py-2 px-1">주문번호</th>
                <th className="text-left font-medium py-2 px-1">경로</th>
                <th className="text-right font-medium py-2 px-1">기준 금액</th>
                <th className="text-right font-medium py-2 px-1">적립</th>
                <th className="text-right font-medium py-2 px-1">상태</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-gray-50 last:border-0">
                  <td className="py-2 px-1 text-gray-500 whitespace-nowrap">{fmtDate(r.createdAt)}</td>
                  <td className="py-2 px-1 text-gray-700 font-mono whitespace-nowrap">{r.orderNumber}</td>
                  <td className="py-2 px-1 text-gray-700 truncate max-w-[140px]">{r.pathLabel}</td>
                  <td className="py-2 px-1 text-right text-gray-500 whitespace-nowrap">
                    {r.baseAmount > 0 ? won(r.baseAmount) : "-"}
                  </td>
                  <td className={`py-2 px-1 text-right font-semibold whitespace-nowrap ${r.amount < 0 ? "text-red-500" : "text-gray-900"}`}>
                    {won(r.amount)}
                  </td>
                  <td className="py-2 px-1 text-right">
                    <span className={`inline-block px-1.5 py-0.5 rounded-full text-[10px] font-medium ${STAGE_STYLE[r.stage]}`}>
                      {STAGE_LABEL[r.stage]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
