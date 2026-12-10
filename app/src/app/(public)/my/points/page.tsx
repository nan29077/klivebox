import BackLink from "@/components/shared/BackLink";
import { Icon } from '@/components/shared/Icon';
import { redirect } from "next/navigation";
import { requireBuyerSession } from "@/lib/buyerGuard";
import { Gift } from 'lucide-react';

export const dynamic = "force-dynamic";

export default async function PointsPage() {
  const session = await requireBuyerSession();

  // 포인트 적립 기능은 아직 없다(2026-12-07 기준) — 잔액·내역은 비어 있는 상태로 보여 준다
  const pointBalance = 0;
  const pointHistory: { id: string; type: string; amount: number; desc: string; date: string }[] = [];

  return (
    <div className="animate-fade-in pb-4">
      <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback="/my" className="text-gray-500 hover:text-gray-900">
            <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">포인트</h1>
        </div>
      </div>

      {/* 포인트 잔액 */}
      <div className="mx-4 mt-4 bg-gradient-to-r from-brand-500 to-brand-600 rounded-2xl p-5 text-white">
        <div className="flex items-center gap-2 mb-2">
          <Icon name="Wallet" size={18} strokeWidth={1.5} />
          <span className="text-xs font-medium text-white/80">보유 포인트</span>
        </div>
        <p className="text-3xl font-bold">{pointBalance.toLocaleString()} P</p>
      </div>

      {/* 포인트 적립 안내 — 2026-12-07: 적립 기능이 아직 없어 '준비 중'으로 정직하게 안내(예전 문구 '가입 1,000P·구매 1%·리뷰 200P'는 실제로 지급되지 않았음) */}
      <div className="px-4 mt-4">
        <div className="flex items-start gap-3 p-3 bg-white rounded-xl border border-gray-100">
          <div className="w-9 h-9 flex-shrink-0 rounded-lg bg-brand-50 flex items-center justify-center text-brand-600">
            <Gift size={18} strokeWidth={1.5} />
          </div>
          <div>
            <p className="text-sm font-medium text-gray-800">포인트 적립은 준비 중이에요</p>
            <p className="text-[11px] text-gray-400 mt-0.5">적립이 시작되면 적립 기준과 내역을 이 화면에서 알려 드릴게요. 지금은 구독한 셀러의 쿠폰·추천 링크로 특별가 혜택을 받을 수 있어요.</p>
          </div>
        </div>
      </div>

      {/* 포인트 내역 */}
      <div className="px-4 mt-6">
        <h3 className="text-xs font-bold text-gray-500 mb-3">포인트 내역</h3>
        {pointHistory.length === 0 ? (
          <div className="text-center py-12 text-gray-400 bg-white rounded-xl border border-gray-100">
            <Icon name="Wallet" size={36} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
            <p className="text-xs">아직 포인트 내역이 없습니다.</p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
            {pointHistory.map((item) => (
              <div key={item.id} className="flex items-center justify-between px-4 py-3 border-b border-gray-50 last:border-0">
                <div>
                  <p className="text-sm text-gray-800">{item.desc}</p>
                  <p className="text-[10px] text-gray-400">{item.date}</p>
                </div>
                <span className={`text-sm font-bold ${item.amount > 0 ? "text-brand-600" : "text-gray-500"}`}>
                  {item.amount > 0 ? "+" : ""}{item.amount.toLocaleString()}P
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
