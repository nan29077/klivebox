import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import { getShopSalesPresentation } from "@/lib/shopSalesModeServer";
import AddressesClient from "@/app/(public)/my/addresses/AddressesClient";
import { isInfluencerShop } from "@/lib/kliveboxGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러샵 배송지 관리 — 메인(/my/addresses)과 같은 화면을 셀러샵 안에서 연다.
 *
 * 배송지는 회원 단위(셀러별로 나뉘지 않는다)라 목록은 같지만, 뒤로가기·하단바가
 * 셀러샵을 가리켜야 구매자가 밖으로 나가지 않는다.
 */
export default async function ShopAddressesPage({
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
    redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/addresses`)}`);
  }

  const addresses = await prisma.address.findMany({
    where: { userId: session.user.id as string },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });

  const serialized = addresses.map((a) => ({
    id: a.id,
    name: a.name,
    phone: a.phone,
    zipCode: a.zipCode,
    address1: a.address1,
    address2: a.address2,
    isDefault: a.isDefault,
  }));

  return (
    <div className="animate-fade-in pb-24">
      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        mode={salesMode}
      />

      <AddressesClient
        initialAddresses={serialized}
        backHref={`/shop/${slug}/my`}
        stickyTopClass="top-14"
      />

      <SellerShopBottomNav sellerSlug={slug} mode={salesMode} orderFormVisible={orderFormVisible} />
    </div>
  );
}
