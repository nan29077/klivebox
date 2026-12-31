"use client";

import { Icon } from "@/components/shared/Icon";

/**
 * 출금계좌 입금·출금 내역 (잔액 기준) — 최고관리자 수동이체 화면.
 * 쿠콘에는 입금내역 API 가 없어서 "직전 잔액 → 직후 잔액" 변화로 입금액을 계산한다 (lib/bankBalanceLedger).
 * 날짜별로 시드페이 입금 예정액과 비교해 차이가 나면 표시한다.
 */
export interface LedgerEvent {
  type: "IN" | "OUT";
  amount: number;
  date: string;
  fromAt: string;
  toAt: string;
  balBefore: number;
  balAfter: number;
  transferOut: number;
  uncertainTransfers: number;
}
export interface LedgerDay {
  date: string;
  inAmount: number;
  inCount: number;
  otherOut: number;
  transferOut: number;
  transferCount: number;
  forecastNet: number | null;
  diff: number | null;
  covered: boolean;
  pointCount: number;
}
export interface BalanceLedger {
  today: string;
  days: LedgerDay[];
  events: LedgerEvent[];
  summary: { todayIn: number; weekIn: number; todayTransfer: number; weekTransfer: number };
  lastSnapshot: { balAmt: number; at: string; source: string } | null;
  intervalMin: number;
}

const won = (n: number) => `${Math.round(n).toLocaleString()}원`;
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (ymd: string, today: string) => {
  const d = new Date(`${ymd}T12:00:00+09:00`);
  const md = `${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
  return `${md} (${WD[d.getUTCDay()]})${ymd === today ? " 오늘" : ""}`;
};
const timeLabel = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));

export function LedgerSummary({ ledger }: { ledger: BalanceLedger | null }) {
  if (!ledger) return null;
  const s = ledger.summary;
  return (
    <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-2 gap-2 text-[12px]">
      <div className="rounded-lg bg-green-50 px-2.5 py-2">
        <p className="text-green-700/80">오늘 입금</p>
        <p className="font-bold text-green-800 tabular-nums">{won(s.todayIn)}</p>
      </div>
      <div className="rounded-lg bg-green-50/60 px-2.5 py-2">
        <p className="text-green-700/80">최근 7일 입금</p>
        <p className="font-bold text-green-800 tabular-nums">{won(s.weekIn)}</p>
      </div>
      <div className="rounded-lg bg-gray-50 px-2.5 py-2">
        <p className="text-gray-500">오늘 이체 출금</p>
        <p className="font-bold text-gray-800 tabular-nums">{won(s.todayTransfer)}</p>
      </div>
      <div className="rounded-lg bg-gray-50 px-2.5 py-2">
        <p className="text-gray-500">최근 7일 이체 출금</p>
        <p className="font-bold text-gray-800 tabular-nums">{won(s.weekTransfer)}</p>
      </div>
    </div>
  );
}

function DiffCell({ day }: { day: LedgerDay }) {
  if (day.diff === null) return <span className="text-gray-300">-</span>;
  if (!day.covered && day.inAmount === 0) return <span className="text-gray-300">기록 부족</span>;
  if (day.diff === 0) return <span className="text-green-600 font-semibold">일치</span>;
  const plus = day.diff > 0;
  return (
    <span className={`font-semibold tabular-nums ${plus ? "text-blue-600" : "text-red-600"}`}>
      {plus ? "+" : "−"}
      {won(Math.abs(day.diff))}
    </span>
  );
}

export default function BalanceLedgerPanel({
  ledger,
  loading,
  onReload,
}: {
  ledger: BalanceLedger | null;
  loading: boolean;
  onReload: () => void;
}) {
  const mismatch = ledger?.days.filter((d) => d.diff !== null && d.diff !== 0 && (d.covered || d.inAmount > 0)) ?? [];

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-[15px] font-bold text-gray-900 flex items-center gap-1.5">
          <Icon name="Wallet" size={16} className="text-brand-600" /> 출금계좌 입금·출금 내역
          <span className="text-[11px] font-normal text-gray-400">최근 7일 · 잔액 기준</span>
        </h2>
        <button
          onClick={onReload}
          disabled={loading}
          className="flex items-center gap-1 px-2.5 py-1.5 text-[12px] text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50"
        >
          <Icon name="Reorder" size={13} className={loading ? "animate-spin" : ""} /> 새로고침
        </button>
      </div>
      <p className="text-[11.5px] text-gray-400 leading-relaxed mb-3">
        입금 직전 잔액과 직후 잔액을 비교해 들어온 금액을 계산하고, 시드페이 입금 예정액과 맞춰 봅니다.
        잔액은 {ledger?.intervalMin ?? 20}분마다 자동으로, 그리고 [조회]·이체 때마다 기록돼요.
      </p>

      {!ledger ? (
        <p className="text-[13px] text-gray-400 py-4">{loading ? "불러오는 중…" : "내역을 불러오지 못했습니다."}</p>
      ) : (
        <>
          {mismatch.length > 0 && (
            <div className="mb-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-[12px] text-brand-800">
              시드페이 예정액과 실제 입금액이 다른 날이 {mismatch.length}일 있어요:{" "}
              {mismatch.map((d) => dayLabel(d.date, ledger.today)).join(", ")}
              <span className="block text-[11px] text-brand-700/80 mt-0.5">
                취소분 상계, 수수료 차이, 시드페이 외 다른 입금 등이 원인일 수 있어요. 아래 입금 기록에서 시각·금액을 확인하세요.
              </span>
            </div>
          )}

          {/* 날짜별 */}
          <div className="overflow-x-auto -mx-1">
            <table className="[&_th]:whitespace-nowrap w-full min-w-[560px] text-[12.5px]">
              <thead>
                <tr className="text-[11px] text-gray-400 border-b border-gray-100">
                  <th className="text-left font-medium py-2 px-1">날짜</th>
                  <th className="text-right font-medium py-2 px-1">실제 입금</th>
                  <th className="text-right font-medium py-2 px-1">시드페이 예정</th>
                  <th className="text-right font-medium py-2 px-1">차이</th>
                  <th className="text-right font-medium py-2 px-1">이체 출금</th>
                  <th className="text-right font-medium py-2 px-1">기타 출금</th>
                </tr>
              </thead>
              <tbody>
                {ledger.days.map((d) => (
                  <tr key={d.date} className={`border-b border-gray-50 ${d.date === ledger.today ? "bg-brand-50/40" : ""}`}>
                    <td className="py-2 px-1 text-gray-700 whitespace-nowrap">
                      {dayLabel(d.date, ledger.today)}
                      {!d.covered && <span className="ml-1 text-[10px] text-gray-400">(기록 일부)</span>}
                    </td>
                    <td className="py-2 px-1 text-right tabular-nums font-semibold text-green-700">
                      {d.inAmount ? won(d.inAmount) : <span className="text-gray-300">0원</span>}
                      {d.inCount > 1 && <span className="ml-1 text-[10px] font-normal text-gray-400">{d.inCount}회</span>}
                    </td>
                    <td className="py-2 px-1 text-right tabular-nums text-gray-600">
                      {d.forecastNet === null ? "-" : won(d.forecastNet)}
                    </td>
                    <td className="py-2 px-1 text-right">
                      <DiffCell day={d} />
                    </td>
                    <td className="py-2 px-1 text-right tabular-nums text-gray-600">
                      {d.transferOut ? won(d.transferOut) : <span className="text-gray-300">0원</span>}
                      {d.transferCount > 0 && <span className="ml-1 text-[10px] text-gray-400">{d.transferCount}건</span>}
                    </td>
                    <td className="py-2 px-1 text-right tabular-nums text-gray-500">
                      {d.otherOut ? won(d.otherOut) : <span className="text-gray-300">0원</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 입금 기록 (직전 → 직후 잔액) */}
          <h3 className="mt-5 mb-2 text-[13px] font-bold text-gray-800">입금·기타 출금 기록</h3>
          {ledger.events.length === 0 ? (
            <p className="text-[12.5px] text-gray-400 py-2">
              아직 잔액 변화 기록이 없어요. 잔액 기록이 쌓이면 여기에 입금 시각과 금액이 표시됩니다.
            </p>
          ) : (
            <ul className="divide-y divide-gray-50">
              {ledger.events.map((e, i) => (
                <li key={`${e.toAt}-${i}`} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] text-gray-500">
                      {timeLabel(e.fromAt)} ~ {timeLabel(e.toAt)} 사이
                    </p>
                    <p className="text-[12px] text-gray-600 tabular-nums mt-0.5">
                      직전 {won(e.balBefore)} → 직후 {won(e.balAfter)}
                      {e.transferOut > 0 && <span className="text-gray-400"> (이체 {won(e.transferOut)} 반영)</span>}
                    </p>
                    {e.uncertainTransfers > 0 && (
                      <p className="text-[11px] text-brand-700 mt-0.5">
                        결과 미확정 이체 {e.uncertainTransfers}건이 끼어 있어 금액이 다를 수 있어요
                      </p>
                    )}
                  </div>
                  <span
                    className={`flex-none text-[13px] font-bold tabular-nums ${
                      e.type === "IN" ? "text-green-700" : "text-gray-500"
                    }`}
                  >
                    {e.type === "IN" ? "입금 +" : "기타 출금 −"}
                    {won(e.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
