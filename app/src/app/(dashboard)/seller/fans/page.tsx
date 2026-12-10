import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Link2, Users, Bell, UserCheck } from 'lucide-react';
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import PaginatedFansList from "./PaginatedFansList";
import { getFeatureFlags } from "@/lib/settings";
import { CREW_IGA, CREW_LABEL, CREW_RO, MALL_NAME } from "@/lib/accountLabels";
import { countSubscribers, everSubscribedUserIds } from "@/lib/subscription";
import { crewPurchaseTotals } from "@/lib/crewPurchases";

export const dynamic = "force-dynamic";

// 셀러의 크루(K 라이브 박스: 팬) 관리 (2026-11-23 개편)
// - 크루 = 알림 설정(seller_followers) ∪ 구독(현재·지난) ∪ 추천 링크 유입 ∪ 주력 팬
// - 회원별로 '지금 구독 중인지'는 보여 주지 않는다 → 다른 셀러로 구독을 옮겨도 이 셀러는 알 수 없고 구독자 수만 줄어든다
// - 구매는 라이브 구매(라이브·셀러샵 주문 + 주문서) / 폐쇄몰 구매(이 셀러가 캡틴이었던 주문) / 합계로 나눠 보여 준다
// - PICK·채널 인증은 2026-11-23 폐지
const userSelect = { id: true, name: true, email: true, phone: true, gender: true, birthday: true, avatar: true, createdAt: true, accounts: { select: { provider: true } } } as const;

export default async function SellerFansPage() {
  const session = await auth();
  if (session?.user?.role !== "SELLER") redirect("/");

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
    include: {
      fans: { include: { user: { select: userSelect } } },
      referredBuyers: { include: { user: { select: userSelect } } },
      followers: { include: { buyer: { include: { user: { select: userSelect } } } } },
    },
  });

  if (!seller) redirect("/");

  const flags = await getFeatureFlags();

  type U = { id: string; name: string; email: string | null; phone: string | null; gender: string | null; birthday: string | null; avatar: string | null; createdAt: Date; accounts: { provider: string }[] };
  type FanRow = {
    userId: string;
    name: string;
    email: string | null;
    phone: string | null;
    gender: string | null;
    birthday: string | null;
    avatar: string | null;
    joinedAt: Date;
    orderCount: number;
    authProviders: string[];
    isAlert: boolean;      // 라이브 알림 설정
    isReferred: boolean;   // 추천인 코드 유입
    isPrimary: boolean;    // 주력 팬(단골)
    live: number;          // 라이브 구매 합계
    mall: number;          // 폐쇄몰 구매 합계(이 셀러가 소속 셀러이던 주문)
    total: number;
  };
  const fanMap = new Map<string, FanRow>();
  const ensure = (u: U): FanRow => {
    let row = fanMap.get(u.id);
    if (!row) {
      row = {
        userId: u.id, name: u.name, email: u.email, phone: u.phone, gender: u.gender, birthday: u.birthday, avatar: u.avatar,
        joinedAt: u.createdAt, orderCount: 0,
        authProviders: [...new Set(u.accounts.map((a) => a.provider))],
        isAlert: false, isReferred: false, isPrimary: false, live: 0, mall: 0, total: 0,
      };
      fanMap.set(u.id, row);
    }
    return row;
  };

  for (const f of seller.followers) ensure(f.buyer.user).isAlert = true;
  if (flags.referral) for (const r of seller.referredBuyers) ensure(r.user).isReferred = true;
  for (const fan of seller.fans) ensure(fan.user).isPrimary = true;

  // 구독(현재·지난) 회원 — 회원별 구독 여부는 표시하지 않는다
  const [subscriberIds, subCount] = await Promise.all([
    everSubscribedUserIds(prisma, seller.id).catch(() => [] as string[]),
    countSubscribers(prisma, [seller.id]).then((m) => m.get(seller.id) ?? 0).catch(() => 0),
  ]);
  const missing = subscriberIds.filter((id) => !fanMap.has(id));
  if (missing.length) {
    const users = await prisma.user.findMany({ where: { id: { in: missing } }, select: userSelect });
    for (const u of users) ensure(u);
  }

  const totals = await crewPurchaseTotals(prisma, [...fanMap.keys()], seller.id);
  for (const row of fanMap.values()) {
    const t = totals.get(row.userId);
    if (!t) continue;
    row.live = t.live;
    row.mall = t.mall;
    row.total = t.total;
    row.orderCount = t.totalCount;
  }

  // 정렬: 주력 → 구매 합계 → 최근 가입순
  const allFans = Array.from(fanMap.values()).sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (a.total !== b.total) return b.total - a.total;
    return b.joinedAt.getTime() - a.joinedAt.getTime();
  });
  const sumLive = allFans.reduce((s, f) => s + f.live, 0);
  const sumMall = allFans.reduce((s, f) => s + f.mall, 0);
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

  return (
    <div className="animate-fade-in">
      <PageHeader title={`${CREW_LABEL} 관리`} description={`총 ${allFans.length}명의 ${CREW_LABEL}`} />

      {/* KPI */}
      <div className={`grid ${flags.referral ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"} gap-2 mb-3`}>
        <div className="bg-white rounded-xl border border-gray-100 p-3 text-center">
          <Users size={18} strokeWidth={1.5} className="mx-auto text-gray-500 mb-1" />
          <p className="text-base font-bold text-gray-900">{allFans.length}</p>
          <p className="text-[11px] text-gray-400">전체 {CREW_LABEL}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-3 text-center" data-testid="crew-subscribers">
          <UserCheck size={18} strokeWidth={1.5} className="mx-auto text-brand-500 mb-1" />
          <p className="text-base font-bold text-gray-900">{subCount}</p>
          <p className="text-[11px] text-gray-400">구독자</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-3 text-center">
          <Bell size={18} strokeWidth={1.5} className="mx-auto text-amber-500 mb-1" />
          <p className="text-base font-bold text-gray-900">{seller.followers.length}</p>
          <p className="text-[11px] text-gray-400">알림 설정</p>
        </div>
        {flags.referral && (
          <div className="bg-white rounded-xl border border-gray-100 p-3 text-center">
            <Link2 size={18} strokeWidth={1.5} className="mx-auto text-brand-500 mb-1" />
            <p className="text-base font-bold text-gray-900">{seller.referredBuyers.length}</p>
            <p className="text-[11px] text-gray-400">추천 링크 유입</p>
          </div>
        )}
      </div>

      {/* 구매 합계 */}
      <div className="grid grid-cols-3 gap-2 mb-6" data-testid="crew-purchase-summary">
        <div className="bg-white rounded-xl border border-gray-100 p-3">
          <p className="text-[11px] text-gray-400">라이브 구매</p>
          <p className="text-sm font-bold text-gray-900">{won(sumLive)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-3">
          <p className="text-[11px] text-gray-400">{MALL_NAME} 구매</p>
          <p className="text-sm font-bold text-gray-900">{won(sumMall)}</p>
        </div>
        <div className="bg-brand-50 rounded-xl border border-brand-100 p-3">
          <p className="text-[11px] text-brand-700">합계</p>
          <p className="text-sm font-bold text-gray-900">{won(sumLive + sumMall)}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Users size={14} className="text-brand-500" />
            <h3 className="text-sm font-bold text-gray-900">{CREW_LABEL} 목록 ({allFans.length})</h3>
          </div>
          <p className="text-[11px] text-gray-400 mt-0.5">내 샵을 구독·알림 설정했거나 추천 링크·주력 {CREW_RO} 연결된 회원</p>
        </div>
        {allFans.length === 0 ? (
          <EmptyState
            card={false}
            icon={<Users size={24} />}
            title={`아직 ${CREW_IGA} 없어요`}
            description={`회원이 내 샵을 구독하거나 알림을 켜면 여기에 모여요`}
          />
        ) : (
          <PaginatedFansList
            crewLabel={CREW_LABEL}
            mallName={MALL_NAME}
            items={allFans.map((fan) => ({
              ...fan,
              joinedAt: new Date(fan.joinedAt).toISOString(),
            }))}
          />
        )}
      </div>
    </div>
  );
}
