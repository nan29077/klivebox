import { GetApp } from "@/components/seller/klive/Connect";
import { BrandSymbol } from "@/components/shared/BrandProvider";
import { CREW_LABEL, HIDE_MAIN_DISTRIBUTOR, PARTNER_ENABLED } from "@/lib/accountLabels";
import { Icon } from '@/components/shared/Icon';
import { redirect } from "next/navigation";
import { guardKlivebox } from "@/lib/kliveboxGuard";
import Link from "next/link";
import { Package } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { VISIBLE_ORDER_FILTER } from "@/lib/orderCleanup";
import { getSellerFanCount } from "@/lib/sellerFans";
import { getFeatureFlags } from "@/lib/settings";
import { formatPrice, fmtMonthDay } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/States";
import { getRecentOrderState } from "@/lib/statusLabels";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";
import SafeImage from "@/components/shared/SafeImage";
import ShopLinkButton from "@/components/shared/ShopLinkButton";
import HexNumBadge from "@/components/shared/HexNumBadge";
import SellerLiveCodeCard from "@/components/shared/SellerLiveCodeCard";
import SellerMenteeReferralCard from "@/components/seller/SellerMenteeReferralCard";
import SellerNoticeSection from "@/components/seller/SellerNoticeSection";
import { cardOrderNetAmount, orderNetAmount } from "@/lib/shopOrderSettlement";
import { getSellerSettlementSummary, getPlatformFees } from "@/lib/settlement";
import { productToRecent, cardToRecent, mergeRecentOrders, recentOrderHref } from "@/lib/recentOrders";
import SalesCalendar from "@/components/shared/SalesCalendar";
import PointDebtBanner from "@/components/shared/PointDebtBanner";


export const dynamic = "force-dynamic";

export default async function SellerDashboard() {
  // 인플루언서(K 라이브 박스 사용 OFF)는 폐쇄몰 화면이 홈 (2026-11-22)
  await guardKlivebox();
    const { brandDecoration: SHOW_MARKS, referral: FEATURE_REFERRAL, liveCommerce: FEATURE_LIVE } = await getFeatureFlags();
  const session = await auth();
  if (!session) redirect("/auth/login");
  if (session.user?.role !== "SELLER") redirect("/");

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
    include: {
      liveStreams: {
        orderBy: { createdAt: "desc" }, take: 30,
        select: { status: true, shareCode: true, shareSlogan: true },
      },
      _count: {
        // orders 는 전체 주문(취소·이탈 포함)이라 주문관리와 어긋나므로 쓰지 않는다.
        // 총 주문 수는 VISIBLE_ORDER_FILTER 로 조회한 allOrders 길이를 사용.
        select: { fans: true, shopProducts: true },
      },
    },
  });

  if (!seller) redirect("/");
  // 내 라이브 코드가 연결하는 방송과 동일하게 진행 중인 방송을 우선한다.
  const linkedLive = seller.liveStreams.find(live => live.status === "LIVE")
    ?? (seller.isManualLive && seller.liveLink ? undefined : seller.liveStreams[0]);
  // 2026-12-08 2차: 소속 파트너·에이전시가 개인 방송을 꺼 둔 셀러는 라이브 바로가기 카드를 숨긴다
  const personalLiveOff = !!(await import("@/lib/liveChannel").then((m) => m.personalLiveBlock(seller.id)).catch(() => null));

  // 셀러가입 추천인코드 조회 (없으면 null, 클라이언트에서 발급 버튼 표시)
  // Prisma 클라이언트/DB에 sellerReferralCode가 아직 반영되지 않아도 대시보드가 죽지 않도록 fallback
  let sellerReferralCode: string | null = null;
  try {
    const sellerUser = await (prisma as any).user.findUnique({
      where: { id: session!.user!.id },
      select: { sellerReferralCode: true },
    });
    sellerReferralCode = sellerUser?.sellerReferralCode ?? null;
  } catch (referralError) {
    console.error("셀러 추천인코드 조회 실패 (null로 fallback):", referralError);
  }
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXTAUTH_URL || "";
  const sellerReferralLink = sellerReferralCode
    ? `${siteUrl}/auth/register?for=business&role=SELLER&sellerRef=${sellerReferralCode}`
    : null;

  // 기간 경계 (오늘/이번주(월요일 시작)/이번달) — 한국 시간 기준
  // 서버 시간대가 UTC 라서 setHours(0) 로 자르면 "오늘"이 오전 9시부터 시작되던 문제를 막는다.
  const KST = 9 * 60 * 60 * 1000;
  const nowKST = new Date(Date.now() + KST);
  const y = nowKST.getUTCFullYear(), m = nowKST.getUTCMonth(), d = nowKST.getUTCDate();
  const todayStart = new Date(Date.UTC(y, m, d) - KST);
  const weekStart = new Date(Date.UTC(y, m, d - ((nowKST.getUTCDay() + 6) % 7)) - KST); // 월요일 시작
  const monthStart = new Date(Date.UTC(y, m, 1) - KST);

  const notices = await prisma.notice.findMany({
    where: { isActive: true },
    orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
    take: 10,
  });

  const [allOrders, recentOrders, recentReviews, topProducts, pendingOrders] = await Promise.all([
    // 주문 수/매출 집계용 (실데이터 기반)
    // 주문관리 목록과 동일한 VISIBLE_ORDER_FILTER 를 써야 두 화면의 건수가 어긋나지 않는다.
    // (미결제 PENDING·결제 흔적 없는 CANCELLED 는 주문관리에서 보이지 않으므로 여기서도 제외)
    prisma.order.findMany({
      where: { ...VISIBLE_ORDER_FILTER, sellerId: seller.id },
      select: { createdAt: true, paidAt: true, finalAmount: true, partialCancelAmount: true, paymentStatus: true, status: true },
    }),
    prisma.order.findMany({
      where: { ...VISIBLE_ORDER_FILTER, sellerId: seller.id },
      include: { user: { select: { name: true } }, items: { select: { productName: true } } },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.review.findMany({
      where: { product: { sellerProducts: { some: { sellerId: seller.id } } } },
      include: { user: { select: { name: true } }, product: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.sellerShopProduct.findMany({
      where: { sellerId: seller.id, isActive: true },
      include: { product: { select: { name: true, thumbnail: true, basePrice: true, soldCount: true } } },
      orderBy: { product: { soldCount: "desc" } },
      take: 5,
    }),
    // "처리대기" = 셀러가 실제로 처리해야 할 주문(결제완료·확인됨 = 발송 전).
    // 이전에는 status:"PENDING"(미결제 이탈 주문)을 셌는데, 그 주문은 주문관리 목록에
    // 아예 노출되지 않아 셀러가 대시보드 숫자를 보고도 찾아갈 수 없었다.
    prisma.order.count({
      // 배송을 시작했거나 끝낸 주문(배송 상태가 발송·배송 중·배송 완료·취소)은 처리할 게 없으므로 뺀다.
      where: {
        ...VISIBLE_ORDER_FILTER,
        sellerId: seller.id,
        status: { in: ["PAID", "CONFIRMED"] },
        AND: [{ OR: [{ deliveryStatus: null }, { deliveryStatus: { in: ["PAYMENT_COMPLETED", "PREPARING"] } }] }],
      },
    }),
  ]);

  // 팬 수는 totalFans(시드 더미값 섞인 비정규화 컬럼) 대신 관계 테이블에서 실집계한다.
  const fanCount = await getSellerFanCount(seller.id, FEATURE_REFERRAL);

  // 카드결제 주문서(SocialOrder) — 매출 집계 합산용 (취소 확정 제외)
  // Prisma 5 + MySQL: top-level OR 를 다른 필드 조건과 섞으면 예외가 발생하는 케이스가 있어
  // AND 배열 안에 OR 를 감싸는 방식(pending/route.ts 와 동일 패턴)으로 구조화한다.
  // { NOT: { cancelStatus: "COMPLETED" } } 는 OR 원소가 SocialOrderWhereInput 이어야 하므로
  // 필드 필터({ cancelStatus: { not: "COMPLETED" } }) 대신 NOT 연산자를 사용한다.
  const cardOrders = await prisma.socialOrder.findMany({
    where: {
      sellerId: seller.id,
      paymentStatus: "PAID",
      orderType: "CARD",
      // cancelStatus가 NULL(미취소)이거나 COMPLETED가 아닌 경우 포함
      // MySQL에서 NULL != 'COMPLETED'는 NULL(false)이므로 OR IS NULL 명시 필요
      // top-level OR 대신 AND 안에 래핑하여 Prisma 쿼리 빌더 충돌 방지
      AND: [
        {
          OR: [
            { cancelStatus: null },
            { NOT: { cancelStatus: "COMPLETED" } },
          ],
        },
      ],
    },
    select: { amount: true, partialCancelledAmount: true, paidAt: true, createdAt: true },
  }).catch((e) => {
    console.error("[seller/dashboard] cardOrders 조회 오류:", (e as Error)?.message ?? String(e));
    return [];
  });

  // 주문 수(생성 기준) & 매출(결제완료 기준) 기간별 집계
  const isPaid = (o: { paymentStatus: string; status: string }) =>
    o.paymentStatus === "COMPLETED" && o.status !== "CANCELLED" && o.status !== "REFUNDED";
  const inPeriod = (d: Date, start: Date) => d >= start;
  let todayOrders = 0, weekOrders = 0, monthOrders = 0;
  let todaySales = 0, weekSales = 0, monthSales = 0, revenue = 0;
  for (const o of allOrders) {
    if (inPeriod(o.createdAt, todayStart)) todayOrders++;
    if (inPeriod(o.createdAt, weekStart)) weekOrders++;
    if (inPeriod(o.createdAt, monthStart)) monthOrders++;
    if (isPaid(o)) {
      // 부분취소 누적액 차감 — 셀러 정산 화면과 같은 기준
      const amt = orderNetAmount(o);
      const sale = o.paidAt ?? o.createdAt;
      revenue += amt;
      if (inPeriod(sale, todayStart)) todaySales += amt;
      if (inPeriod(sale, weekStart)) weekSales += amt;
      if (inPeriod(sale, monthStart)) monthSales += amt;
    }
  }
  // 카드결제 주문서 — 매출과 주문 수에 함께 넣는다 (결제 완료 건, 결제 시각 기준).
  // 계좌입금 주문서는 셀러 통장으로 바로 들어가는 돈이라 넣지 않는다.
  let cardPaidCount = 0;
  for (const so of cardOrders) {
    // 부분취소 누적액 차감 — 셀러 정산 화면과 같은 기준
    const amt = cardOrderNetAmount(so);
    if (amt <= 0) continue;
    const sale = so.paidAt ?? so.createdAt ?? new Date();
    revenue += amt;
    cardPaidCount++;
    if (inPeriod(sale, todayStart)) { todaySales += amt; todayOrders++; }
    if (inPeriod(sale, weekStart)) { weekSales += amt; weekOrders++; }
    if (inPeriod(sale, monthStart)) { monthSales += amt; monthOrders++; }
  }
  const totalOrderCount = allOrders.length + cardPaidCount;

  // "오늘 할 일" — 출금 가능 금액은 정산·출금 화면과 같은 함수(getSellerSettlementSummary)의
  // withdrawableAmount 를 그대로 쓴다. 새로 계산하지 않으며, 조회 실패 시 금액 없이 링크만 보여준다.
  let withdrawableAmount: number | null = null;
  // 오늘 정산일·낮 12시 전 금액 (12시에 출금 가능으로 넘어감) — 정산 화면과 같은 계산
  let todayReleaseAmount = 0;
  // 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 출연 수수료(정산 예정+확정, 취소 진행 중 제외)
  let appearanceTotal = 0;
  try {
    const fees = await getPlatformFees();
    const summary = await getSellerSettlementSummary(seller.id, fees);
    withdrawableAmount = summary.withdrawableAmount;
    todayReleaseAmount = Math.max(0, (summary.releasePendingTotal ?? 0) - summary.carryOverDeficit);
    appearanceTotal = summary.appearanceTotal ?? 0;
  } catch (e) {
    console.error("[seller/dashboard] 출금 가능 금액 조회 실패:", (e as Error)?.message ?? String(e));
  }

  // 최근 주문 — 결제된 상품주문 + 결제된 카드결제 주문서 (결제 후 취소 포함, 미결제 제외)
  const recentCardRows = await prisma.socialOrder.findMany({
    where: { sellerId: seller.id, orderType: "CARD", paidAt: { not: null }, paymentStatus: { in: ["PAID", "REFUNDED"] } },
    select: {
      id: true, title: true, name: true, snsNickname: true, amount: true, paymentAmount: true,
      partialCancelledAmount: true, paymentStatus: true, cancelStatus: true, orderType: true,
      paidAt: true, createdAt: true, productNameText: true,
    },
    orderBy: { paidAt: "desc" },
    take: 6,
  }).catch(() => []);
  const recentList = mergeRecentOrders([
    recentOrders.map((o) => {
      const it = productToRecent({ ...o, buyerName: o.user?.name || o.shippingName });
      if (!it) return null;
      const first = o.items[0]?.productName || "주문 상품";
      return { ...it, detail: o.items.length > 1 ? `${first} 외 ${o.items.length - 1}건` : first };
    }),
    recentCardRows.map((r) => cardToRecent(r)),
  ], 6);


  return (
    <div className="animate-fade-in space-y-6">
      {/* 자체 송출 미납 빨간 안내(2026-12-19) */}
      <PointDebtBanner liveHref="/seller/live" />
      {/* Header */}
      {/* 날짜는 한국 시간 기준(서버 UTC 라도 자정~오전 9시에 전날로 보이지 않게) */}
      <PageHeader
        className="mb-0"
        title="대시보드"
        actions={FEATURE_LIVE && !personalLiveOff && !session.user.impersonating && !session.user.channelSlotNo && seller.isApproved ? <GetApp /> : null}
        description={`${seller.shopName} · ${fmtMonthDay(new Date())} (${"일월화수목금토"[nowKST.getUTCDay()]})`}
        titleAddon={SHOW_MARKS ? <BrandSymbol alt="" width={48} height={48}
          className="w-11 h-11 object-contain opacity-70 pointer-events-none select-none hidden sm:block" aria-hidden="true" /> : undefined}
      />

      {/* 공지사항 */}
      <SellerNoticeSection
        notices={notices.map((n) => ({
          ...n,
          title: n.title,
          content: n.content,
          createdAt: n.createdAt.toISOString(),
        }))}
      />

      {/* 오늘 할 일 — 바로 처리해야 할 것으로 이동 */}
      <div>
        <h2 className="text-xs font-bold text-gray-500 mb-2">오늘 할 일</h2>
        <div className={`grid grid-cols-1 gap-2 sm:gap-3 ${FEATURE_LIVE ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          <Link
            href="/seller/orders"
            className={`flex items-center justify-between gap-3 rounded-xl p-3.5 sm:p-4 border transition-all hover:shadow-sm ${
              pendingOrders > 0 ? "bg-brand-50 border-brand-200 hover:border-brand-300" : "bg-white border-gray-100 hover:border-gray-200"
            }`}
          >
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-medium text-gray-500">처리 대기 주문</p>
              {pendingOrders > 0 ? (
                <p className="text-lg sm:text-xl font-bold text-gray-900">{pendingOrders.toLocaleString()}건</p>
              ) : (
                <p className="text-sm font-semibold text-gray-500 mt-0.5">처리할 주문이 없어요</p>
              )}
            </div>
            <span className="text-[12px] font-semibold text-gray-600 whitespace-nowrap">주문 관리 →</span>
          </Link>
          <Link
            href="/seller/settlements"
            className="flex items-center justify-between gap-3 rounded-xl p-3.5 sm:p-4 bg-white border border-gray-100 hover:border-gray-200 hover:shadow-sm transition-all"
          >
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-medium text-gray-500">출금 가능 금액</p>
              {withdrawableAmount !== null ? (
                <>
                  <p className="text-lg sm:text-xl font-bold text-gray-900 break-all">{formatPrice(withdrawableAmount)}</p>
                  {todayReleaseAmount > 0 && (
                    <p className="text-[11px] text-brand-700 mt-0.5">+{formatPrice(todayReleaseAmount)} · 낮 12시 이후 출금 가능</p>
                  )}
                  {appearanceTotal > 0 && (
                    <p className="text-[11px] text-indigo-700 mt-0.5" data-testid="seller-dash-appearance">파트너·에이전시 채널 출연 수수료 {formatPrice(appearanceTotal)} (정산·출금에 포함)</p>
                  )}
                </>
              ) : (
                <p className="text-sm font-semibold text-gray-500 mt-0.5">정산·출금 내역 확인</p>
              )}
            </div>
            <span className="text-[12px] font-semibold text-gray-600 whitespace-nowrap">정산·출금 →</span>
          </Link>
          {FEATURE_LIVE && !personalLiveOff && (
            <Link
              href="/seller/live"
              className="flex items-center justify-between gap-3 rounded-xl p-3.5 sm:p-4 bg-white border border-gray-100 hover:border-gray-200 hover:shadow-sm transition-all"
            >
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-medium text-gray-500">라이브 방송</p>
                <p className="text-sm font-semibold text-gray-800 mt-0.5">라이브 시작·관리</p>
              </div>
              <span className="text-[12px] font-semibold text-gray-600 whitespace-nowrap">라이브 커머스 →</span>
            </Link>
          )}
        </div>
      </div>

      {/* My Shop URL */}
      <div className="bg-gradient-to-r from-gray-50 to-white rounded-xl border border-gray-100 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 min-[460px]:flex-row min-[460px]:items-center min-[460px]:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-gray-500 mb-1">내 샵 주소</p>
            <p className="text-xs text-gray-700 font-mono truncate">/shop/{seller.slug}</p>
          </div>
          <ShopLinkButton slug={seller.slug} className="max-[459px]:[&>button]:flex-1" />
        </div>
      </div>

      {!seller.isApproved && (
        <div className="p-3.5 bg-brand-50 border border-brand-100 rounded-xl text-xs text-brand-700 flex items-center gap-2">
          <Icon name="Clock" size={14} />
          라이브 셀러 승인 대기 중입니다. 관리자 승인 후 샵이 공개됩니다.
        </div>
      )}

      {/* 주문 수 (오늘 / 이번주 / 이번달) */}
      <div>
        <h2 className="text-xs font-bold text-gray-400 mb-2 uppercase tracking-wider">주문 수</h2>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="summary-accent min-w-0 rounded-xl p-3 sm:p-4">
            <p className="mb-1 text-xs font-semibold">오늘</p>
            <p className="break-all text-xl font-bold sm:text-2xl">{todayOrders.toLocaleString("ko-KR")}</p>
            <p className="mt-1 break-keep text-xs font-medium">처리 대기 <span className="inline-block">{pendingOrders.toLocaleString("ko-KR")}건</span></p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-3 sm:p-4">
            <p className="text-gray-500 text-[11px] font-medium mb-1">이번주</p>
            <p className="text-xl sm:text-2xl font-bold text-gray-900">{weekOrders}</p>
            <p className="text-gray-400 text-[11px] mt-1">건</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-3 sm:p-4">
            <p className="text-gray-500 text-[11px] font-medium mb-1">이번달</p>
            <p className="text-xl sm:text-2xl font-bold text-gray-900">{monthOrders}</p>
            <p className="text-gray-400 text-[11px] mt-1">건</p>
          </div>
        </div>
      </div>

      {/* 매출 (오늘 / 이번주 / 이번달 / 누적) */}
      <div>
        <h2 className="text-xs font-bold text-gray-400 mb-2 uppercase tracking-wider">매출</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {[
            { label: "오늘", value: todaySales },
            { label: "이번주", value: weekSales },
            { label: "이번달", value: monthSales },
            { label: "총 누적", value: revenue, accent: true },
          ].map((s) => (
            <div key={s.label} className={`min-w-0 rounded-xl p-3 sm:p-4 ${s.accent ? "summary-accent" : "border border-gray-100 bg-white text-gray-900"}`}>
              <p className={`mb-1 text-xs font-semibold ${s.accent ? "" : "text-gray-600"}`}>{s.label}</p>
              <p className="break-all text-sm font-bold leading-tight sm:text-base">{formatPrice(s.value)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 날짜별 매출 캘린더 — 계좌입금 주문서 제외, 간편계좌 등 K 라이브 박스 결제망 결제는 모두 포함 */}
      <SalesCalendar endpoint="/api/seller/sales/daily" />

      {/* KPI Grid */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {[
          { label: "내 상품", value: seller._count.shopProducts, icon: "ProductManagement_icon", color: "text-blue-500" },
          { label: `${CREW_LABEL} 수`, value: fanCount, icon: "Users_icon", color: "text-pink-500" },
          // 주문관리 헤더의 "총 N건"과 같은 모집단(VISIBLE_ORDER_FILTER)을 쓴다.
          // + 결제된 카드결제 주문서 (계좌입금 주문서 제외)
          { label: "총 주문", value: totalOrderCount, icon: "OrderManagement_icon", color: "text-orange-500" },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white rounded-xl p-3 sm:p-4 border border-gray-100">
            <Icon name={kpi.icon} size={16} className={`${kpi.color} mb-1.5 sm:mb-2`} />
            <p className="text-base sm:text-lg font-bold text-gray-900">{typeof kpi.value === "number" ? kpi.value.toLocaleString() : kpi.value}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{kpi.label}</p>
          </div>
        ))}
      </div>

      {/* 내 라이브 코드 + 공유 */}
      <SellerLiveCodeCard code={seller.slug} shopName={seller.shopName} linkedLive={linkedLive} />

      {/* 최근 주문 */}
      <div>
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-50">
            <h2 className="text-sm font-bold text-gray-900">최근 주문</h2>
            {/* 최근 주문은 카드 주문서 + 상품주문을 합친 목록이라, 전체보기도 해당 탭으로 나눈다 */}
            <div className="flex items-center gap-2.5 shrink-0">
              <Link href="/seller/orders?tab=card" className="text-[11px] text-gray-400 hover:text-gray-600 whitespace-nowrap">카드 주문서 →</Link>
              <Link href="/seller/orders" className="text-[11px] text-gray-400 hover:text-gray-600 whitespace-nowrap">상품주문 →</Link>
            </div>
          </div>
          {recentList.length > 0 ? (
            <div className="divide-y divide-gray-50">
              {recentList.map((item) => {
                return (
                  <Link key={item.key} href={recentOrderHref(item, "seller")} className="flex items-center justify-between px-5 py-3 hover:bg-gray-50/50 transition-colors">
                    <div className="min-w-0 flex-1 pr-2">
                      {/* 상품명(주문서 이름) + 고객명 강조, 주문번호는 작게 */}
                      <p className="text-[14px] font-bold text-gray-900 truncate">{item.kind === "CARD" ? item.title : item.detail}</p>
                      <p className="text-[12px] font-semibold text-gray-700 truncate">{item.buyer}</p>
                      <p className="text-[11px] text-gray-400">
                        {item.kind === "CARD" ? <span className="text-violet-500 font-medium">카드 결제 주문서</span> : <>주문 {item.title}</>}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0 ml-3">
                      <p className="text-[13px] font-bold text-gray-900">{formatPrice(item.amount)}</p>
                      <StatusBadge {...getRecentOrderState(item.state)} />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <EmptyState card={false} compact icon={<Package size={24} />} title="아직 주문이 없어요" />
          )}
        </div>
      </div>

      {/* Popular Products */}
      {topProducts.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-50">
            <h2 className="text-sm font-bold text-gray-900">인기 상품</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {topProducts.map((sp, idx) => (
              <div key={sp.id} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50/50 transition-colors">
                <HexNumBadge size={20} fontSize={10} className="flex-shrink-0">{idx + 1}</HexNumBadge>
                <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
                  <SafeImage src={sp.product.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={sp.product.name} width={40} height={40} fallbackText="No Img" className="w-full h-full object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-gray-800 truncate">{sp.product.name}</p>
                  <p className="text-[11px] text-gray-400">판매 {sp.product.soldCount}개</p>
                </div>
                <p className="text-[13px] font-bold text-gray-900">{formatPrice(Number(sp.product.basePrice))}</p>
              </div>
            ))}
          </div>
        </div>
      )}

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
                      <Icon name="Star" key={i} size={10} className={i < review.rating ? "fill-brand-400 text-brand-400" : "text-gray-200"} />
                    ))}
                  </div>
                  <span className="text-[11px] font-medium text-gray-600">{review.user.name}</span>
                  <span className="text-[11px] text-gray-400">·</span>
                  <span className="text-[11px] text-gray-400 truncate">{review.product.name}</span>
                </div>
                <p className="text-[12px] text-gray-600 line-clamp-1">{review.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 셀러가입 추천인코드 & 추천인링크 (라이브 코드 카드와 헷갈리지 않게 하단으로 이동)
          2026-11-28 K 라이브 박스: 셀러가 셀러를 추천하는 멘티 제도는 쓰지 않아 숨김 */}
      {!(HIDE_MAIN_DISTRIBUTOR && PARTNER_ENABLED) && (
        <SellerMenteeReferralCard
          referralCode={sellerReferralCode}
          referralLink={sellerReferralLink}
        />
      )}

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-bold text-gray-900 mb-3">빠른 관리</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
          {[
            { href: "/seller/products", label: "상품 관리", icon: "ProductManagement_icon", desc: "라이브 셀러 상품" },
            { href: "/seller/fans", label: `${CREW_LABEL} 관리`, icon: "Users_icon", desc: `${CREW_LABEL} 소통` },
            { href: "/seller/orders", label: "주문 관리", icon: "OrderManagement_icon", desc: "주문 처리" },
            { href: "/seller/settlements", label: "정산·출금", icon: "Settlement_icon", desc: "수익 정산" },
            { href: "/seller/live", label: "라이브 커머스", icon: "Live_icon", desc: "라이브 방송" },
            { href: `/shop/${seller.slug}`, label: "샵 바로가기", icon: "Store", desc: "내 샵 보기" },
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
                <p className="text-[11px] text-gray-400 mt-0.5">{item.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
