import BackLink from "@/components/shared/BackLink";
import Link from "next/link";
import { Icon } from "@/components/shared/Icon";
import { prisma } from "@/lib/prisma";
import { requireBuyerSession } from "@/lib/buyerGuard";
import { MALL_NAME } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

const couponLabel = (c?: { discountType: string; discountValue: number; minOrderAmount: number } | null) => {
  if (!c) return "게임 당첨 쿠폰";
  const base = c.discountType === "PERCENT" ? `${c.discountValue}% 할인` : c.discountType === "AMOUNT" ? `${c.discountValue.toLocaleString("ko-KR")}원 할인` : `${c.discountValue.toLocaleString("ko-KR")}원 상품 할인권`;
  return c.minOrderAmount ? `${base} (${c.minOrderAmount.toLocaleString("ko-KR")}원 이상)` : base;
};

// 쿠폰함 (2026-11-28) — K 브랜드몰 셀러 쿠폰(크루 혜택) + 라이브 게임 당첨 쿠폰
export default async function MyCouponsPage() {
  const session = await requireBuyerSession();
  const uid = session.user!.id;
  const now = new Date();
  const [member, games] = await Promise.all([
    (prisma as any).mallMember
      .findUnique({ where: { userId: uid }, select: { entryType: true, captainSellerId: true, joinedAt: true, benefitRevokedAt: true, sellerCode: { select: { code: true, name: true, isCoupon: true, endAt: true } } } })
      .catch(() => null),
    prisma.userGameCoupon.findMany({ where: { userId: uid }, include: { gameCoupon: { select: { discountType: true, discountValue: true, minOrderAmount: true } } }, orderBy: { createdAt: "desc" }, take: 50 }).catch(() => [] as any[]),
  ]);
  const captain = member?.captainSellerId ? await prisma.sellerProfile.findUnique({ where: { id: member.captainSellerId }, select: { shopName: true } }).catch(() => null) : null;
  const crew = member && (member.entryType === "SELLER" || member.entryType === "CREW");
  const usable = (games as any[]).filter((g) => !g.usedAt && g.expiresAt > now);
  const done = (games as any[]).filter((g) => g.usedAt || g.expiresAt <= now);

  return (
    <div className="animate-fade-in pb-6" data-testid="my-coupons">
      <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3 flex items-center gap-3">
        <BackLink fallback="/my" className="text-gray-500 hover:text-gray-900">
          <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
        </BackLink>
        <h1 className="text-base font-bold text-gray-900">쿠폰함</h1>
      </div>

      <section className="px-4 pt-4">
        <h2 className="text-[13px] font-bold text-gray-900 mb-2">{MALL_NAME} 셀러 쿠폰</h2>
        {crew ? (
          <div className={`rounded-2xl border p-4 ${member.benefitRevokedAt ? "border-gray-200 bg-gray-50" : "border-brand-100 bg-brand-50"}`}>
            <p className="text-[15px] font-bold text-gray-900">{captain?.shopName ?? "셀러"} 크루 혜택</p>
            <p className="text-[12px] text-gray-600 mt-1">
              {member.benefitRevokedAt ? "회원가 혜택이 해제됐어요. 상시 판매 가격으로 이용해요." : `${MALL_NAME}에서 특별가로 살 수 있어요.`}
            </p>
            {member.sellerCode?.code && <p className="text-[11px] text-gray-400 mt-2">가입 쿠폰 {member.sellerCode.name ? `‘${member.sellerCode.name}’ ` : ""}· {new Date(member.joinedAt).toLocaleDateString("ko-KR")} 사용</p>}
            {!member.benefitRevokedAt && <Link href="/mall" className="mt-3 inline-block rounded-lg bg-gray-900 px-3 py-2 text-[12px] font-bold text-white" data-strong>{MALL_NAME} 특가 보기</Link>}
          </div>
        ) : (
          <div className="rounded-2xl bg-gray-50 p-4">
            <p className="text-[13px] font-semibold text-gray-800">아직 사용한 셀러 쿠폰이 없어요</p>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">구독한 셀러가 보내는 쿠폰·추천 링크로 {MALL_NAME}에 들어오면 특별가로 살 수 있어요.</p>
          </div>
        )}
      </section>

      <section className="px-4 pt-5">
        <h2 className="text-[13px] font-bold text-gray-900 mb-2">라이브 게임 쿠폰 <span className="text-brand-600">{usable.length}</span></h2>
        {usable.length === 0 && done.length === 0 ? (
          <p className="rounded-2xl bg-gray-50 p-4 text-[12px] text-gray-500">라이브 게임에서 당첨된 쿠폰이 여기에 모여요.</p>
        ) : (
          <ul className="space-y-2">
            {[...usable, ...done].map((g: any) => {
              const off = !!g.usedAt || g.expiresAt <= now;
              return (
                <li key={g.id} className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${off ? "border-gray-100 bg-gray-50 opacity-60" : "border-gray-100 bg-white"}`}>
                  <span className="w-10 h-10 rounded-xl bg-brand-50 flex items-center justify-center shrink-0"><Icon name="Coupon" size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-gray-900 truncate">{couponLabel(g.gameCoupon)}</span>
                    <span className="block text-[11px] text-gray-400">{g.usedAt ? "사용 완료" : g.expiresAt <= now ? "기간 만료" : `${new Date(g.expiresAt).toLocaleDateString("ko-KR")}까지`}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <Link href="/my/game-coupons" className="mt-3 block text-center text-[12px] font-semibold text-brand-600">게임 당첨 내역 및 쿠폰 보기</Link>
      </section>
    </div>
  );
}
