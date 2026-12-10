import { channelSlotIds } from "@/lib/liveChannel";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import AdminUsersTabsClient from "@/components/admin/AdminUsersTabsClient";
import { getAdminSellers } from "@/lib/adminSellers";
import { influencerOnlyUserIds, testUserIds } from "@/lib/mall/accounts";
import { displayAccountName } from "@/lib/accountDisplay";
import { sellerOriginMap } from "@/lib/sellerOrigin";
import { listAgencies } from "@/lib/agency";
import { BRAND_ACCOUNTS_ENABLED, HIDE_MAIN_DISTRIBUTOR, PARTNER_ENABLED } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  // 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송실 계정(로그인 비밀번호 없음)은 회원 목록에 넣지 않는다
  const channelSlotUserIds = await (async () => {
    const ids = await channelSlotIds().catch(() => [] as string[]);
    if (!ids.length) return [] as string[];
    return (await prisma.sellerProfile.findMany({ where: { id: { in: ids } }, select: { userId: true } })).map((r) => r.userId);
  })();
  const [usersRaw, sellers, middleAdmins] = await Promise.all([
    prisma.user.findMany({
      ...(channelSlotUserIds.length ? { where: { id: { notIn: channelSlotUserIds } } } : {}),
      include: {
        _count: { select: { orders: true, reviews: true } },
        sellerProfile: { select: { id: true, commissionRate: true } },
        accounts: { select: { provider: true } }, // 소셜 가입 제공자(카카오·네이버·구글) 판별용
        buyerProfile: {
          select: {
            primarySeller: {
              select: {
                user: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    getAdminSellers(),
    prisma.middleAdminProfile.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  // 2026-11-26 K 라이브 박스 회원관리: 쓰지 않는 계정 종류(총판·브랜드)는 목록에서 뺀다
  const hiddenRoles = new Set<string>([
    ...(HIDE_MAIN_DISTRIBUTOR ? ["NODE"] : []),
    ...(!BRAND_ACCOUNTS_ENABLED ? ["BRAND_ADMIN"] : []),
    ...(!PARTNER_ENABLED && HIDE_MAIN_DISTRIBUTOR ? ["MIDDLE_ADMIN"] : []),
  ]);
  const visibleRaw = usersRaw.filter((u) => !hiddenRoles.has(u.role as string));
  void influencerOnlyUserIds; // (예전 기준: K 라이브 박스 승인 전 몰 셀러) — 지금은 가입처 기준으로 나눈다
  const testIds = await testUserIds(prisma);
  // 셀러 가입처: K 라이브 박스 가입 = 라이브 셀러, K 브랜드몰 가입 = 인플루언서 셀러(K 라이브 박스 이용 승인 후에도 그대로)
  const sellerUserIds = visibleRaw.filter((u) => u.role === "SELLER").map((u) => u.id);
  const origin = await sellerOriginMap(prisma, sellerUserIds);
  // 공동구매 셀러 = 공동구매 몰(groupStore)을 가진 셀러(로그인 세션의 GROUP_SELLER와 같은 기준)
  const groupSellerUserIds = new Set<string>(
    sellerUserIds.length
      ? (await prisma.groupStore.findMany({ where: { seller: { userId: { in: sellerUserIds } } }, select: { seller: { select: { userId: true } } } }).catch(() => [])).map((g) => g.seller.userId)
      : [],
  );
  // 크루(K 브랜드몰 회원) = 몰 회원 기록이 있는 구매자
  const buyerIds = visibleRaw.filter((u) => u.role === "BUYER").map((u) => u.id);
  const crewRows: { userId: string; captainSellerId: string | null }[] = buyerIds.length
    ? await (prisma as any).mallMember.findMany({ where: { userId: { in: buyerIds } }, select: { userId: true, captainSellerId: true } }).catch(() => [])
    : [];
  const crewMap = new Map(crewRows.map((c) => [c.userId, c.captainSellerId]));
  // 2026-11-28 메인 셀러(구독) · 에이전시 담당자 로그인 계정(구매 회원 역할 + 에이전시 연결) 구분
  const subRows: { userId: string; sellerId: string }[] = buyerIds.length
    ? await (prisma as any).sellerSubscription.findMany({ where: { userId: { in: buyerIds } }, select: { userId: true, sellerId: true } }).catch(() => [])
    : [];
  const subMap = new Map(subRows.map((r) => [r.userId, r.sellerId]));
  const agencyAccRows: { userId: string; agencyId: string; status: string }[] = buyerIds.length
    ? await (prisma as any).kliveboxAgencyAccount?.findMany({ where: { userId: { in: buyerIds } }, select: { userId: true, agencyId: true, status: true } }).catch(() => []) ?? []
    : [];
  const agencyNames = new Map<string, string>(
    agencyAccRows.length ? (await (prisma as any).mallAgency.findMany({ where: { id: { in: agencyAccRows.map((r) => r.agencyId) } }, select: { id: true, name: true } }).catch(() => [])).map((a: any) => [a.id, a.name]) : [],
  );
  const agencyAcc = new Map(agencyAccRows.map((r) => [r.userId, r]));
  const AGENCY_STATUS: Record<string, string> = { PENDING: "승인 대기", APPROVED: "활동", REJECTED: "반려" };
  const sellerNameById = new Map<string, string>(sellers.map((s: any) => [s.id, s.shopName]));
  const sellerByUser = new Map<string, any>(sellers.map((s: any) => [s.userId, s]));
  const roleById = new Map(usersRaw.map((u) => [u.id, u.role as string]));
  const kindOf = (u: { id: string; role: string }) =>
    u.role === "SELLER" && groupSellerUserIds.has(u.id) ? "GROUP_SELLER" : u.role === "SELLER" ? (origin.get(u.id)?.origin === "BRANDMALL" ? "INFLUENCER" : "SELLER") : u.role === "BUYER" && agencyAcc.has(u.id) ? "AGENCY_ACCOUNT" : u.role === "BUYER" && crewMap.has(u.id) ? "CREW" : u.role;
  const affilOf = (u: { id: string; role: string }) => {
    if (u.role === "SELLER") {
      const s = sellerByUser.get(u.id);
      const o = origin.get(u.id);
      const parts = [s?.middleAdminName ? `파트너 ${displayAccountName(s.middleAdminName)}` : null, o?.agencyName ? `에이전시 ${o.agencyName}` : null].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    if (agencyAcc.has(u.id)) {
      const a = agencyAcc.get(u.id)!;
      return `에이전시 ${agencyNames.get(a.agencyId) ?? "-"} 로그인 · ${AGENCY_STATUS[a.status] ?? a.status}`;
    }
    if (crewMap.has(u.id)) {
      const cap = crewMap.get(u.id);
      return cap ? `셀러 ${sellerNameById.get(cap) ?? "-"}` : "소속 셀러 없음";
    }
    return null;
  };
  const users = visibleRaw.map((u) => ({
    id: u.id,
    name: displayAccountName(u.name),
    email: u.email,
    phone: u.phone,
    gender: u.gender,
    birthday: u.birthday,
    role: u.role,
    kind: kindOf(u as any),
    affil: affilOf(u as any),
    isTest: testIds.has(u.id),
    isActive: u.isActive,
    orderCount: u._count.orders,
    reviewCount: u._count.reviews,
    createdAt: u.createdAt.toISOString(),
    sellerId: u.sellerProfile?.id ?? null,
    commissionRate: u.sellerProfile?.commissionRate != null ? Number(u.sellerProfile.commissionRate) : null,
    // 소셜 가입 제공자 목록(중복 제거). OAuth 계정이 없으면 이메일(비밀번호) 가입.
    authProviders: [...new Set(u.accounts.map((a) => a.provider))],
    // 구매자 주력 소속 셀러 이름 (BUYER 역할에만 의미 있음)
    primarySellerName: u.buyerProfile?.primarySeller?.user?.name ?? null,
    // 메인 셀러(구독) — 2026-11-28
    mainSellerName: subMap.has(u.id) ? sellerNameById.get(subMap.get(u.id)!) ?? null : null,
  }));

  const serializedMiddleAdmins = middleAdmins.map((m) => ({
    id: m.id,
    name: displayAccountName(m.name),
  }));

  // 셀러 탭 2개(라이브 셀러 / 인플루언서 셀러)는 셀러 관리 목록과 같은 화면을 쓴다
  const sellerRows = sellers
    .filter((x: { userId: string }) => roleById.get(x.userId) === "SELLER")
    .map((x: any) => {
      const o = origin.get(x.userId);
      return { ...x, middleAdminName: displayAccountName(x.middleAdminName), origin: o?.origin ?? "KLIVEBOX", kliveboxEnabled: o?.kliveboxEnabled ?? true, agencyName: o?.agencyName ?? null };
    });
  const agencyList = await listAgencies(prisma).catch(() => []);
  // 2026-12-09 직접 가입 신청한 에이전시는 승인 전에도 꺼짐(isActive=false)이라, 신청 상태를 함께 넘겨 '승인 대기'·'반려'로 구분한다
  const agencySignup = new Map<string, string>(
    agencyList.length
      ? ((await (prisma as any).kliveboxAgencyAccount?.findMany({ where: { agencyId: { in: agencyList.map((a: any) => a.id) } }, select: { agencyId: true, status: true } }).catch(() => [])) ?? []).map((r: any) => [r.agencyId, r.status])
      : [],
  );
  const agencies = agencyList.map((a: any) => ({
    id: a.id, name: a.name, code: a.code, managerName: a.managerName, phone: a.phone, email: a.email,
    kliveboxRate: a.kliveboxRate, mallRate: a.mallRate, isActive: a.isActive, sellerCount: a.sellerCount,
    bankName: a.bankName, accountMasked: a.accountMasked, settleMethod: a.settleMethod,
    signupStatus: agencySignup.get(a.id) ?? null,
  }));

  return (
    <>
      {/* 2026-12-04 K 라이브 박스: 회원별 정산 확정일(셀러·파트너·에이전시 — 일괄 적용 + 개별 값 우선) */}
      {PARTNER_ENABLED && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#c9dcfb] bg-[#f3f8ff] px-4 py-3 text-[13px] text-gray-700" data-testid="users-settle-rules-link">
          <span>셀러·파트너·에이전시의 <b>정산 확정일</b>을 한꺼번에 정하거나 회원마다 따로 정할 수 있어요(따로 정한 값이 우선).</span>
          <Link href="/admin/settle-rules" className="rounded-lg bg-[#0050c8] px-3 py-1.5 text-[12px] font-semibold text-white" data-strong="">
            정산 확정일 관리
          </Link>
        </div>
      )}
      <AdminUsersTabsClient
        users={users}
        sellersGroup={sellerRows.filter((x: any) => x.groupSeller)}
        sellersLive={sellerRows.filter((x: any) => !x.groupSeller && x.origin === "KLIVEBOX")}
        sellersInfluencer={sellerRows.filter((x: any) => !x.groupSeller && x.origin === "BRANDMALL")}
        middleAdmins={serializedMiddleAdmins}
        agencies={agencies}
      />
    </>
  );
}
