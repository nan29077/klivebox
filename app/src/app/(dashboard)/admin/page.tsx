import { pendingSellerTotal } from "@/lib/sellerReviews";
import { BrandSymbol } from "@/components/shared/BrandProvider";
import { Icon } from '@/components/shared/Icon';
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withdrawnSellerApplication } from "@/lib/buyerWithdrawal";
import { getFeatureFlags } from "@/lib/settings";
import { formatPrice } from "@/lib/utils";
import { pickRoleAvatar } from "@/lib/defaults";
import SafeImage from "@/components/shared/SafeImage";
import SeedDataButton from "@/components/admin/SeedDataButton";
import { summarizeCardOrders, orderBreakdownText } from "@/lib/adminDashboardStats";
import { productToRecent, cardToRecent, mergeRecentOrders, RECENT_STATE_BADGE, recentOrderHref } from "@/lib/recentOrders";
import DashboardAutoRefresh from "@/components/shared/DashboardAutoRefresh";
import SalesCalendar from "@/components/shared/SalesCalendar";
import { integrationStatusList } from "@/lib/integrationStatus";
import { Suspense } from "react";
import AdminKpiSection from "@/components/admin/kpi/AdminKpiSection";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  const { brandDecoration: SHOW_MARKS } = await getFeatureFlags();
  const session = await auth();
  if (!session) redirect("/auth/login");
  if (session.user?.role !== "SUPER_ADMIN") redirect("/");

  // 날짜 기준 계산 (KST UTC+9)
  const nowKST = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const todayStartKST = new Date(Date.UTC(nowKST.getUTCFullYear(), nowKST.getUTCMonth(), nowKST.getUTCDate(), 0, 0, 0, 0));
  const todayStartUTC = new Date(todayStartKST.getTime() - 9 * 60 * 60 * 1000);
  // 이번 주 월요일 00:00 KST
  const dayOfWeek = nowKST.getUTCDay(); // 0=일, 1=월 ... 6=토
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStartKST = new Date(Date.UTC(nowKST.getUTCFullYear(), nowKST.getUTCMonth(), nowKST.getUTCDate() - diffToMonday, 0, 0, 0, 0));
  const weekStartUTC = new Date(weekStartKST.getTime() - 9 * 60 * 60 * 1000);

  const COMPLETED_STATUSES = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;
  // 2026-12-08 2차: 파트너·에이전시 채널 방송실(숨은 계정)은 회원·셀러 수에서 뺀다
  const roomIds = await import("@/lib/liveChannel").then((m) => m.channelSlotIds()).catch(() => [] as string[]);
  const notRoom = roomIds.length ? { id: { notIn: roomIds } } : {};
  const notRoomUser = roomIds.length ? { NOT: { sellerProfile: { id: { in: roomIds } } } } : {};
  // 결제 시각(없으면 주문 시각)이 since 이후인 상품주문 — top-level OR 충돌을 피하려고 AND 안에 넣어 쓴다
  const paidSince = (since: Date) => ({
    OR: [{ paidAt: { gte: since } }, { paidAt: null, createdAt: { gte: since } }],
  });

  const [
    userCount, sellerCount, brandCount, productCount,
    orderCount, totalRevenueAgg, pendingSellers, recentOrders,
    recentUsers, recentReviews, activeProductCount,
    todayProductOrders, todayUsers, pendingOrders,
    todayRevenueAgg, weekProductOrders, weekRevenueAgg,
    paidProductOrders, todayPendingCardOrders,
  ] = await Promise.all([
    prisma.user.count({ where: notRoomUser }),
    prisma.sellerProfile.count({ where: { ...notRoom, NOT: withdrawnSellerApplication } }),
    prisma.brandProfile.count(),
    prisma.product.count(),
    prisma.order.count(),
    // 총매출: 실제 주문 finalAmount 합계 (취소/환불 제외, 부분취소 누적액은 아래에서 차감)
    prisma.order.aggregate({
      _sum: { finalAmount: true, partialCancelAmount: true },
      where: { status: { in: [...COMPLETED_STATUSES] } },
    }),
    pendingSellerTotal().catch(() => null),
    // 최근 주문 — 결제된 상품주문만 (결제 실패·미결제 제외, 결제 후 취소는 포함)
    prisma.order.findMany({
      where: {
        AND: [{
          OR: [
            { status: { in: [...COMPLETED_STATUSES] } },
            { status: { in: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] }, pgTid: { not: null } },
          ],
        }],
      },
      select: {
        id: true, orderNumber: true, status: true, finalAmount: true, partialCancelAmount: true,
        paidAt: true, createdAt: true, pgTid: true, shippingName: true,
        user: { select: { name: true } }, seller: { select: { shopName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, name: true, email: true, role: true, createdAt: true, avatar: true, gender: true },
    }),
    prisma.review.findMany({
      include: {
        user: { select: { name: true } },
        product: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.product.count({ where: { isActive: true, isApproved: true } }),
    // 오늘 주문 건수 — 일반 상품주문은 결제 완료 건만 (매출과 같은 기준, 결제 실패·취소 제외)
    // 날짜는 결제 시각 기준(없으면 주문 시각) — 카드 주문서·매출 캘린더·정산과 같은 기준 (2026-11-16)
    prisma.order.count({
      where: { AND: [paidSince(todayStartUTC)], status: { in: [...COMPLETED_STATUSES] } },
    }),
    prisma.user.count({
      // 방송실용 숨은 계정은 전체 회원 수와 같이 빼고 센다
      where: { createdAt: { gte: todayStartUTC }, ...notRoomUser },
    }),
    prisma.order.count({ where: { status: "PENDING" } }),
    // 오늘 매출
    prisma.order.aggregate({
      _sum: { finalAmount: true, partialCancelAmount: true },
      where: { AND: [paidSince(todayStartUTC)], status: { in: [...COMPLETED_STATUSES] } },
    }),
    // 이번 주 주문 건수 — 결제 완료 건만
    prisma.order.count({
      where: { AND: [paidSince(weekStartUTC)], status: { in: [...COMPLETED_STATUSES] } },
    }),
    // 이번 주 매출
    prisma.order.aggregate({
      _sum: { finalAmount: true, partialCancelAmount: true },
      where: { AND: [paidSince(weekStartUTC)], status: { in: [...COMPLETED_STATUSES] } },
    }),
    // 전체 주문 건수 — 일반 상품주문 결제 완료 건
    prisma.order.count({ where: { status: { in: [...COMPLETED_STATUSES] } } }),
    // 오늘 작성됐지만 아직 결제 전인 카드결제 주문서 (취소·대기 주문서 제외)
    // NULL 함정 방지: NOT/notIn 은 NULL 행을 빼 버리므로 OR null 로 감싼다
    prisma.socialOrder.count({
      where: {
        orderType: "CARD",
        isWaiting: false,
        createdAt: { gte: todayStartUTC },
        AND: [
          { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
          { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
          { OR: [{ paymentStatus: null }, { paymentStatus: { notIn: ["PAID", "REFUNDED", "CANCELLED"] } }] },
        ],
      },
    }).catch(() => 0),
  ]);

  // 매출 캘린더 셀러 선택 목록
  const calendarSellers = await prisma.sellerProfile
    .findMany({ select: { id: true, shopName: true }, orderBy: { shopName: "asc" } })
    .catch(() => [] as { id: string; shopName: string }[]);

  // 카드결제 주문서(SocialOrder) 매출 합산 (취소 확정 제외)
  // Prisma 5 + MySQL: NULL 비교 버그 방지 및 top-level OR 충돌 방지를 위해 AND 안에 OR 래핑
  const socialCardOrders = await prisma.socialOrder.findMany({
    where: {
      orderType: "CARD",
      paymentStatus: "PAID",
      AND: [
        { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
      ],
    },
    select: { amount: true, partialCancelledAmount: true, paidAt: true, createdAt: true },
  }).catch(() => [] as { amount: any; partialCancelledAmount: any; paidAt: Date | null; createdAt: Date }[]);

  // 최근 주문 — 결제된 카드결제 주문서 (결제 후 취소 포함, 계좌입금 주문서 제외)
  const recentCardRows = await prisma.socialOrder.findMany({
    where: { orderType: "CARD", paidAt: { not: null }, paymentStatus: { in: ["PAID", "REFUNDED"] } },
    select: {
      id: true, title: true, name: true, snsNickname: true, amount: true, paymentAmount: true,
      partialCancelledAmount: true, paymentStatus: true, cancelStatus: true, orderType: true,
      paidAt: true, createdAt: true, sellerId: true,
    },
    orderBy: { paidAt: "desc" },
    take: 5,
  }).catch(() => []);
  const recentShopNames = new Map(
    (recentCardRows.length
      ? await prisma.sellerProfile.findMany({
          where: { id: { in: Array.from(new Set(recentCardRows.map((r) => r.sellerId))) } },
          select: { id: true, shopName: true },
        }).catch(() => [])
      : []
    ).map((s) => [s.id, s.shopName] as const),
  );
  const recentList = mergeRecentOrders([
    recentOrders.map((o) => productToRecent({
      ...o, buyerName: o.user?.name || o.shippingName, shopName: o.seller?.shopName,
    })),
    recentCardRows.map((r) => cardToRecent({ ...r, shopName: recentShopNames.get(r.sellerId) ?? null })),
  ], 5);

  // 부분취소 누적액 차감 — /admin/settlements 총매출·정산과 같은 기준 (결제 시각 기준)
  const cardStats = summarizeCardOrders(socialCardOrders, { todayStart: todayStartUTC, weekStart: weekStartUTC });
  const soTotalRevenue = cardStats.total.amount;
  const soTodayRevenue = cardStats.today.amount;
  const soWeekRevenue = cardStats.week.amount;

  // 주문 건수 = 일반 상품주문(결제 완료) + 카드결제 주문서(결제 완료). 계좌입금 주문서는 넣지 않는다.
  const todayOrders = todayProductOrders + cardStats.today.count;
  const weekOrders = weekProductOrders + cardStats.week.count;
  const totalOrders = paidProductOrders + cardStats.total.count;

  // Order 부분취소 누적액 차감 — 정산·정산관리 총매출과 같은 기준
  const netOrderSum = (agg: { _sum: { finalAmount: unknown; partialCancelAmount: unknown } }) =>
    Math.max(0, Number(agg._sum.finalAmount || 0) - Number(agg._sum.partialCancelAmount || 0));
  const revenue = netOrderSum(totalRevenueAgg) + soTotalRevenue;
  const todayRevenue = netOrderSum(todayRevenueAgg) + soTodayRevenue;
  const weekRevenue = netOrderSum(weekRevenueAgg) + soWeekRevenue;

  const roleLabels: Record<string, string> = {
    SUPER_ADMIN: "관리자", BRAND_ADMIN: "브랜드", SELLER: "라이브 셀러", BUYER: "구매자",
  };
  const roleColors: Record<string, string> = {
    SUPER_ADMIN: "bg-red-50 text-red-600", BRAND_ADMIN: "bg-purple-50 text-purple-600",
    SELLER: "bg-blue-50 text-blue-600", BUYER: "bg-gray-50 text-gray-600",
  };

  const notReadyIntegrations = (await integrationStatusList().catch(() => [])).filter((i) => !i.ready);
  return (
    <div className="animate-fade-in space-y-6">
      <DashboardAutoRefresh />
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-gray-900">관리자 대시보드</h1>
            <p className="text-xs text-gray-400 mt-0.5">{new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })}</p>
          </div>
          {SHOW_MARKS && <BrandSymbol alt="" width={48} height={48}
            className="w-11 h-11 object-contain opacity-70 pointer-events-none select-none hidden sm:block" aria-hidden="true" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/stats" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-100 bg-white px-3 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-50">
            <Icon name="Chart" size={14} />
            <span className="whitespace-nowrap">방문 통계</span>
          </Link>
          {pendingSellers !== null && pendingSellers > 0 && (
            <Link href="/admin/seller-approvals" className="flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-100 bg-brand-50 px-2.5 text-[11px] font-medium text-brand-700 transition-colors hover:bg-brand-100 sm:px-3 sm:text-xs">
              <Icon name="Warning" size={13} />
              <span className="whitespace-nowrap">승인 대기 {pendingSellers}건</span>
            </Link>
          )}
        </div>
      </div>

      {/* 연동 준비 중 안내 (2026-11-27) — 키·연동이 없는 기능이 있으면 설정할 곳으로 */}
      {notReadyIntegrations.length > 0 && (
        <Link
          href="/admin/integrations"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-800 hover:bg-amber-100"
          data-testid="admin-integration-banner"
        >
          <span className="min-w-0">
            <b>연동 준비 중 {notReadyIntegrations.length}개</b> · {notReadyIntegrations.slice(0, 3).map((i) => i.name).join(", ")}
            {notReadyIntegrations.length > 3 ? " 등" : ""} — 손님·셀러에게는 &lsquo;준비 중&rsquo; 안내가 보여요
          </span>
          <span className="flex-shrink-0 font-semibold">설정하기 →</span>
        </Link>
      )}

      {/* Today Overview */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="summary-accent rounded-xl p-3 sm:p-4">
          <p className="text-xs font-medium mb-1">오늘 주문</p>
          <p className="text-xl sm:text-2xl font-bold">{todayOrders}</p>
          <p className="text-xs mt-1">전체 {totalOrders.toLocaleString("ko-KR")}건</p>
        </div>
        <div className="summary-accent rounded-xl p-3 sm:p-4">
          <p className="text-xs font-medium mb-1">총 매출</p>
          <p className="text-[13px] sm:text-xl font-bold leading-tight break-all">{formatPrice(revenue)}</p>
          <p className="text-xs mt-1">누적 매출액</p>
        </div>
        <div className="bg-gray-900 rounded-xl p-3 sm:p-4 text-white">
          <p className="text-gray-300 text-[9px] sm:text-[10px] font-medium mb-1">오늘 가입</p>
          <p className="text-xl sm:text-2xl font-bold">{todayUsers}</p>
          <p className="text-gray-400 text-[9px] sm:text-[10px] mt-1">전체 {userCount}명</p>
        </div>
      </div>

      {/* Today & Week Revenue/Orders */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <div className="bg-white border border-brand-100 rounded-xl p-3 sm:p-4">
          <p className="text-gray-400 text-[9px] sm:text-[10px] font-medium mb-1">오늘 매출</p>
          <p className="text-[13px] sm:text-base font-bold text-gray-900 leading-tight break-all">{formatPrice(todayRevenue)}</p>
          <p className="text-gray-300 text-[9px] sm:text-[10px] mt-1">결제 완료 · {orderBreakdownText(todayProductOrders, cardStats.today.count)}</p>
        </div>
        <div className="bg-white border border-brand-100 rounded-xl p-3 sm:p-4">
          <p className="text-gray-400 text-[9px] sm:text-[10px] font-medium mb-1">결제 대기 주문서</p>
          <p className="text-xl sm:text-2xl font-bold text-amber-500">{todayPendingCardOrders}</p>
          <p className="text-gray-300 text-[9px] sm:text-[10px] mt-1">오늘 작성 · 카드 결제 전</p>
        </div>
        <div className="bg-white border border-indigo-100 rounded-xl p-3 sm:p-4">
          <p className="text-gray-400 text-[9px] sm:text-[10px] font-medium mb-1">이번 주 매출</p>
          <p className="text-[13px] sm:text-base font-bold text-gray-900 leading-tight break-all">{formatPrice(weekRevenue)}</p>
          <p className="text-gray-300 text-[9px] sm:text-[10px] mt-1">결제 완료 기준</p>
        </div>
        <div className="bg-white border border-indigo-100 rounded-xl p-3 sm:p-4">
          <p className="text-gray-400 text-[9px] sm:text-[10px] font-medium mb-1">이번 주 주문</p>
          <p className="text-xl sm:text-2xl font-bold text-indigo-500">{weekOrders}</p>
          <p className="text-gray-300 text-[9px] sm:text-[10px] mt-1">월~오늘 · {orderBreakdownText(weekProductOrders, cardStats.week.count)}</p>
        </div>
      </div>

      {/* 핵심 지표 8개 카드 (2026-12-06) — 오늘·이번 주 카드 아래. 계산이 오래 걸려도 대시보드는 먼저 보이게 따로 불러온다 */}
      <Suspense fallback={<div className="h-56 animate-pulse rounded-xl border border-gray-100 bg-white" aria-label="핵심 지표 계산 중" />}>
        <AdminKpiSection />
      </Suspense>

      {/* 날짜별 매출 캘린더 — 계좌입금 주문서 제외, 간편계좌 등 K 라이브 박스 결제망 결제는 모두 포함 */}
      <SalesCalendar endpoint="/api/admin/sales/daily" sellers={calendarSellers} />

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        {[
          { label: "라이브 셀러", value: sellerCount, icon: "Store", href: "/admin/sellers", color: "text-blue-500" },
          { label: "브랜드", value: brandCount, icon: "Official", color: "text-purple-500" },
          { label: "상품", value: `${activeProductCount}/${productCount}`, icon: "Package", href: "/admin/products", color: "text-orange-500", sub: "활성/전체" },
          { label: "처리 대기", value: pendingOrders, icon: "Cart", href: "/admin/orders", color: "text-amber-500" },
          { label: "총 주문", value: totalOrders, icon: "OrderManagement", href: "/admin/orders", color: "text-indigo-500", sub: "결제 완료" },
          { label: "전체 회원", value: userCount, icon: "Users", href: "/admin/users", color: "text-teal-500" },
        ].map((kpi) => {
          const Card = kpi.href ? Link : 'div';
          return (
            <Card key={kpi.label} href={kpi.href || "#"} className="bg-white rounded-xl p-3 sm:p-4 border border-gray-100 hover:border-gray-200 hover:shadow-sm transition-all group">
              <div className="flex items-center justify-between mb-2">
                <Icon name={kpi.icon} size={18} className={kpi.color} />
                {kpi.href && <Icon name="ArrowRight" size={12} className="text-gray-200 group-hover:text-gray-400 transition-colors" />}
              </div>
              <p className="text-base sm:text-lg font-bold text-gray-900">
                {typeof kpi.value === "number" ? kpi.value.toLocaleString() : kpi.value}
              </p>
              <p className="text-[10px] text-gray-400 mt-0.5">{kpi.label}</p>
            </Card>
          );
        })}
      </div>

      {/* Two-Column: Orders + Users */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Orders */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-50">
            <h2 className="text-sm font-bold text-gray-900">최근 주문</h2>
            {/* 최근 주문은 카드 주문서 + 상품주문을 합친 목록이라, 전체보기도 둘로 나눈다 */}
            <div className="flex items-center gap-2.5 shrink-0">
              <Link href="/admin/social-orders" className="text-[11px] text-gray-400 hover:text-gray-600 whitespace-nowrap">카드 주문서 →</Link>
              <Link href="/admin/orders" className="text-[11px] text-gray-400 hover:text-gray-600 whitespace-nowrap">상품주문 →</Link>
            </div>
          </div>
          {recentList.length > 0 ? (
            <div className="divide-y divide-gray-50">
              {recentList.map((item) => {
                const st = RECENT_STATE_BADGE[item.state];
                return (
                  <Link
                    key={item.key}
                    href={recentOrderHref(item, "admin")}
                    className="flex items-center justify-between px-5 py-3 hover:bg-gray-50/50 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {item.kind === "CARD" && (
                          <span className="flex-shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-violet-50 text-violet-700">카드 주문서</span>
                        )}
                        <p className="text-[13px] font-medium text-gray-800 truncate">{item.title}</p>
                      </div>
                      <p className="text-[11px] text-gray-400 truncate">
                        {item.buyer}
                        {item.shopName && <> · <span className="text-gray-600 font-medium">{item.shopName}</span></>}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0 ml-3">
                      <p className="text-[13px] font-bold text-gray-900">{formatPrice(item.amount)}</p>
                      <span className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded-full ${st.color}`}>{st.label}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-10">
              <Icon name="Cart" size={28} className="mx-auto text-gray-200 mb-2" />
              <p className="text-xs text-gray-400">아직 주문이 없습니다.</p>
            </div>
          )}
        </div>

        {/* Recent Users */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-50">
            <h2 className="text-sm font-bold text-gray-900">최근 가입</h2>
            <Link href="/admin/users" className="text-[11px] text-gray-400 hover:text-gray-600">전체보기 →</Link>
          </div>
          <div className="divide-y divide-gray-50">
            {recentUsers.map((user) => (
              <div key={user.id} className="flex items-center justify-between px-5 py-3 hover:bg-gray-50/50 transition-colors">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
                    <SafeImage
                      src={user.avatar || pickRoleAvatar(user.id, user.role, user.gender)}
                      alt={user.name}
                      width={32}
                      height={32}
                      fallbackText={user.name.charAt(0)}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-gray-800 truncate">{user.name}</p>
                    <p className="text-[11px] text-gray-400 truncate">{user.email}</p>
                  </div>
                </div>
                <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${roleColors[user.role]}`}>
                  {roleLabels[user.role]}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Reviews */}
      {recentReviews.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-50">
            <h2 className="text-sm font-bold text-gray-900">최근 리뷰</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {recentReviews.map((review) => (
              <div key={review.id} className="px-5 py-3 hover:bg-gray-50/50 transition-colors">
                <div className="flex items-center gap-2 mb-1">
                  <div className="flex gap-0.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Icon name="Star" key={i} size={10} className={i < review.rating ? "fill-amber-400 text-amber-400" : "text-gray-200"} />
                    ))}
                  </div>
                  <span className="text-[11px] font-medium text-gray-600">{review.user.name}</span>
                  <span className="text-[10px] text-gray-300">·</span>
                  <span className="text-[10px] text-gray-400 truncate">{review.product.name}</span>
                </div>
                <p className="text-[12px] text-gray-600 line-clamp-1">{review.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Seed Data Button */}
      {orderCount === 0 && process.env.NODE_ENV !== "production" && (
        <div className="bg-brand-50 border border-brand-200 rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-brand-800">더미 데이터 없음</p>
            <p className="text-xs text-brand-600 mt-0.5">주문/정산 테스트 데이터를 생성하세요</p>
          </div>
          <SeedDataButton />
        </div>
      )}

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-bold text-gray-900 mb-3">빠른 관리</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {[
            { href: "/admin/users", label: "회원 관리", icon: "Users", desc: "회원 목록 & 권한" },
            { href: "/admin/seller-approvals", label: "셀러 가입 승인", icon: "Certified", desc: "신청 검토와 처리 이력" },
            { href: "/admin/products", label: "상품 관리", icon: "Package", desc: "상품 등록 & 관리" },
            { href: "/admin/orders", label: "주문 관리", icon: "OrderManagement", desc: "주문 처리" },
            { href: "/admin/settlements", label: "정산", icon: "Settlement", desc: "라이브 셀러 정산" },
            { href: "/admin/banners", label: "배너", icon: "Notice", desc: "메인 배너" },
            { href: "/", label: "사이트 보기", icon: "Eye", desc: "메인 페이지" },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-2.5 sm:gap-3 p-3 sm:p-3.5 bg-white rounded-xl border border-gray-100 hover:border-gray-200 hover:shadow-sm transition-all group"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-gray-50 group-hover:bg-gray-100 flex items-center justify-center transition-colors">
                <Icon name={item.icon} size={15} className="text-gray-500" />
              </div>
              <div className="min-w-0">
                 <p className="text-[13px] font-semibold text-gray-800 group-hover:text-gray-900 truncate">{item.label}</p>
                <p className="text-[10px] text-gray-400 mt-0.5">{item.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
