import "@/components/admin/hq-admin-theme.css";
import "@/components/hq/official-brand.css";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { inquiryInbox } from "@/lib/inquiryInbox";
import { pendingSellerTotal } from "@/lib/sellerReviews";
import { pendingAgencyApplicationCount } from "@/lib/agencyAccount";
import { pendingPartnerCount, partnerApprovalState } from "@/lib/partnerSignup";
import PartnerPendingGate from "@/components/middle/PartnerPendingGate";
import ChannelModeBanner from "@/components/live/ChannelModeBanner";
import { groupSellerRoutes as groupRoutes } from "@/lib/klivebox/groupRoutes";
import DashboardShell from "@/components/shared/DashboardShell";
import { AGENCY_LABEL, AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, CREW_LABEL, HIDE_MAIN_DISTRIBUTOR, MALL_NAME, PARTNER_ENABLED, SELLER_NO_APPROVAL, SELLER_UNIFIED } from "@/lib/accountLabels";
import { getMallAccount } from "@/lib/mall/accounts";
import { getFeatureFlags } from "@/lib/settings";
import { pickRoleAvatar, shouldUseAvatar, preferredProfileImage } from "@/lib/defaults";
import type { FeatureFlags } from "@/lib/featureFlags";
import { cookies, headers } from "next/headers";
import { MALL_CTX_COOKIE } from "@/lib/mallContext";
import { MALL_LOGIN_LIMITED } from "@/lib/mall/loginScope";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let session;
  try {
    session = await auth();
  } catch (e) {
    console.error("Dashboard auth error:", e);
    redirect("/auth/login?tab=business");
  }
  
  if (!session?.user) redirect("/auth/login?tab=business");

  // Google OTP 인증 없이 발급된 최고관리자 세션은 재로그인 요구
  if ((session.user as any).mfaRequired) redirect("/auth/login?tab=business&error=MfaRequired");

  const role = (session.user as any).role || "BUYER";

  // Buyer는 대시보드 접근 불가
  const isGroupSeller = role === "GROUP_SELLER";
  const dashPath = headers().get("x-klb-pathname") || "";
  if (isGroupSeller && !Object.values(groupRoutes).includes(dashPath)) redirect(groupRoutes.home);
  if (role === "BUYER") redirect("/");
  // K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 계정을 쓰지 않는다(2026-11-23)
  if (role === "BRAND_ADMIN" && !BRAND_ACCOUNTS_ENABLED) redirect("/");
  // K 라이브 박스는 총판·파트너(중간관리자) 계정을 쓰지 않는다(2026-11-25, 에이전시로 대체) — K 라이브 박스는 그대로
  // 2026-11-26 파트너는 다시 사용(PARTNER_ENABLED), 총판만 막는다
  if (HIDE_MAIN_DISTRIBUTOR && (role === "NODE" || (role === "MIDDLE_ADMIN" && !PARTNER_ENABLED))) redirect("/");

  const navItems: Record<string, { href: string; iconName: string; label: string; group?: string; badge?: number; linkHref?: string }[]> = {
    SUPER_ADMIN: [
      { href: "/admin", iconName: "Dashboard", label: "대시보드", group: "현황" },
      { href: "/admin/kpi", iconName: "Ranking", label: "핵심 지표", group: "현황" },
      { href: "/admin/stats", iconName: "Chart", label: "방문 통계", group: "현황" },

      { href: "/admin/users", iconName: "Users", label: "회원 관리", group: "회원·소속" },
      { href: "/admin/group-members", iconName: "Users", label: "공동구매 몰 회원", group: "회원·소속" },
      { href: "/admin/seller-approvals", iconName: "Certified", label: "셀러 가입 승인", group: "회원·소속" },
      { href: "/admin/sellers", iconName: "Store", label: "셀러 관리", group: "회원·소속" },
      { href: "/admin/accounts", iconName: "Certified", label: AGENCY_MODE ? `셀러·${AGENCY_LABEL} 관리` : "가입 승인·소속 구조", group: "회원·소속" },
      { href: "/admin/middle-admins", iconName: "Settings", label: "파트너 회원관리", group: "회원·소속" },
      { href: "/admin/brands", iconName: "Official", label: `${BRAND_LABEL} 관리`, group: "회원·소속" },
      { href: "/admin/nodes", iconName: "Users", label: "총판 계정 관리", group: "회원·소속" },

      { href: "/admin/products", iconName: "Package", label: "상품 관리", group: "상품·주문·배송" },
      { href: "/admin/categories", iconName: "Category", label: "카테고리 관리", group: "상품·주문·배송" },
      { href: "/admin/package-products", iconName: "Package", label: "패키지 상품 승인", group: "상품·주문·배송" },
      { href: "/admin/orders", iconName: "OrderManagement", label: "주문 관리", group: "상품·주문·배송" },
      { href: "/admin/social-orders", iconName: "File", label: "주문서 관리", group: "상품·주문·배송" },
      { href: "/admin/package-purchase-orders", iconName: "OrderManagement", label: "패키지 발주서", group: "상품·주문·배송" },
      { href: "/admin/shipping", iconName: "Shipping", label: "송장관리", group: "상품·주문·배송" },
      ...(PARTNER_ENABLED ? [{ href: "/admin/bulk-ship", iconName: "Shipping", label: "파트너 발주", group: "상품·주문·배송" }] : []),

      ...(PARTNER_ENABLED ? [{ href: "/admin/settle-rules", iconName: "Settlement", label: "정산 확정일", group: "정산·출금" }] : []),
      { href: "/admin/settlements", iconName: "Settlement", label: "정산 관리", group: "정산·출금" },
      { href: "/admin/middle-settlements", iconName: "Settlement", label: "파트너 정산", group: "정산·출금" },
      { href: "/admin/brand-settlements", iconName: "Warehouse", label: `${BRAND_LABEL} 정산`, group: "정산·출금" },
      { href: "/admin/node-settlements", iconName: "Bandwidth", label: "총판 정산", group: "정산·출금" },
      ...(PARTNER_ENABLED ? [{ href: "/admin/payout-requests", iconName: "Wallet", label: "파트너·에이전시 출금 요청", group: "정산·출금" }] : []),
      { href: "/admin/deposit-transfer", iconName: "Wallet", label: "수동이체(지급대행 확인)", group: "정산·출금" },
      { href: "/admin/manual-settlement", iconName: "Edit", label: "수기 정산", group: "정산·출금" },

      { href: "/admin/fees", iconName: "Discount", label: "수수료 설정", group: "수수료·세무" },
      { href: "/admin/seller-rates", iconName: "Discount", label: "멘티추천커미션·기타 할인율 설정", group: "수수료·세무" },
      { href: "/admin/revenue", iconName: "Ranking", label: "관리자 수익", group: "수수료·세무" },
      { href: "/admin/tax", iconName: "Receipt", label: "세무 관리", group: "수수료·세무" },

      { href: "/admin/room-effects", iconName: "Live", label: "방송실 효과 관리", group: "라이브·방송" },
      { href: "/admin/live-costs", iconName: "Live", label: "자체 송출 포인트·비용", group: "라이브·방송" },
      { href: "/admin/games", iconName: "Play", label: "게임 관리", group: "라이브·방송" },

      { href: "/admin/mall", iconName: "Store", label: `${MALL_NAME} 관리`, group: MALL_NAME },
      { href: "/admin/mall?tab=appearance", iconName: "Palette", label: "브랜드몰 화면 디자인", group: MALL_NAME },
      { href: "/admin/mall?tab=orders", iconName: "OrderManagement_icon", label: `${MALL_NAME} 주문 관리`, group: MALL_NAME },
      { href: "/admin/shortform", iconName: "ProductVideo", label: "숏폼 관리", group: MALL_NAME },

      { href: "/admin/banners", iconName: "Globe", label: "사이트 관리", group: "사이트·콘텐츠" },
      { href: "/admin/popups", iconName: "ImageStack_icon", label: "팝업 관리", group: "사이트·콘텐츠" },
      { href: "/admin/contents", iconName: "Star", label: "콘텐츠 관리", group: "사이트·콘텐츠" },

      { href: "/admin/inquiries", iconName: "Comment", label: "문의 관리", group: "고객지원·알림" },
      { href: "/admin/support/chatbot", iconName: "Message", label: "챗봇 관리", group: "고객지원·알림" },
      { href: "/admin/contact-settings", iconName: "CustomerService", label: "고객센터 설정", group: "고객지원·알림" },
      { href: "/admin/notices", iconName: "Notification", label: "공지사항 관리", group: "고객지원·알림" },
      { href: "/admin/alimtalk", iconName: "Notification", label: "알림톡 관리", group: "고객지원·알림" },
      { href: "/admin/mo-numbers", iconName: "Phone_icon", label: "평생번호 배정", group: "고객지원·알림" },
      { href: "/admin/channel-verifications", iconName: "Certified", label: "SNS구독 승인", group: "고객지원·알림" },

      { href: "/admin/settings", iconName: "Settings", label: "권한 설정", group: "설정" },
      { href: "/admin/integrations", iconName: "Settings", label: "연동 상태", group: "설정" },
      { href: "/admin/account", iconName: "Lock", label: "내 계정", group: "설정" },
    ],
    GROUP_SELLER: [
      { href: groupRoutes.home, iconName: "Dashboard_icon", label: "대시보드", group: "메인" },
      { href: groupRoutes.products, iconName: "ProductManagement_icon", label: "상품 관리", group: "판매 관리" },
      { href: groupRoutes.orders, iconName: "OrderManagement_icon", label: "주문 관리", group: "판매 관리" },
      { href: groupRoutes.shipping, iconName: "Shipping", label: "배송 현황", group: "판매 관리" },
      { href: groupRoutes.settlements, iconName: "Settlement_icon", label: "정산·출금", group: "판매 관리" },
      { href: groupRoutes.studio, iconName: "ShopManagement_icon", label: "공동구매 스튜디오", group: "공동구매" },
      { href: groupRoutes.share, iconName: "Discount", label: "쿠폰·추천 링크", group: "공동구매" },
      { href: groupRoutes.members, iconName: "Users", label: "회원 관리", group: "회원·고객" },
      { href: groupRoutes.inquiries, iconName: "Inquiry_icon", label: "고객 문의", group: "회원·고객" },
      { href: groupRoutes.settings, iconName: "Settings", label: "설정", group: "설정" },
    ],
    SELLER: [
      { href: "/seller", iconName: "Dashboard_icon", label: "대시보드", group: "메인" },
      // 판매 관리
      { href: "/seller/products", iconName: "ProductManagement_icon", label: "상품 관리", group: "판매 관리" },
      { href: "/seller/orders", iconName: "OrderManagement_icon", label: "주문 관리", group: "판매 관리" },
      { href: "/seller/shipping", iconName: "Shipping", label: "송장관리", group: "판매 관리" }, // 2026-12-02 택배사·3PL 송장 엑셀
      { href: "/seller/package-purchase-orders", iconName: "Package", label: "패키지 발주서", group: "판매 관리" },
      { href: "/seller/settlements", iconName: "Settlement_icon", label: "정산·출금", group: "판매 관리" },
      // 라이브·방송
      { href: "/seller/live", iconName: "Live_icon", label: "라이브 커머스", group: "라이브·방송" },
      { href: "/seller/shortform", iconName: "ProductVideo", label: "숏폼 스튜디오", group: "라이브·방송" },
      { href: "/seller/games", iconName: "Play", label: "게임 관리", group: "라이브·방송" },
      { href: "/seller/contents", iconName: "ProductContent_icon", label: "콘텐츠 관리", group: "라이브·방송" },
      // 크루·고객
      { href: "/seller/fans", iconName: "Users", label: `${CREW_LABEL} 관리`, group: `${CREW_LABEL}·고객` },
      { href: "/seller/mentees", iconName: "Users", label: "멘티셀러 관리", group: `${CREW_LABEL}·고객` },
      { href: "/seller/alimtalk", iconName: "Notification", label: "알림톡 관리", group: `${CREW_LABEL}·고객` },
      { href: "/seller/mo-number", iconName: "Phone_icon", label: "평생번호 문자주문", group: `${CREW_LABEL}·고객` },
      // SNS구독 승인은 HIDDEN_MENU_HREFS 로 숨김
      { href: "/seller/channel-verifications", iconName: "Certified", label: "SNS구독 승인", group: `${CREW_LABEL}·고객` },
      // K 브랜드몰
      { href: "/seller/mall", iconName: "Discount", label: "K 브랜드몰 관리", group: MALL_NAME },
      // 설정
      { href: "/seller/shop", iconName: "ShopManagement_icon", label: "샵 관리", group: "설정" },
      { href: "/seller/settings", iconName: "Settings", label: "설정", group: "설정" },
    ],
    MIDDLE_ADMIN: [
      { href: "/middle", iconName: "Dashboard", label: "대시보드", group: "메인" },
      // 셀러
      { href: "/middle/seller-approvals", iconName: "Certified", label: "셀러 가입 승인", group: "셀러" },
      { href: "/middle/sellers", iconName: "Store", label: "소속 셀러 관리", group: "셀러" },
      ...(PARTNER_ENABLED ? [{ href: "/middle/agencies", iconName: "Users", label: "에이전시 관리", group: "셀러" }] : []), // 2026-12-04 파트너 소속 에이전시
      ...(PARTNER_ENABLED ? [{ href: "/middle/live", iconName: "Live", label: "라이브 커머스", group: "셀러" }] : []), // 2026-12-08 파트너 채널 방송실
      { href: "/middle/brands", iconName: "Official", label: `${BRAND_LABEL} 관리`, group: "셀러" },
      // 상품
      { href: "/middle/products", iconName: "Package", label: "상품 관리", group: "상품" },
      { href: "/middle/package-products", iconName: "Package", label: "패키지 상품", group: "상품" },
      // 주문·정산
      { href: "/middle/orders", iconName: "OrderManagement", label: "주문 관리", group: "주문·정산" },
      { href: "/middle/shipping", iconName: "Shipping", label: "송장관리", group: "주문·정산" }, // 2026-12-02 택배사·3PL 송장 엑셀
      ...(PARTNER_ENABLED ? [{ href: "/middle/bulk", iconName: "Package", label: "본사 발주·입고", group: "주문·정산" }] : []), // 2026-12-04
      { href: "/middle/settlements", iconName: "Settlement", label: "마진 정산", group: "주문·정산" },
      ...(PARTNER_ENABLED ? [{ href: "/middle/split", iconName: "Discount", label: "정산 비율", group: "주문·정산" }] : []),
      ...(PARTNER_ENABLED ? [{ href: "/middle/payouts", iconName: "Wallet", label: "정산·출금", group: "주문·정산" }] : []), // 2026-12-04
      { href: "/middle/brand-settlements", iconName: "Warehouse", label: `${BRAND_LABEL} 정산`, group: "주문·정산" },
      // K 라이브 박스 파트너는 HIDDEN_MENU_HREFS 로 숨김(추후 K 브랜드몰 추가 가능)
      { href: "/middle/mall", iconName: "Users", label: "폐쇄몰 소속·수익", group: MALL_NAME },
      // 설정
      { href: "/middle/settings", iconName: "Settings", label: "설정", group: "설정" },
    ],
    NODE: [
      // 총판(구 노드, 2026-11-23): 하위 소속·승인·수수료·실적만. 예전 노드 기능(상품 최종 등록 등)은 쓰지 않는다
      { href: "/node/mall", iconName: "Dashboard", label: "총판 관리", group: "메인" },
      { href: "/node/settings", iconName: "Settings", label: "설정", group: "설정" },
    ],
    BRAND_ADMIN: [
      { href: "/brand", iconName: "Dashboard", label: "대시보드", group: "메인" },
      // 상품·셀러
      { href: "/brand/products", iconName: "Package", label: "상품 관리", group: "상품·셀러" },
      { href: "/brand/sellers", iconName: "Users", label: "라이브 셀러 관리", group: "상품·셀러" },
      // 주문·정산
      { href: "/brand/orders", iconName: "OrderManagement", label: "주문 현황", group: "주문·정산" },
      { href: "/brand/shipping", iconName: "Shipping", label: "송장관리", group: "주문·정산" }, // 2026-12-02 택배사·3PL 송장 엑셀
      { href: "/brand/package-purchase-orders", iconName: "Package", label: "패키지 발주서", group: "주문·정산" },
      { href: "/brand/settlements", iconName: "Settlement", label: "정산 내역", group: "주문·정산" },
      { href: "/brand/stats", iconName: "Chart", label: "통계", group: "주문·정산" },
      { href: "/brand/mall", iconName: "Settlement", label: `${MALL_NAME} 공급·정산`, group: "주문·정산" },
      // 콘텐츠
      { href: "/brand/contents", iconName: "Star", label: "콘텐츠 관리", group: "콘텐츠" },
      // 계정
      { href: "/brand/settings", iconName: "Settings", label: "브랜드 설정", group: "계정" },
    ],
    BUYER: [],
  };

  // 총판 정산 메뉴: 활성 총판 계정이 1개 이상일 때만 표시
  const activeNodeCount =
    role === "SUPER_ADMIN"
      ? await prisma.user.count({ where: { role: "NODE", isActive: true } })
      : 0;

  // 문의 관리 배지: 가입 상담 "신규" 건수 (DB 칸 추가 전이면 0)
  let newConsultCount = 0;
  if (role === "SUPER_ADMIN") {
    try {
      newConsultCount = await prisma.inquiry.count({ where: { status: "NEW" } });
    } catch {
      newConsultCount = 0;
    }
  }

  const [sellerReviewCount, accountPendingCount] = role === "SUPER_ADMIN"
    ? await Promise.all([pendingSellerTotal().catch(() => null), pendingAgencyApplicationCount()])
    : [null, 0];
  // 2026-11-28 K 라이브 박스: 파트너 직접 가입 신청(승인 대기) 수 — 최고관리자 '파트너 회원관리' 메뉴에 숫자로 보여 준다(대표님 결정)
  const partnerPendingCount = role === "SUPER_ADMIN" && PARTNER_ENABLED ? await pendingPartnerCount() : 0;
  // 승인 전 파트너 본인: 파트너 화면은 '승인 대기' 안내만(설정은 열림)
  const partnerPending =
    role === "MIDDLE_ADMIN" && PARTNER_ENABLED
      ? await partnerApprovalState(session.user.middleAdminId ?? null).then((st) => (st && !st.isApproved ? { companyName: st.companyName, name: st.name, appliedAt: st.createdAt.toISOString() } : null)).catch(() => null)
      : null;
  // 인플루언서(K 라이브 박스 사용 OFF)는 폐쇄몰 메뉴만 보인다 — 데이터는 그대로
  const mallAccount = role === "SELLER" || role === "BRAND_ADMIN" ? await getMallAccount(prisma, session.user.id) : null;
  // 2026-11-24 셀러 통합: 인플루언서도 셀러 메뉴를 모두 쓴다
  const influencerOnly = !SELLER_NO_APPROVAL && mallAccount?.type === "INFLUENCER" && !mallAccount.kliveboxEnabled;
  const INFLUENCER_MENUS = ["/seller/mall", "/seller/settings"];
  // 폐쇄몰로 가입한 계정(인플루언서·바이어)은 "메인으로" 대신 폐쇄몰로, 로그아웃해도 폐쇄몰에 머문다 (2026-11-23)
  // 폐쇄몰 화면에서 로그인한 계정(mall_ctx 표시)도 폐쇄몰을 벗어나지 않는다 — 로고·메인으로·로그아웃 모두 폐쇄몰로
  // 로그인한 곳 기준(2026-11-24): 몰 로그인 "1" → 폐쇄몰, 본 사이트 로그인 "0" → 본 사이트, 표시 없음 → 계정 유형으로
  const ctxValue = (await cookies()).get(MALL_CTX_COOKIE)?.value;
  // 본 사이트 전용 계정(2026-11-24): 최고관리자는 몰 로그인 화면에서 로그인할 수 없으므로 항상 본 사이트.
  // K 라이브 박스처럼 몰 로그인이 캡틴·크루만 되는 서비스는 그 밖의 계정(총판·파트너·일반 셀러)도 항상 본 사이트.
  const mainOnly =
    role === "SUPER_ADMIN" ||
    (MALL_LOGIN_LIMITED && role !== "BUYER" && !(role === "SELLER" && (SELLER_UNIFIED || mallAccount?.type === "INFLUENCER")));
  const mallCtx = !mainOnly && (ctxValue === "1" || (ctxValue !== "0" && (influencerOnly || (role === "BRAND_ADMIN" && mallAccount?.type === "BUYER"))));
  const mallHome = mallCtx ? { href: "/mall", label: `${MALL_NAME} 바로가기` } : undefined;

  let mallPendingCount = 0;
  if (role === "SUPER_ADMIN") { try { mallPendingCount = (await inquiryInbox().read()).filter(i => i.via === "MALL" && i.status === "pending").length; } catch {} }

  // 기능 토글에 따라 관련 메뉴 숨김. (href → 필요한 기능 키)
  const flags: FeatureFlags = await getFeatureFlags();
  const MENU_FEATURE_GATE: { match: (href: string) => boolean; key: keyof FeatureFlags }[] = [
    { match: (h) => h.endsWith("/live") || h.endsWith("/live-products"), key: "liveCommerce" },
    { match: (h) => h.endsWith("/contents"), key: "brix" },
    { match: (h) => h === "/admin/sellers", key: "seller" },
    { match: (h) => h === "/seller/games", key: "game" },
  ];
  // 노출 숨김 메뉴: "SNS구독 승인"(채널 구독 인증) 메뉴는 사이드바에서 감춘다.
  // (페이지/기능 자체는 유지하되 메뉴 진입만 비노출)
  const HIDDEN_MENU_HREFS = [
    "/admin/channel-verifications",
    "/seller/channel-verifications",
    // K 라이브 박스는 콘텐츠 관리를 쓰지 않는다 (2026-11-22) — 셀러·브랜드·최고관리자 모두 숨김
    "/admin/contents",
    "/seller/contents",
    "/brand/contents",
    // K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 계정을 쓰지 않는다 (2026-11-23) — 브랜드 관리·정산 메뉴 숨김(데이터는 보존)
    ...(BRAND_ACCOUNTS_ENABLED ? [] : ["/admin/brands", "/admin/brand-settlements", "/middle/brands", "/middle/brand-settlements"]),
    // 2026-11-24 K 라이브 박스: 총판·파트너 메뉴 숨김(에이전시로 대체, 데이터는 보존) — K 라이브 박스 본 사이트는 그대로
    ...(HIDE_MAIN_DISTRIBUTOR ? ["/admin/nodes", "/admin/node-settlements", ...(PARTNER_ENABLED ? [] : ["/admin/middle-admins", "/admin/middle-settlements"])] : []),
    // 수기 정산은 총판·파트너·브랜드 대상뿐이라 K 라이브 박스에서는 숨긴다(2026-11-25)
    ...(HIDE_MAIN_DISTRIBUTOR && !BRAND_ACCOUNTS_ENABLED && !PARTNER_ENABLED ? ["/admin/manual-settlement"] : []),
    // 2026-11-26 K 라이브 박스 파트너는 K 라이브 박스 라이브커머스 전용 — 몰(K 브랜드몰) 소속·수익 메뉴는 숨김(추후 K 브랜드몰 추가 가능)
    ...(HIDE_MAIN_DISTRIBUTOR && PARTNER_ENABLED ? ["/middle/mall"] : []),
    // 2026-11-28 K 라이브 박스: 셀러가 셀러를 추천하는 멘티 제도는 쓰지 않는다 — 셀러 '멘티셀러 관리'·최고관리자 '멘티추천커미션' 메뉴 숨김(데이터는 보존)
    ...(HIDE_MAIN_DISTRIBUTOR && PARTNER_ENABLED ? ["/seller/mentees", "/admin/seller-rates"] : []),
  ];
  // 몰(K 브랜드몰)에서 로그인한 셀러: 셀러 대시보드 메뉴를 왼쪽 메뉴로(2026-11-24) — 위 탭 대신
  const mallSellerMenu = mallCtx && role === "SELLER";
  const MALL_SELLER_MENUS: { href: string; iconName: string; label: string; group?: string }[] = [
    { href: "/seller/mall", iconName: "Dashboard_icon", label: "한눈에 보기", group: "메인" },
    { href: "/seller/mall/crews", iconName: "Users", label: `${CREW_LABEL} 목록`, group: `${MALL_NAME} 판매` },
    { href: "/seller/mall/sales", iconName: "OrderManagement_icon", label: `${CREW_LABEL} 판매 목록`, group: `${MALL_NAME} 판매` },
    { href: "/seller/mall/products", iconName: "Ranking", label: "잘 팔린 상품", group: `${MALL_NAME} 판매` },
    { href: "/seller/mall/settle", iconName: "Settlement_icon", label: "적립금·출금", group: `${MALL_NAME} 판매` },
    { href: "/seller/mall/codes", iconName: "Discount", label: "쿠폰·코드·초대", group: `${CREW_LABEL} 모으기` },
    { href: "/seller/mall/info", iconName: "Certified", label: "내 정보", group: "설정" },
    // 셀러 본인이 몰에서 산 주문·배송·포인트·문의 (2026-11-25)
    { href: "/mall/my?tab=orders", iconName: "Cart", label: "내 구매·문의", group: "설정" },
    { href: "/seller/settings", iconName: "Settings", label: "설정", group: "설정" },
  ];
  // 2026-12-08 K 라이브 박스: 파트너·에이전시가 채널 방송실에 들어온 세션 — 라이브 커머스·주문 메뉴만 보이고 위에 [채널로 돌아가기] 띠
  const channelBack = role === "SELLER" ? ((session.user as any).channelBack as string | null | undefined) ?? null : null;
  // 2026-12-08 2차: 방송실 1 = 채널 스튜디오(샵·방송 도구·알림톡을 채널 전체에 한 번만 설정). 나머지 방송실은 방송·주문·게임만
  const channelSlotNo = channelBack ? Number((session.user as any).channelSlotNo) || 0 : 0;
  const channelStudio = channelSlotNo === 1;
  const CHANNEL_MENUS = [
    ...(channelStudio
      ? [
          { href: "/seller/shop", iconName: "ShopManagement_icon", label: "채널 샵 관리", group: "채널 스튜디오" },
          { href: "/seller/alimtalk", iconName: "Notification", label: "알림톡 관리", group: "채널 스튜디오" },
          { href: "/seller/shortform", iconName: "ProductVideo", label: "숏폼 스튜디오", group: "채널 스튜디오" },
        ]
      : []),
    { href: "/seller/live", iconName: "Live_icon", label: channelStudio ? "라이브 커머스 · 방송 도구" : "라이브 커머스", group: channelStudio ? "채널 스튜디오" : "채널 방송실" },
    { href: "/seller/games", iconName: "Play", label: "게임 관리", group: channelStudio ? "채널 스튜디오" : "채널 방송실" },
    { href: "/seller/orders", iconName: "OrderManagement_icon", label: "주문 관리(이 방송실)", group: channelStudio ? "채널 스튜디오" : "채널 방송실" },
  ];
  let channelLabel = "";
  let channelDisplayName = "";
  // middleware 가 넣어 준 지금 주소(셀러 화면만) — 방송실 세션·개인 방송이 막힌 셀러의 화면 잠그기
  const sdPath = headers().get("x-klb-pathname") || "";
  const underPath = (p: string, list: string[]) => list.some((x) => p === x || p.startsWith(x + "/"));
  if (channelBack) {
    try {
      const { slotOf, hostName, HOST_LABEL } = await import("@/lib/liveChannel");
      const me = await prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
      const slot = await slotOf(me?.id);
      if (slot) {
        const hn = await hostName(slot.hostType, slot.hostId);
        channelLabel = `${HOST_LABEL[slot.hostType]} ${hn} · ${slot.slotNo === 1 ? "채널 스튜디오(방송실 1)" : `방송실 ${slot.slotNo}`}`;
        channelDisplayName = `${hn} · ${slot.slotNo === 1 ? "채널 스튜디오" : `방송실 ${slot.slotNo}`}`;
      }
    } catch {
      /* 띠만 못 그림 */
    }
    if (!channelLabel) channelLabel = "채널 방송실";
    if (sdPath) {
      const allowed = ["/seller/live", "/seller/orders", "/seller/games", ...(channelStudio ? ["/seller/shop", "/seller/shortform", "/seller/alimtalk"] : [])];
      if (!underPath(sdPath, allowed)) redirect(channelStudio ? "/seller/shop" : "/seller/live");
    }
  }
  // 2026-12-08 2차: 소속 파트너·에이전시가 개인 방송을 끈 셀러 — 라이브 관련 메뉴를 숨기고(샵 판매는 그대로) 그 화면으로 오면 대시보드로
  const PERSONAL_LIVE_HREFS = ["/seller/live", "/seller/shortform", "/seller/games"];
  let personalLiveBlocked = false;
  let personalLiveNotice = "";
  if (role === "SELLER" && !channelBack) {
    try {
      const { personalLiveBlock } = await import("@/lib/liveChannel");
      const me = await prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
      personalLiveNotice = (me && (await personalLiveBlock(me.id))) || "";
      personalLiveBlocked = !!personalLiveNotice;
    } catch {
      personalLiveBlocked = false;
    }
    if (personalLiveBlocked && sdPath && underPath(sdPath, PERSONAL_LIVE_HREFS)) redirect("/seller");
  }
  // 공동구매 셀러: 새 주문(결제 완료)·답변 대기 문의 수를 메뉴 옆 숫자로 보여 준다(2026-12-17 구영 님 승인)
  const groupBadges = new Map<string, number>();
  if (role === "GROUP_SELLER") {
    try {
      const me = await prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
      if (me) {
        const [paid, inquiries] = await Promise.all([
          prisma.mallOrder.count({ where: { groupSellerId: me.id, status: "PAID" } }),
          prisma.mallCsRequest.count({ where: { type: "INQUIRY", status: "RECEIVED", order: { groupSellerId: me.id } } }),
        ]);
        if (paid) groupBadges.set(groupRoutes.orders, paid);
        if (inquiries) groupBadges.set(groupRoutes.inquiries, inquiries);
      }
    } catch {}
  }
  const items = (channelBack ? CHANNEL_MENUS : mallSellerMenu ? MALL_SELLER_MENUS : navItems[role] || navItems.BUYER).map((item) =>
    // 셀러 심사와 에이전시 가입 대기를 구분해 각 담당 메뉴에 표시한다.
    item.href === "/admin/inquiries" && (newConsultCount + mallPendingCount) > 0
      ? { ...item, linkHref: mallPendingCount > 0 ? "/admin/inquiries?tab=mall" : "/admin/inquiries?tab=consult" }
      : item.href === "/admin/seller-approvals" && sellerReviewCount
        ? { ...item, badge: sellerReviewCount }
      : item.href === "/admin/accounts" && accountPendingCount > 0
        ? { ...item, badge: accountPendingCount, linkHref: "/admin/accounts?tab=agency" }
        : item.href === "/admin/middle-admins" && partnerPendingCount > 0
          ? { ...item, badge: partnerPendingCount, linkHref: "/admin/middle-admins?filter=pending" }
          : groupBadges.has(item.href)
            ? { ...item, badge: groupBadges.get(item.href), linkHref: item.href === groupRoutes.orders ? item.href + "?status=PAID" : item.href }
            : item,
  ).filter((item) => {
    if (HIDDEN_MENU_HREFS.includes(item.href)) return false;
    if (channelBack) return true;
    if (personalLiveBlocked && PERSONAL_LIVE_HREFS.includes(item.href)) return false;
    if (mallSellerMenu) return true;
    if (influencerOnly) return INFLUENCER_MENUS.includes(item.href);
    // 총판 정산: 활성 총판이 없으면 메뉴 숨김
    if (item.href === "/admin/node-settlements") return activeNodeCount > 0;
    // 라이브 상품관리: 라이브커머스가 꺼져 있으면 숨김
    if (item.href === "/admin/live-products") return flags.liveCommerce;
    if (item.href === "/admin/room-effects" || item.href === "/admin/live-costs") return flags.liveCommerce;
    const gate = MENU_FEATURE_GATE.find((g) => g.match(item.href));
    return gate ? flags[gate.key] : true;
  });

  // Fetch profile photo for seller/brand - safely
  let profileImage: string | null = null;
  let providerImage = session.user.image || null;
  let userAvatar: string | null = null;
  let userGender: string | null = null;
  // SELLER 사이드바 표시 이름: session.user.name(JWT) 대신 DB에서 직접 읽은 shopName 사용
  let sellerShopName: string | null = null;
  try {
    const dbUser = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatar: true, gender: true, image: true } });
    userAvatar = dbUser?.avatar ?? null;
    if (dbUser) providerImage = dbUser.image;
    userGender = dbUser?.gender ?? null;
    if (role === "SELLER" || isGroupSeller) {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { shopLogo: true, shopName: true } });
      if (seller?.shopLogo) profileImage = seller.shopLogo;
      if (seller?.shopName) sellerShopName = seller.shopName;
    } else if (role === "BRAND_ADMIN") {
      const brand = await prisma.brandProfile.findUnique({ where: { userId: session.user.id }, select: { brandLogo: true } });
      if (brand?.brandLogo) profileImage = brand.brandLogo;
    }
  } catch (e) {
    console.error("Profile image fetch error:", e);
    // Continue with default image
  }
  // 사이드바에 표시할 이름: SELLER는 shopName(셀러명), 그 외는 User.name
  const sidebarName = channelDisplayName || sellerShopName || session.user.name;
  // 방송실 계정의 내부용 이메일은 보이지 않게(2026-12-08 2차)
  const sidebarEmail = channelBack || String(session.user.email ?? "").endsWith("@channel.klivebox.local") ? "" : session.user.email;

  // 역할 기반 랜덤 캐릭터 아바타 (기존 프로필 이미지 우선, 없으면 역할별 캐릭터)
  // 제외 목록(lib/defaults.ts AVATAR_EXCLUSIONS)에 있는 이름은 아바타를 적용하지 않음
  const roleAvatarFallback = shouldUseAvatar(session.user.name, sellerShopName)
    ? (userAvatar || pickRoleAvatar(session.user.id, role, userGender))
    : (userAvatar || null);
  const displayImage = preferredProfileImage(profileImage, userAvatar, providerImage) || roleAvatarFallback;
  const sidebarAvatar = displayImage;

  const roleConfig: Record<string, { label: string; labelEn: string; color: string; gradient: string }> = {
    SUPER_ADMIN: { label: "최고관리자", labelEn: "Admin Console", color: "text-red-600 bg-red-50", gradient: "from-red-500 to-rose-600" },
    NODE: { label: "총판", labelEn: "Distributor Console", color: "text-teal-600 bg-teal-50", gradient: "from-teal-500 to-emerald-600" },
    MIDDLE_ADMIN: { label: "파트너", labelEn: "Partner Console", color: "text-brand-600 bg-brand-50", gradient: "from-brand-500 to-orange-600" },
    GROUP_SELLER: { label: "공동구매 셀러", labelEn: "Seller Studio", color: "text-blue-600 bg-blue-50", gradient: "from-blue-500 to-indigo-600" },
    SELLER: { label: "라이브 셀러", labelEn: "Seller Studio", color: "text-blue-600 bg-blue-50", gradient: "from-blue-500 to-indigo-600" },
    BRAND_ADMIN: { label: BRAND_LABEL, labelEn: "Brand Portal", color: "text-purple-600 bg-purple-50", gradient: "from-purple-500 to-violet-600" },
    BUYER: { label: "구매자", labelEn: "My Page", color: "text-green-600 bg-green-50", gradient: "from-green-500 to-emerald-600" },
  };
  // 인플루언서(셀러 승인 전)는 셀러 대시보드가 아니라 '인플루언서 몰 관리' 화면만 쓴다
  const rc = influencerOnly
    ? { ...roleConfig.SELLER, label: SELLER_UNIFIED ? "셀러" : "인플루언서", labelEn: SELLER_UNIFIED ? "Seller Console" : "Influencer Console" }
    : roleConfig[role] || roleConfig.BUYER;

  return (
    <div className="hq-admin-theme min-h-screen">
      <DashboardShell
        items={items}
        role={rc}
        user={{ name: sidebarName, email: sidebarEmail, avatar: sidebarAvatar }}
        home={mallHome}
      >
        {channelBack && <ChannelModeBanner label={channelLabel} />}
        {personalLiveBlocked && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-[12px] text-amber-800">
            지금은 채널 출연 전용이에요 · {personalLiveNotice} 샵 판매는 그대로 이용할 수 있어요.
          </div>
        )}
        {partnerPending ? <PartnerPendingGate info={partnerPending}>{children}</PartnerPendingGate> : children}
      </DashboardShell>
    </div>
  );
}
