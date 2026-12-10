"use client";
// 최고관리자 셀러 상세: 판매 경로별 매출(라이브 / 쿠폰·추천 코드) — 2026-11-26
import { useEffect, useState } from "react";
import { MonthStepper } from "@/components/shared/DateRangeBar";

const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
type T = { live: number; liveCount: number; coupon: number; couponCount: number; couponReward: number };

export default function SellerChannelTotals({ sellerId }: { sellerId: string }) {
  const [m, setM] = useState(kst());
  const [t, setT] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    setT(null);
    fetch(`/api/admin/sellers/channels?sellerId=${encodeURIComponent(sellerId)}&m=${m}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => alive && !j.error && setT(j))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [sellerId, m]);
  return (
    <div className="my-3 rounded-xl border border-gray-100 bg-gray-50 p-3" data-testid="seller-channel-totals">
      <div className="mb-2 flex items-center gap-2">
        <p className="text-xs font-semibold text-gray-700">판매 경로별 매출</p>
        <div className="ml-auto">
          <MonthStepper value={m} max={kst()} onChange={setM} />
        </div>
      </div>
      {!t ? (
        <p className="py-2 text-center text-[11px] text-gray-400">불러오는 중…</p>
      ) : (
        <div className="grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[10px] text-gray-500">라이브 판매</p>
            <p className="text-sm font-bold text-gray-900">{won(t.live)}</p>
            <p className="text-[10px] text-gray-400">{t.liveCount}건</p>
          </div>
          <div>
            <p className="text-[10px] text-gray-500">쿠폰·추천 코드</p>
            <p className="text-sm font-bold text-gray-900">{won(t.coupon)}</p>
            <p className="text-[10px] text-gray-400">{t.couponCount}건 · 적립 {won(t.couponReward)}</p>
          </div>
          <div>
            <p className="text-[10px] text-gray-500">합계</p>
            <p className="text-sm font-bold text-gray-900">{won(t.live + t.coupon)}</p>
          </div>
        </div>
      )}
    </div>
  );
}
