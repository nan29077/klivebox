import BackLink from "@/components/shared/BackLink";
import { Icon } from "@/components/shared/Icon";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import { getShopSalesPresentation } from "@/lib/shopSalesModeServer";
import ShopLogoutButton from "@/components/shared/ShopLogoutButton";
import BuyerProfileEditForm from "@/components/shared/BuyerProfileEditForm";
import BuyerNotificationSettings from "@/components/shared/BuyerNotificationSettings";
import AvatarPicker from "@/components/shared/AvatarPicker";
import { isInfluencerShop } from "@/lib/kliveboxGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러샵 내정보 변경 — 메인 설정(/my/settings)과 같은 내용을 셀러샵 안에서 처리한다.
 *
 * 구매자가 셀러샵에서 닉네임·연락처·알림 설정을 바꾸려고 메인 사이트로 나가면
 * 그대로 셀러샵을 벗어난다. 같은 공용 폼(BuyerProfileEditForm 등)을 그대로 쓰되
 * 화면 껍데기만 셀러샵 것으로 입힌다.
 */
export default async function ShopSettingsPage({
  params,
}: {
  params: Promise<{ slug: string }> | { slug: string };
}) {
  const { slug } = await Promise.resolve(params);
  // 셀러샵 판매 방식 — "주문서로 받기" 면 상단 장바구니 아이콘·하단 장바구니 메뉴를 숨긴다
  const { orderFormVisible, displayMode: salesMode } = await getShopSalesPresentation({ slug });

  const seller = await prisma.sellerProfile.findUnique({
    where: { slug },
    select: { id: true, slug: true, shopName: true, shopLogo: true, isApproved: true },
  });
  if (!seller || !seller.isApproved) notFound();
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 (2026-11-22)
  if (await isInfluencerShop(seller.id)) notFound();

  const session = await auth();
  if (!session?.user) {
    redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/settings`)}`);
  }
  const userId = session.user.id as string;

  const [user, buyer] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true, phone: true, createdAt: true, avatar: true },
    }),
    prisma.buyerProfile.findUnique({
      where: { userId },
      select: { liveAlimtalkOptIn: true, notifyOrder: true },
    }),
  ]);
  if (!user) redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/settings`)}`);

  return (
    <div className="animate-fade-in pb-24">
      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        mode={salesMode}
      />

      {/* 페이지 제목 — 셀러샵 상단 바(h-14) 바로 아래에 붙는다 */}
      <div className="sticky top-14 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback={`/shop/${slug}/my`} className="text-gray-500 hover:text-gray-900">
            <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">내정보 변경</h1>
        </div>
      </div>

      <div className="px-4 pt-4">
        {/* 가입정보 — 닉네임·연락처 수정, 이메일·가입일은 읽기 전용 */}
        <BuyerProfileEditForm
          initial={{
            name: user.name,
            email: user.email,
            phone: user.phone,
            joinedAt: new Date(user.createdAt).toISOString(),
          }}
        />

        <AvatarPicker currentAvatar={user.avatar} />

        {buyer && (
          <BuyerNotificationSettings
            initial={{ liveAlimtalkOptIn: buyer.liveAlimtalkOptIn, notifyOrder: buyer.notifyOrder }}
          />
        )}

        {/* 배송지는 별도 화면 — 여기서 바로 들어갈 수 있게 둔다 */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden mb-4">
          <Link
            href={`/shop/${slug}/addresses`}
            className="flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 transition-colors"
          >
            <Icon name="Location" size={18} className="opacity-70" />
            <div className="flex-1">
              <p className="text-sm text-gray-800">배송지 관리</p>
              <p className="text-[10px] text-gray-400">주문에 쓰는 배송지를 추가·수정합니다</p>
            </div>
            <Icon name="ChevronDown" size={16} strokeWidth={1.5} className="text-gray-300 -rotate-90" />
          </Link>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <ShopLogoutButton sellerSlug={slug} />
        </div>
      </div>

      <SellerShopBottomNav sellerSlug={slug} mode={salesMode} orderFormVisible={orderFormVisible} />
    </div>
  );
}
