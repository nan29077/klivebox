"use client";

/**
 * 대시보드 매출 캘린더 (최고관리자 · 셀러 공용).
 *
 * - 월 달력에 날짜별 매출을 짧게 표시하고, 금액이 클수록 칸 색이 진해진다.
 * - 날짜를 누르면 아래에 그날 매출·건수·결제수단별·부분취소·취소가 나온다.
 * - [기간] 모드에서는 시작일과 종료일을 차례로 눌러 그 기간 합계를 본다.
 * - 집계 기준은 lib/dailySales.ts (결제 시각 한국시간, 부분취소 차감, 전액취소 제외,
 *   계좌입금 주문서 제외, 간편계좌 등 K 라이브 박스 결제망 결제는 모두 포함).
 */

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, CalendarDays } from "lucide-react";
import {
  PAY_GROUPS,
  PAY_GROUP_LABEL,
  currentKstMonth,
  kstYmd,
  shortWon,
  sumDays,
  type DayStat,
  type MonthSales,
} from "@/lib/dailySales";

const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const md = (ymd: string) => `${Number(ymd.slice(5, 7))}.${Number(ymd.slice(8, 10))}`;

export default function SalesCalendar({
  endpoint,
  sellers,
  title = "날짜별 매출",
}: {
  /** /api/admin/sales/daily | /api/seller/sales/daily */
  endpoint: string;
  /** 최고관리자: 셀러 선택 목록 (없으면 선택 상자를 숨김) */
  sellers?: { id: string; shopName: string }[];
  title?: string;
}) {
  const thisMonth = currentKstMonth();
  const todayYmd = kstYmd(new Date());
  const [month, setMonth] = useState(thisMonth);
  const [sellerId, setSellerId] = useState("");
  const [data, setData] = useState<MonthSales | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rangeMode, setRangeMode] = useState(false);
  const [selStart, setSelStart] = useState<string | null>(null);
  const [selEnd, setSelEnd] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ month });
    if (sellerId) qs.set("sellerId", sellerId);
    fetch(`${endpoint}?${qs.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!alive) return;
        if (!res.ok || !json?.days) throw new Error(json?.error || "매출을 불러오지 못했습니다.");
        setData({ month: json.month, days: json.days, total: json.total });
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [endpoint, month, sellerId]);

  // 달이 바뀌면 선택을 오늘(이번 달) 또는 비움으로 되돌린다
  useEffect(() => {
    setSelStart(month === thisMonth ? todayYmd : null);
    setSelEnd(null);
  }, [month, thisMonth, todayYmd]);

  const days = data?.month === month ? data.days : [];
  const maxAmount = useMemo(() => days.reduce((m, d) => Math.max(m, d.amount), 0), [days]);
  const bestDay = useMemo(
    () => days.reduce<DayStat | null>((b, d) => (d.amount > 0 && (!b || d.amount > b.amount) ? d : b), null),
    [days],
  );
  // 일 평균: 이번 달이면 오늘까지, 지난 달이면 그 달 전체 일수로 나눈다 (미래 달은 0)
  const elapsedDays =
    month < thisMonth ? days.length : month === thisMonth ? Number(todayYmd.slice(8, 10)) : 0;
  const monthTotal = data?.month === month ? data.total : null;
  const dailyAvg = monthTotal && elapsedDays > 0 ? monthTotal.amount / elapsedDays : 0;

  const [y, m] = month.split("-").map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();

  const selected: DayStat | null = useMemo(() => {
    if (!selStart || days.length === 0) return null;
    if (rangeMode && selEnd) {
      const [a, b] = selStart <= selEnd ? [selStart, selEnd] : [selEnd, selStart];
      return sumDays(days.filter((d) => d.ymd >= a && d.ymd <= b), `${md(a)} ~ ${md(b)}`);
    }
    const d = days.find((x) => x.ymd === selStart);
    return d ? { ...d, ymd: md(d.ymd) } : null;
  }, [days, selStart, selEnd, rangeMode]);

  const inRange = (ymd: string) => {
    if (!selStart) return false;
    if (!rangeMode || !selEnd) return ymd === selStart;
    const [a, b] = selStart <= selEnd ? [selStart, selEnd] : [selEnd, selStart];
    return ymd >= a && ymd <= b;
  };

  const onPick = (ymd: string) => {
    if (!rangeMode) {
      setSelStart(ymd);
      setSelEnd(null);
      return;
    }
    if (!selStart || selEnd) {
      setSelStart(ymd);
      setSelEnd(null);
    } else {
      setSelEnd(ymd);
    }
  };

  const shade = (amount: number) => {
    if (amount <= 0 || maxAmount <= 0) return "bg-white";
    const r = amount / maxAmount;
    if (r > 0.75) return "bg-brand-300/70";
    if (r > 0.5) return "bg-brand-200/70";
    if (r > 0.25) return "bg-brand-100";
    return "bg-brand-50";
  };

  return (
    <section className="bg-white rounded-xl border border-gray-100 overflow-hidden">
      {/* 머리: 제목 · 셀러 선택 · 달 이동 */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-gray-50 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900 whitespace-nowrap">
            <CalendarDays size={15} className="text-brand-500 shrink-0" /> {title}
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMonth((v) => shiftMonth(v, -1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
              aria-label="이전 달"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-[13px] font-bold text-gray-800 tabular-nums min-w-[84px] text-center">
              {y}년 {m}월
            </span>
            <button
              type="button"
              onClick={() => setMonth((v) => shiftMonth(v, 1))}
              disabled={month >= thisMonth}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent"
              aria-label="다음 달"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {sellers && sellers.length > 0 && (
            <select
              value={sellerId}
              onChange={(e) => setSellerId(e.target.value)}
              className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-[12px] text-gray-700 min-w-0 flex-1 sm:flex-none sm:w-48"
              aria-label="셀러 선택"
            >
              <option value="">전체 셀러</option>
              {sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shopName}
                </option>
              ))}
            </select>
          )}
          <div className="flex rounded-lg border border-gray-200 p-0.5 text-[11.5px] font-semibold shrink-0">
            {[
              { v: false, label: "하루" },
              { v: true, label: "기간" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => {
                  setRangeMode(o.v);
                  setSelEnd(null);
                }}
                className={`px-2.5 h-6 rounded-md transition-colors ${
                  rangeMode === o.v ? "bg-gray-900 text-white tone-on" : "text-gray-500 hover:text-gray-700"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          {rangeMode && (
            <span className="text-[10.5px] text-gray-400">
              {selStart && !selEnd ? "끝 날짜를 눌러 주세요" : "시작 날짜를 눌러 주세요"}
            </span>
          )}
        </div>
      </div>

      {/* 월 요약 */}
      <div className="grid grid-cols-3 divide-x divide-gray-50 border-b border-gray-50 text-center">
        <div className="px-2 py-2.5 min-w-0">
          <p className="text-[10px] text-gray-400">월 합계</p>
          <p className="text-[13px] sm:text-sm font-bold text-gray-900 tabular-nums truncate">
            {monthTotal ? won(monthTotal.amount) : "-"}
          </p>
          <p className="text-[10px] text-gray-300">{monthTotal ? `${monthTotal.count}건` : ""}</p>
        </div>
        <div className="px-2 py-2.5 min-w-0">
          <p className="text-[10px] text-gray-400">일 평균</p>
          <p className="text-[13px] sm:text-sm font-bold text-gray-900 tabular-nums truncate">
            {monthTotal ? won(dailyAvg) : "-"}
          </p>
          <p className="text-[10px] text-gray-300">{elapsedDays > 0 ? `${elapsedDays}일 기준` : ""}</p>
        </div>
        <div className="px-2 py-2.5 min-w-0">
          <p className="text-[10px] text-gray-400">최고 매출일</p>
          <p className="text-[13px] sm:text-sm font-bold text-gray-900 tabular-nums truncate">
            {bestDay ? won(bestDay.amount) : "-"}
          </p>
          <p className="text-[10px] text-gray-300">{bestDay ? md(bestDay.ymd) : ""}</p>
        </div>
      </div>

      {/* 달력 */}
      <div className="px-2.5 sm:px-4 pt-3 pb-2 relative">
        <div className="grid grid-cols-7 gap-1 mb-1">
          {WEEK.map((w, i) => (
            <div
              key={w}
              className={`text-center text-[10px] font-semibold ${
                i === 0 ? "text-rose-400" : i === 6 ? "text-sky-500" : "text-gray-400"
              }`}
            >
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: lead }).map((_, i) => (
            <div key={`b${i}`} />
          ))}
          {days.map((d) => {
            const dayNum = Number(d.ymd.slice(8, 10));
            const future = d.ymd > todayYmd;
            const sel = inRange(d.ymd);
            const wd = (lead + dayNum - 1) % 7;
            return (
              <button
                key={d.ymd}
                type="button"
                onClick={() => onPick(d.ymd)}
                disabled={future}
                className={`relative min-w-0 h-12 sm:h-14 rounded-lg border px-0.5 pt-1 text-left transition-colors ${
                  sel ? "border-gray-900 ring-1 ring-gray-900" : "border-gray-100 hover:border-gray-300"
                } ${future ? "bg-gray-50/60 opacity-50" : shade(d.amount)}`}
                aria-label={`${md(d.ymd)} 매출 ${won(d.amount)}`}
              >
                <span
                  className={`block text-[10px] leading-none font-semibold pl-0.5 ${
                    d.ymd === todayYmd
                      ? "text-brand-600"
                      : wd === 0
                        ? "text-rose-800"
                        : wd === 6
                          ? "text-brand-900"
                          : "text-gray-700"
                  }`}
                >
                  {dayNum}
                </span>
                <span className="block mt-1 text-[9.5px] sm:text-[11px] leading-tight font-bold text-gray-800 text-center truncate tabular-nums">
                  {shortWon(d.amount)}
                </span>
                {d.count > 0 && (
                  <span className="hidden sm:block text-[10px] leading-tight text-gray-700 text-center">{d.count}건</span>
                )}
              </button>
            );
          })}
        </div>
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/60">
            <Loader2 size={20} className="animate-spin text-gray-400" />
          </div>
        )}
        {error && !loading && <p className="text-center text-[11px] text-red-500 py-2">{error}</p>}
      </div>

      {/* 선택한 날짜·기간 상세 */}
      <div className="px-4 sm:px-5 pb-4 pt-1">
        {selected ? (
          <div className="rounded-xl bg-gray-50 border border-gray-100 p-3.5 space-y-2.5">
            <div className="flex items-end justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-gray-500">{selected.ymd} 매출</p>
                <p className="text-lg font-extrabold text-gray-900 tabular-nums break-all">{won(selected.amount)}</p>
              </div>
              <p className="text-[11px] text-gray-500 shrink-0">결제 {selected.count}건</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
              {PAY_GROUPS.map((g) => (
                <div key={g} className="flex justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5">
                  <span className="text-gray-500 truncate">{PAY_GROUP_LABEL[g]}</span>
                  <span className="font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                    {won(selected.byGroup[g].amount)} · {selected.byGroup[g].count}건
                  </span>
                </div>
              ))}
              <div className="flex justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5">
                <span className="text-gray-500 truncate">상품주문 / 주문서</span>
                <span className="font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                  {selected.byKind.PRODUCT.count}건 / {selected.byKind.SHOP_ORDER.count}건
                </span>
              </div>
            </div>
            {(selected.partialCancelled > 0 || selected.cancelledCount > 0) && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-rose-500">
                {selected.partialCancelled > 0 && <span>부분취소 -{won(selected.partialCancelled)} (차감 반영)</span>}
                {selected.cancelledCount > 0 && (
                  <span>
                    전액취소 {selected.cancelledCount}건 ({won(selected.cancelledAmount)}, 매출 제외)
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-center text-[11px] text-gray-400 py-2">날짜를 누르면 그날 매출을 자세히 볼 수 있어요.</p>
        )}
        <p className="mt-2 text-[10px] text-gray-300 leading-relaxed">
          결제 시각(한국시간) 기준 · 부분취소 차감 · 전액취소 제외 · 계좌입금 주문서 제외
        </p>
      </div>
    </section>
  );
}
