import { CREW_LABEL } from "@/lib/accountLabels";
import { Icon } from '@/components/shared/Icon';
import { redirect } from "next/navigation";
import { hostRoomSession } from "@/lib/live/hostRoom";
import { parseManualIds } from "@/lib/live/manualLive";
import { prisma } from "@/lib/prisma";
import {Link2} from 'lucide-react';
import ShopLinkButton from "@/components/shared/ShopLinkButton";
import ShopFeatureToggles from "@/components/shared/ShopFeatureToggles";
import ShopLiveSettings from "@/components/shared/ShopLiveSettings";
import PastBroadcastToggles from "@/components/shared/PastBroadcastToggles";
import ShortformTabToggle from "@/components/shortform/ShortformTabToggle";
import ShopEditForm from "@/components/shared/ShopEditForm";
import SellerShopDashboardTabs from "@/components/shared/SellerShopDashboardTabs";
import ShopQRSection from "@/components/shared/ShopQRSection";
import ShopThemeColorPicker from "@/components/shared/ShopThemeColorPicker";
import { getFeatureFlags } from "@/lib/settings";
import ShopSalesModePicker from "@/components/seller/ShopSalesModePicker";
import { isShopSalesModeChosen, normalizeShopSalesMode } from "@/lib/shopSalesMode";
import { getShopOrderFormExposure } from "@/lib/shopSalesModeServer";
import { productInputModeLabel } from "@/lib/quickProduct";
import { parseJsonArray } from "@/lib/utils";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { getSellerShopMargin } from "@/lib/shopAppearanceSettings";

export const dynamic = "force-dynamic";

export default async function SellerShopPage({ searchParams }: { searchParams?: { room?: string } }) {
  const session = await hostRoomSession(typeof searchParams?.room === "string" ? searchParams.room : "", true);
  if (session?.user?.role !== "SELLER") redirect("/");

  const flags = await getFeatureFlags();

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
    include: {
      _count: { select: { fans: true, shopProducts: true, referredBuyers: true } },
    },
  });

  if (!seller) redirect("/");

  // 2026-12-08 2차: 개인 방송이 막힌 셀러는 라이브 설정 탭을 숨긴다. 채널 스튜디오는 모든 방송실의 지난 방송을 함께 본다
  const { personalLiveBlock, slotOf, walletMembers } = await import("@/lib/liveChannel");
  const hideLiveTab = !!(await personalLiveBlock(seller.id).catch(() => null));
  const studioSlot = await slotOf(seller.id).catch(() => null);
  const liveOwnerIds = studioSlot?.slotNo === 1 ? await walletMembers(seller.id).catch(() => [seller.id]) : [seller.id];

  // 지난 방송(종료된 라이브) 목록 — 셀러샵 노출 스위치용. 라이브 커머스가 운영 정책상 켜진 경우에만 노출.
  const endedLives = flags.liveCommerce
    ? await prisma.liveStream.findMany({
        where: { sellerId: { in: liveOwnerIds }, status: "ENDED" },
        orderBy: [{ endedAt: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          title: true,
          thumbnailImage: true,
          endedAt: true,
          startedAt: true,
          peakViewerCount: true,
          viewerCount: true,
          showPastInShop: true,
          _count: { select: { products: true } },
        },
      })
    : [];

  // 말로 등록한 방송 전용 상품은 AI 비서에서 관리하므로 이 화면의 선택 목록에서는 뺀다
  const manualIds = parseManualIds(seller.manualLiveProductIds);
  const liveOnlyIds = manualIds.length
    ? new Set((await prisma.product.findMany({ where: { id: { in: manualIds }, isLiveOnly: true }, select: { id: true } })).map((p) => p.id))
    : new Set<string>();
  const regularManualIds = manualIds.filter((id) => !liveOnlyIds.has(id));

  const pastBroadcastItems = endedLives.map((l) => ({
    id: l.id,
    title: l.title,
    thumbnail: l.thumbnailImage,
    endedAt: l.endedAt ? l.endedAt.toISOString() : null,
    startedAt: l.startedAt ? l.startedAt.toISOString() : null,
    productCount: l._count.products,
    peakViewerCount: l.peakViewerCount || l.viewerCount || 0,
    showPastInShop: l.showPastInShop,
  }));

  // ── 셀러샵 판매 방식 카드 아래 "지금 구매자에게 보이는 것" 점검용 숫자 ──
  // 셀러샵(/shop/[slug]) 의 탭 노출 조건과 같은 기준으로 센다.
  const salesModeRaw = (seller as any).shopSalesMode;
  const [productTabCount, directExposure, quickProductCount, shopMargin, orderFormExposureOn] = await Promise.all([
    // 구매자 셀러샵의 "상품" 탭과 같은 조건 (shop/[slug]/page.tsx 의 shopProducts where)
    prisma.sellerShopProduct.count({
      where: {
        sellerId: seller.id,
        isActive: true,
        product: {
          isLiveOnly: false,
          OR: [
            { brandId: null },
            { brand: { assignedNodeId: null } },
            { brand: { assignedNode: { isActive: true } } },
          ],
        },
      },
    }),
    prisma.shopDirectProductExposure.findUnique({
      where: { sellerProfileId: seller.id },
      select: { isEnabled: true, productIds: true },
    }),
    prisma.sellerQuickProduct.count({ where: { sellerId: seller.userId, isActive: true } }),
    getSellerShopMargin(seller.id),
    getShopOrderFormExposure(seller.id),
  ]);
  const selectedDirectIds = parseJsonArray(directExposure?.productIds);
  const directProductCount = directExposure?.isEnabled
    ? await prisma.directProduct.count({
        where: {
          sellerId: seller.id,
          isActive: true,
          ...(selectedDirectIds.length > 0 ? { id: { in: selectedDirectIds } } : {}),
        },
      })
    : 0;

  const basicContent = (
    <>
      <ShopSalesModePicker
        initialMode={normalizeShopSalesMode(salesModeRaw)}
        chosen={isShopSalesModeChosen(salesModeRaw)}
        shopSlug={seller.slug}
        status={{
          productTabOn: Boolean((seller as any).shopDirectExpose) && productTabCount > 0,
          productTabCount,
          directTabOn: Boolean(directExposure?.isEnabled) && directProductCount > 0,
          directProductCount,
          liveTabOn: flags.liveCommerce && Boolean(seller.featureLiveCommerce),
          orderFormExposureOn,
          orderInputLabel: productInputModeLabel(seller.productInputMode),
          quickProductCount,
        }}
      />

      <ShopEditForm
        previewMarginOnly={isReadonlyPreview()}
        initial={{
          slug: seller.slug,
          shopName: seller.shopName,
          category: seller.category,
          mood: seller.mood,
          shopDescription: seller.shopDescription,
          instagramUrl: seller.instagramUrl,
          youtubeUrl: seller.youtubeUrl,
          tiktokUrl: seller.tiktokUrl,
          facebookUrl: seller.facebookUrl,
          twitterUrl: seller.twitterUrl,
          youtubeChannelId: seller.youtubeChannelId,
          shopLogo: seller.shopLogo,
          shopBanner: seller.shopBanner,
          shopMargin,
        }}
      />

      {/* 샵 테마 색상 — 셀러샵은 K 라이브 박스 공통 색과 별개로 셀러가 자유롭게 고른다 */}
      <ShopThemeColorPicker currentColor={seller.shopThemeColor || ""} className="mt-4" />

      {/* 샵 링크 & 통계 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 mb-4 mt-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-gray-900">내 샵 주소</h3>
            <p className="text-xs text-gray-400 mt-0.5">/shop/{seller.slug}</p>
          </div>
        </div>
        <ShopLinkButton slug={seller.slug} />

        {/* 간단 통계 */}
        <div className="flex items-center gap-4 mt-4 pt-4 border-t border-gray-50">
          <div className="flex items-center gap-1.5 text-xs text-gray-500">
            <Icon name="Users" size={14} strokeWidth={1.5} className="text-brand-500" />
            <span className="font-semibold">{seller._count.fans}</span> {CREW_LABEL}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-gray-500">
            <Icon name="Cart" size={14} strokeWidth={1.5} className="text-brand-500" />
            <span className="font-semibold">{seller._count.shopProducts}</span> 상품
          </div>
          {flags.referral && (
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <Link2 size={14} strokeWidth={1.5} className="text-brand-500" />
              <span className="font-semibold">{seller._count.referredBuyers}</span> 추천인
            </div>
          )}
        </div>
      </div>

      {/* 샵 바로가기 & QR코드 */}
      <ShopQRSection slug={seller.slug} />
    </>
  );

  const liveContent = (
    <>
      {/* 샵 기능 관리 */}
      <ShopFeatureToggles
        initialFeatures={{
          content: seller.featureContent ?? true,
          liveCommerce: seller.featureLiveCommerce ?? false,
        }}
        adminFlags={{
          content: flags.brix,
          liveCommerce: flags.liveCommerce,
        }}
      />

      {/* 라이브 중 수동 표시 + 외부 라이브 연동 링크 */}
      <div className="mt-4">
        <ShopLiveSettings
          initial={{
            isManualLive: seller.isManualLive ?? false,
            livePlatform: seller.livePlatform ?? null,
            liveLink: seller.liveLink ?? null,
            manualLiveProductIds: regularManualIds,
          }}
        />
      </div>

      {/* 숏폼 탭 노출 스위치 (다른 탭 노출 스위치와 같은 방식) */}
      <div className="mt-4">
        <ShortformTabToggle />
      </div>

      {/* 지난 방송 상품 노출 스위치 */}
            {flags.liveCommerce && (
        <div className="mt-4">
          <PastBroadcastToggles initialItems={pastBroadcastItems} />
        </div>
      )}
    </>
  );

  return (
    <div className="animate-fade-in">
      <SellerShopDashboardTabs basicContent={basicContent} liveContent={liveContent} hideLive={hideLiveTab} />
    </div>
  );
}
