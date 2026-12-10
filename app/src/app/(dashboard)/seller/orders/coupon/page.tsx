// 쿠폰·추천 코드 판매 내역 (2026-11-26) — 내 쿠폰·추천 코드로 몰에 들어온 회원의 구매
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MALL_NAME } from "@/lib/accountLabels";
import SalesChannelBar from "@/components/seller/SalesChannelBar";
import { couponOrders, kstMonthRange } from "@/lib/salesChannels";

export const dynamic = "force-dynamic";

const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const STATUS: Record<string, string> = { PAID: "결제 완료", PREPARING: "상품 준비", SHIPPING: "배송 중", DELIVERED: "배송 완료", CONFIRMED: "구매 확정", CANCELLED: "취소", RETURNED: "반품" };
const REWARD: Record<string, string> = { PENDING: "구매 확정 대기", CONFIRMED: "적립 확정", SETTLED: "출금 처리", CANCELLED: "취소" };
const shift = (m: string, d: number) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm - 1 + d, 1)).toISOString().slice(0, 7);
};

export default async function SellerCouponOrdersPage(props: { searchParams?: Promise<{ m?: string }> }) {
  const sp = await props.searchParams;
  const session = await auth();
  if (session?.user?.role !== "SELLER") redirect("/");
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session!.user!.id }, select: { id: true } });
  if (!seller) redirect("/");
  const r = kstMonthRange(sp?.m);
  const rows = await couponOrders(prisma as any, seller.id, r.from, r.to);
  const thisMonth = kstMonthRange().month;
  return (
    <div className="animate-fade-in">
      <div className="mb-3">
        <h1 className="text-lg font-bold text-gray-900 sm:text-xl">주문 관리</h1>
        <p className="text-xs text-gray-500 sm:text-sm">판매 경로별로 나눠 봐요.</p>
      </div>
      <SalesChannelBar sellerProfileId={seller.id} active="coupon" month={r.month} />
      <div className="rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-sm font-bold text-gray-900">쿠폰·추천 코드 판매 내역</h2>
          <div className="ml-auto flex items-center gap-1 text-xs">
            <Link href={`/seller/orders/coupon?m=${shift(r.month, -1)}`} className="rounded-lg border border-gray-200 px-2 py-1 text-gray-600">‹</Link>
            <span className="px-1 font-semibold text-gray-800">{r.month}</span>
            {r.month < thisMonth ? <Link href={`/seller/orders/coupon?m=${shift(r.month, 1)}`} className="rounded-lg border border-gray-200 px-2 py-1 text-gray-600">›</Link> : <span className="rounded-lg border border-gray-100 px-2 py-1 text-gray-300">›</span>}
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">이 달 쿠폰·추천 코드 판매가 없어요. {MALL_NAME} 쿠폰·추천 링크를 구독자·시청자에게 보내 보세요.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm" data-testid="coupon-orders">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="px-3 py-2">결제일</th>
                  <th className="px-3 py-2">구매자</th>
                  <th className="px-3 py-2">상품</th>
                  <th className="px-3 py-2 text-right">금액</th>
                  <th className="px-3 py-2">상태</th>
                  <th className="px-3 py-2 text-right">내 적립</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id} className="border-t border-gray-100">
                    <td className="px-3 py-2 text-xs text-gray-600">{o.paidAt ? new Date(o.paidAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit" }) : "-"}</td>
                    <td className="px-3 py-2 text-xs">{o.buyerName}</td>
                    <td className="px-3 py-2 text-xs">{o.productSummary}</td>
                    <td className="px-3 py-2 text-right text-xs font-semibold">{won(o.itemAmount)}</td>
                    <td className="px-3 py-2 text-xs">{STATUS[o.status] ?? o.status}</td>
                    <td className="px-3 py-2 text-right text-xs">
                      {won(o.reward)}
                      {o.rewardStatus && <p className="text-[10px] text-gray-400">{REWARD[o.rewardStatus] ?? o.rewardStatus}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[11px] text-gray-400">적립금 출금은 ‘{MALL_NAME} 셀러 대시보드’에서 신청해요. 배송·교환·반품은 본사가 처리해요.</p>
      </div>
    </div>
  );
}
