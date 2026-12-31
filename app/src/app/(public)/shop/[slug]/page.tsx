import { webHref } from "@/lib/webLink";
import { isShopOpen, shopPreviewer } from "@/lib/shopOpen";
import { notFound, redirect } from "next/navigation";
import { liveRoomPath } from "@/lib/live/share";
import { prisma } from "@/lib/prisma";
import { loadGeneralProducts, shopBrandFilter } from "@/lib/shopGeneralProducts";
import { viewerLivePrices } from "@/lib/live/priceServer";
import SellerShopFooter from "@/components/shared/SellerShopFooter";
import SellerShopTabs from "@/components/shared/SellerShopTabs";
import ShopShortformTab from "@/components/shortform/ShopShortformTab";
import { loadShopShortForms } from "@/lib/shortform/shop";
import SellerShopJoinCta from "@/components/shared/SellerShopJoinCta";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import ShopContextSync from "@/components/shared/ShopContextSync";
import ShopAddressPopup from "@/components/shared/ShopAddressPopup";
import ShopLoginGate from "@/components/shared/ShopLoginGate";
import ShopOrderFormButton from "@/components/shared/ShopOrderFormButton";
import { getFeatureFlags } from "@/lib/settings";
import { getSellerFanCount } from "@/lib/sellerFans";
import { resolveSellerAvatar, preferredProfileImage } from "@/lib/defaults";

import ShopOrderOnlyHome from "@/components/shared/ShopOrderOnlyHome";
import SellerShopProfileSection from "@/components/shared/SellerShopProfileSection";
import {
  SHOP_SALES_MODE,
  SHOP_NOTICE_NO_ORDER_FORM,
  normalizeShopSalesMode,
  shopDisplayMode,
  showsOrderForm,
} from "@/lib/shopSalesMode";
import { getShopOrderFormExposure } from "@/lib/shopSalesModeServer";
import { isInfluencerShop } from "@/lib/kliveboxGuard";
import { auth } from "@/lib/auth";
import { liveViewSaleStates, pastShopBroadcasts } from "@/lib/productAccess";
import { parseManualIds, readManualState } from "@/lib/live/manualLive";
import { ShopNotReady, ShopPreviewBanner } from "@/components/shared/ShopNotReady";

// 예전 기본 테마색(노랑 #f5a700, 임시 로즈 #d14963)은 본사 블루로 바꿔 보여 준다. 셀러가 직접 고른 다른 색은 그대로 쓴다.
const shopTheme = (c?: string | null) => (!c || ["#f5a700", "#d14963"].includes(c.toLowerCase()) ? "#0050c8" : c);

// 썸네일에는 판매 상태만 표시한다. 실제 옵션은 상품 상세를 열 때 조회한다.
async function shopLivePurchase(sellerId: string, ids: string[]) {
  const states = await liveViewSaleStates(sellerId, ids, "LIVE");
  return (id: string) => ({
    buySellerId: sellerId,
    saleState: states.get(id) ?? "ENDED",
  });
}

export const dynamic = "force-dynamic";

export default async function SellerShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }> | { slug: string };
  searchParams?: Promise<Record<string, string | string[] | undefined>> | Record<string, string | string[] | undefined>;
}) {
  const { liveCommerce: FEATURE_LIVE_COMMERCE, referral: FEATURE_REFERRAL } = await getFeatureFlags();
  const resolvedParams = await Promise.resolve(params);
  if (await prisma.groupStore.findFirst({ where: { seller: { slug: resolvedParams.slug } }, select: { sellerId: true } })) redirect(`/group/${encodeURIComponent(resolvedParams.slug)}`);
  // 2026-12-08 2차: 채널 방송실(2~)의 샵 주소는 채널 공식 샵(방송실 1)으로 — 공식 샵은 채널당 하나
  const channelLib = await import("@/lib/liveChannel");
  const channelShopSlug = await channelLib.channelShopRedirectSlug(resolvedParams.slug).catch(() => null);
  if (channelShopSlug) redirect(`/shop/${encodeURIComponent(channelShopSlug)}`);
  const seller = await prisma.sellerProfile.findUnique({
    where: { slug: resolvedParams.slug },
    include: {
      user: { select: { isActive: true, name: true, avatar: true, image: true, phone: true } },
      shopExposure: { select: { isEnabled: true, productIds: true } },
    },
  });

  if (!seller) notFound();
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 (2026-11-22) — 2026-11-27 영어 404 대신 '준비 중인 샵' 안내
  if (await isInfluencerShop(seller.id)) return <ShopNotReady />;
  // 승인 전 셀러 샵 (2026-11-27): 손님에게는 '준비 중인 샵' 안내, 셀러 본인·최고관리자는 미리보기(맨 위 띠)
  let previewBy: "owner" | "admin" | null = null;
  // 본사가 정지한 셀러 샵도 같다 — 셀러가 로그인할 수 없어 주문을 처리할 사람이 없다.
  if (!isShopOpen(seller)) {
    const session = await auth().catch(() => null);
    previewBy = shopPreviewer(session?.user, seller.userId);
    if (!previewBy) return <ShopNotReady />;
  }
  const previewBanner = previewBy ? <ShopPreviewBanner by={previewBy} suspended={!seller.user.isActive} /> : null;

  const themeColor = shopTheme(seller.shopThemeColor);
  const sellerAvatar = resolveSellerAvatar(seller.userId, preferredProfileImage(seller.shopLogo, seller.user.avatar, seller.user.image));
  // 셀러의 "샵 기능관리 > 라이브 커머스" 스위치(featureLiveCommerce)가 켜진 경우에만 라이브 상품을 노출.
  // (전역 관리자 플래그 AND 셀러 스위치)
  const sellerLiveOn = FEATURE_LIVE_COMMERCE && (seller.featureLiveCommerce ?? false);
  // ★ 라이브 진행 여부 — 인앱 시청 페이지(/live)와 분리.
  //   프로필 LIVE 뱃지: 셀러가 직접 켠 "라이브 중 표시"(isManualLive) 또는 실제 진행중 라이브일 때 노출.
  //   링크 우선순위: 진행 중인 방송실 대문 > 수동 liveLink.
  // 진행 중 방송은 지난 방송 20개 제한과 분리한다. 공식 샵에는 동시 송출 중인 각 방송실을 표시한다.
  const roomIds = await channelLib.shopRoomSellerIds(seller.id);
  const broadcastItems = {
    products: {
      where: { isVisible: true },
      include: { product: { select: { id: true, name: true, thumbnail: true, basePrice: true, isLiveOnly: true } } },
      orderBy: { sortOrder: "asc" },
    },
  } as const;
  // ───── 셀러샵 판매 방식 (샵 관리에서 셀러가 고름. 비어 있으면 "둘 다" = 예전 화면 그대로) ─────
  const salesMode = normalizeShopSalesMode(seller.shopSalesMode);
  const orderFormVisible = showsOrderForm(salesMode) && await getShopOrderFormExposure(seller.id);
  // 구매자 화면에 그릴 방식 — "주문서로 받기"인데 주문서 노출을 끄면 상품 진열 화면을 대신 보여 준다(2026-12-21)
  const displayMode = shopDisplayMode(salesMode, orderFormVisible);
  const manualProductIds = parseManualIds(seller.manualLiveProductIds);
  const [onAir, broadcasts, generalProducts, manualRows] = await Promise.all([
    prisma.liveStream.findMany({
      where: { sellerId: { in: roomIds }, status: "LIVE" },
      orderBy: { createdAt: "desc" },
      include: broadcastItems,
    }),
    prisma.liveStream.findMany({
      where: { sellerId: { in: roomIds }, status: "ENDED" },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: broadcastItems,
    }),
    displayMode === SHOP_SALES_MODE.ORDER_FORM ? null : loadGeneralProducts(seller),
    prisma.sellerShopProduct.findMany({
      where: {
        sellerId: seller.id, isActive: true,
        product: { AND: [shopBrandFilter, { OR: [{ id: { in: manualProductIds } }, { isLiveOnly: true }] }] },
      },
      select: { product: { select: { id: true, name: true, thumbnail: true, basePrice: true, isLiveOnly: true, isActive: true } } },
      orderBy: { displayOrder: "asc" },
    }),
  ]);
  const currentLiveRaw = onAir[0];
  const manualLiveOn = (seller as any).isManualLive ?? false;
  const manualLiveLink = webHref((seller as any).liveLink);
  // 진행중 라이브는 항상 K 라이브 박스 시청페이지로 연결 (외부 URL 직접연결 금지).
  //   라이브 커머스 스위치가 꺼져 있어도 방송 중이면 수동 liveLink(유튜브 등)보다 시청페이지를 우선한다.
  const inAppLiveHref = currentLiveRaw ? liveRoomPath(seller.id, "channel") : null;
  // 최종 프로필 링크: 1) 진행중 라이브 → 인앱 시청페이지 2) (인앱 라이브 없는 수동표시) 수동 liveLink
  const profileLiveHref = inAppLiveHref || manualLiveLink || null;
  const showProfileLive = manualLiveOn || !!currentLiveRaw;

  const sp = (await Promise.resolve(searchParams)) ?? {};
  const spOne = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const shortCode = spOne(sp.short);
  const footerInfo = {
    slug: seller.slug,
    shopName: seller.shopName,
    businessType: seller.businessType,
    representativeName: seller.representativeName,
    businessRegistrationNo: seller.businessRegistrationNo,
    telecomSalesLicenseNo: seller.telecomSalesLicenseNo,
    businessAddress: seller.businessAddress,
    businessCategory: seller.businessCategory,
    // 고객센터 번호 = 셀러 계정 연락처(설정 > 담당자 연락처 > 고객센터 전화번호)
    csPhone: seller.user?.phone ?? null,
    csHours: seller.csHours,
  };

  // "상품 진열해서 팔기" 셀러의 빈 주문서 주소로 들어왔을 때 한 줄 안내
  const showNoOrderFormNotice =
    !showsOrderForm(salesMode) && spOne(sp.notice) === SHOP_NOTICE_NO_ORDER_FORM;
  // 지난 방송 상품: 라이브 커머스 스위치와 무관하게, 셀러가 일자별 노출 스위치(showPastInShop)를
  //   켠 종료 방송은 항상 셀러샵에 노출한다. (지난방송 = 별도 노출 스위치로 관리)
  // 방송 전용 상품(빠른 등록·말로 등록)은 그 스위치와 상관없이 종료 후 24시간 동안만 보여 준다(2026-12-24)
  const endedLives = pastShopBroadcasts(broadcasts);

  const pastPrices = new Map(await Promise.all(endedLives.map(async live =>
    [live.id, await viewerLivePrices(live,live.products)] as const)));
  const currentLives = await Promise.all((sellerLiveOn ? onAir : []).map(async (live) => {
    const [prices, purchase] = await Promise.all([
      viewerLivePrices(live, live.products),
      shopLivePurchase(live.sellerId, live.products.map((p) => p.productId)),
    ]);
    return {
      id: live.id, title: live.title, description: live.description,
      thumbnailImage: live.thumbnailImage, shareCode: live.shareCode, viewerCount: live.viewerCount,
      products: live.products.map((p) => ({
        id: p.id,
        livePrice: prices.get(p.productId)?.livePrice ?? null,
        sortOrder: p.sortOrder,
        product: {
          id: p.product.id, name: p.product.name, thumbnail: p.product.thumbnail,
          basePrice: Number(p.product.basePrice),
          ...purchase(p.productId),
        },
      })),
    };
  }));

  // 수동 라이브 노출 상품 (isManualLive 스위치와 연동)
  const manualProductMap = new Map(
    manualRows
      .filter((sp) => manualProductIds.includes(sp.product.id))
      .map((sp) => [sp.product.id, sp.product])
  );
  // YouTube만 방송이 끝난 방송 전용 상품 — 마감 시각(ms). 끝난 지 24시간이 지나면 자동으로 사라진다
  const manualPastUntil = (await readManualState(seller.id).catch(() => null))?.past ?? {};
  const toManualProduct = (p: (typeof manualRows)[number]["product"]) => ({
    id: p.id,
    name: p.name,
    thumbnail: p.thumbnail,
    basePrice: Number(p.basePrice),
  });
  const manualProductsData = manualProductIds.flatMap((id) => {
    const p = manualProductMap.get(id);
    return p ? [toManualProduct(p)] : [];
  });
  // 수동 라이브는 셀러가 직접 고른 상품도 '함께 소개하는 상품'으로 표시한다.
  const manualPurchase = await shopLivePurchase(seller.id, manualLiveOn ? manualProductsData.map((p) => p.id) : []);
  const manualLiveProducts = manualLiveOn ? manualProductsData.map((p) => ({ ...p, ...manualPurchase(p.id) })) : [];
  const manualPastProducts = [
    ...manualRows
      .filter(({ product: p }) => p.isLiveOnly && p.isActive && manualPastUntil[p.id] && !(manualLiveOn && manualProductIds.includes(p.id)))
      .map(({ product: p }) => ({ ...toManualProduct(p), buyableUntil: new Date(manualPastUntil[p.id]).toISOString() })),
    ...(!manualLiveOn ? manualProductsData : []),
  ];

  // 같은 상품이 방송과 일반상품에 함께 있더라도 프로필에는 한 번만 센다.
  const currentIds = new Set(manualLiveProducts.map((p) => p.id));
  const pastIds = new Set(manualPastProducts.map((p) => p.id));
  currentLives.forEach((l) => l.products.forEach((p) => currentIds.add(p.product.id)));
  endedLives.forEach((l) => l.products.forEach((p) => pastIds.add(p.product.id)));
  const tabData = {
    generalProducts,
    currentCount: currentIds.size,
    pastCount: pastIds.size,
    currentLives,
    endedLives: endedLives.map((l) => ({
      id: l.id,
      title: l.title,
      description: l.description,
      thumbnailImage: l.thumbnailImage,
      shareCode: l.shareCode,
      viewerCount: l.viewerCount,
      peakViewerCount: l.peakViewerCount,
      likeCount: l.likeCount,
      isVodSaved: l.isVodSaved,
      startedAt: l.startedAt ? new Date(l.startedAt).toISOString() : null,
      endedAt: l.endedAt ? new Date(l.endedAt).toISOString() : null,
      buyableUntil: l.buyableUntil,
      products: l.products.map((p) => ({
        id: p.id,
        livePrice: pastPrices.get(l.id)?.get(p.productId)?.livePrice ?? null,
        sortOrder: p.sortOrder,
        product: {
          id: p.product.id,
          name: p.product.name,
          thumbnail: p.product.thumbnail,
          basePrice: Number(p.product.basePrice),
          buySellerId: l.sellerId,
        },
      })),
    })),
    themeColor,
    isLive: currentLives.length > 0 || manualLiveOn,
    manualLiveProducts,
    manualPastProducts,
  };

  // ───── 통계바 수치 ─────
  // 팬 수: totalFans 는 시드 더미값이 섞인 비정규화 컬럼이라 실집계로 대체.
  const fanCount = await getSellerFanCount(seller.id, FEATURE_REFERRAL);

  const visibleIds = new Set([...currentIds, ...pastIds]);
  generalProducts?.regular.forEach((p) => visibleIds.add(p.id));
  const visibleProductCount = visibleIds.size + (generalProducts?.simple.length ?? 0);

  // "주문서로 받기" — 상단 배너·셀러 정보 카드는 다른 방식과 똑같이 두고, 그 아래에 주문서를 바로 펼친다.
  //   상품 탭·장바구니는 없다. (팬·상품 수는 위에서 계산한 값을 그대로 쓴다)
  if (displayMode === SHOP_SALES_MODE.ORDER_FORM) {
    const againRaw = Number(spOne(sp.again));
    const againKey = Number.isFinite(againRaw) && againRaw > 0 ? Math.min(Math.floor(againRaw), 1_000_000) : 0;
    return (
      <>
      {previewBanner}
      <ShopOrderOnlyHome
        seller={{
          id: seller.id,
          slug: seller.slug,
          shopName: seller.shopName,
          shopLogo: sellerAvatar,
          shopBanner: seller.shopBanner,
          shopDescription: seller.shopDescription,
          themeColor: shopTheme(seller.shopThemeColor),
          instagramUrl: webHref(seller.instagramUrl),
          youtubeUrl: webHref(seller.youtubeUrl),
          tiktokUrl: webHref(seller.tiktokUrl),
          facebookUrl: webHref(seller.facebookUrl),
          twitterUrl: webHref(seller.twitterUrl),
          csPhone: seller.user?.phone ?? null,
          csHours: seller.csHours,
        }}
        showLive={showProfileLive}
        fanCount={fanCount}
        productCount={visibleProductCount}
        liveHref={profileLiveHref}
        footerInfo={footerInfo}
        showJoinCta={FEATURE_REFERRAL}
        orderFormVisible={orderFormVisible}
        againKey={againKey}
      />
      </>
    );
  }

  return (
    <div className="animate-fade-in">
      {previewBanner}
      {/* 셀러 컨텍스트 쿠키 동기화 — 서브페이지(장바구니/내정보 등)에서도 셀러 전용 크롬 유지 */}
      <ShopContextSync shop={{ slug: seller.slug, name: seller.shopName, logo: sellerAvatar, mode: displayMode }} />

      {/* 셀러샵은 로그인 후 이용 — 비로그인 방문자에게 3초 간편로그인 팝업 */}
      <ShopLoginGate sellerName={seller.shopName} sellerSlug={seller.slug} />

      {/* 로그인된 구매자 첫 진입 시 배송지 확인 팝업 (세션당 1회) */}
      <ShopAddressPopup sellerSlug={seller.slug} />

      {/* ───── 셀러샵 전용 상단 바 (셀러 로고 + 이름, 메인 이동 없음) ───── */}
      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={sellerAvatar}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        showLive={showProfileLive}
        liveHref={profileLiveHref}
        mode={displayMode}
      />

      {showNoOrderFormNotice && (
        <div className="mx-4 mt-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-[12.5px] leading-relaxed text-brand-800">
          {seller.shopName}은(는) 지금 주문서 대신 상품으로 주문받고 있어요. 아래에서 상품을 둘러봐 주세요.
        </div>
      )}

      {/* ───── 셀러 프로필 헤더 (배너 + 셀러 정보 카드) ───── */}
      <SellerShopProfileSection
        seller={seller}
        themeColor={themeColor}
        showProfileLive={showProfileLive}
        profileLiveHref={profileLiveHref}
        fanCount={fanCount}
        productCount={visibleProductCount}
      >
        {/* 주문서 작성하기 — 계좌이체 / 카드결제 2탭. */}
        {orderFormVisible && (
          <ShopOrderFormButton
            sellerId={seller.id}
            sellerName={seller.shopName}
            isLive={showProfileLive}
          />
        )}
        {/* 비로그인 방문자 가입 유도 (추천인 제도 ON일 때만 노출)
            추천인 할인 폐지(2026-07)로 할인율 문구 없이 일반 문구만 표시한다. */}
        {FEATURE_REFERRAL && (
          <SellerShopJoinCta
            sellerSlug={seller.slug}
            sellerName={seller.shopName}
          />
        )}
      </SellerShopProfileSection>

      {/* ───── 탭 콘텐츠 (클라이언트 컴포넌트) ───── */}
      <SellerShopTabs data={tabData} sellerSlug={seller.slug} sellerId={seller.id} />
      {/* 기존 숏폼 공유 주소는 별도 상품 탭을 만들지 않고 해당 영상만 연다. */}
      {shortCode && (
        <ShopShortformTab
          key={shortCode}
          shareCode={shortCode}
          shorts={await loadShopShortForms(seller.id)}
          sellerSlug={seller.slug}
          sellerId={seller.id}
          themeColor={themeColor}
        />
      )}

      {/* ───── 풋터: 판매자 정보 & 플랫폼 정보 ───── */}
      <SellerShopFooter sellerInfo={footerInfo} />

      {/* 셀러샵 전용 하단 네비 높이만큼 여백 */}
      <div className="h-16" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }} />

      {/* ───── 셀러샵 전용 하단 네비 (장바구니/주문내역/내정보) ───── */}
      <SellerShopBottomNav sellerSlug={seller.slug} mode={displayMode} orderFormVisible={orderFormVisible} />

      {/* 애니메이션 키프레임 */}
      <style>{`
        @keyframes heartbeat {
          0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.4); }
          25% { transform: scale(1.08); box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); }
          50% { transform: scale(1); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.2); }
          75% { transform: scale(1.05); box-shadow: 0 0 0 5px rgba(239, 68, 68, 0); }
        }
        .animate-heartbeat {
          animation: heartbeat 1.5s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
}
