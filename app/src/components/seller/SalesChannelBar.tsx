// 판매 경로별 주문 보기 (2026-11-26) — 셀러 주문 화면 위에 붙는 경로 탭 + 이번 달 경로별 합계
// 라이브 판매(본 사이트 주문·카드 주문서) / 쿠폰·추천 코드 판매(몰 회원 구매). 정산은 각각 따로(보기만 모음).
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { MALL_NAME } from "@/lib/accountLabels";
import { channelTotals, kstMonthRange } from "@/lib/salesChannels";

const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;

export default async function SalesChannelBar({ sellerProfileId, active, month }: { sellerProfileId: string; active: "live" | "coupon"; month?: string }) {
  const r = kstMonthRange(month);
  const t = await channelTotals(prisma as any, sellerProfileId, r.from, r.to);
  const tab = (key: "live" | "coupon", href: string, label: string) => (
    <Link
      href={href}
      className={`flex-1 rounded-xl px-3 py-2 text-center text-sm font-semibold transition-colors ${active === key ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:bg-white/60"}`}
      data-testid={`channel-tab-${key}`}
    >
      {label}
    </Link>
  );
  return (
    <div className="mb-4 space-y-2" data-testid="sales-channel-bar">
      <div className="flex gap-1 rounded-2xl bg-gray-100 p-1">
        {tab("live", "/seller/orders", "라이브 판매")}
        {tab("coupon", `/seller/orders/coupon${month ? `?m=${r.month}` : ""}`, "쿠폰·추천 코드 판매")}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl border border-gray-100 bg-white p-2.5">
          <p className="text-[11px] text-gray-500">{r.month.slice(5)}월 라이브 판매</p>
          <p className="text-sm font-bold text-gray-900">{won(t.live)}</p>
          <p className="text-[10px] text-gray-400">{t.liveCount}건</p>
        </div>
        <div className="rounded-xl border border-gray-100 bg-white p-2.5">
          <p className="text-[11px] text-gray-500">쿠폰·추천 코드 판매</p>
          <p className="text-sm font-bold text-gray-900">{won(t.coupon)}</p>
          <p className="text-[10px] text-gray-400">{t.couponCount}건 · 적립 {won(t.couponReward)}</p>
        </div>
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-2.5">
          <p className="text-[11px] text-gray-600">합계</p>
          <p className="text-sm font-bold text-gray-900">{won(t.live + t.coupon)}</p>
          <p className="text-[10px] text-gray-500">{t.liveCount + t.couponCount}건</p>
        </div>
      </div>
      <p className="text-[10px] text-gray-400">
        라이브 판매 = 라이브·셀러샵 주문과 카드 주문서(계좌입금 주문서 제외, 배송비·부분취소 차감) · 쿠폰·추천 코드 판매 = 내 쿠폰·추천 코드로 {MALL_NAME}에 들어온 회원 구매(할인 후 상품 금액). 정산은 각각 따로 돼요.
      </p>
    </div>
  );
}
