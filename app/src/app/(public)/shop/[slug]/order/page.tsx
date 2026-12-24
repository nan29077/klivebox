import { isShopOpen, shopPreviewer } from "@/lib/shopOpen";
import { auth } from "@/lib/auth";
import { ShopNotReady } from "@/components/shared/ShopNotReady";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import ShopOrderForm from "@/components/shared/ShopOrderForm";
import ShopLoginGate from "@/components/shared/ShopLoginGate";
import ShopContextSync from "@/components/shared/ShopContextSync";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import { DEFAULT_SHOP_BANNER } from "@/lib/defaults";
import { getShopSalesPresentation } from "@/lib/shopSalesModeServer";
import { parseMoLinkSegment } from "@/lib/moLink";
import { SHOP_NOTICE_NO_ORDER_FORM, showsOrderForm } from "@/lib/shopSalesMode";
import { isInfluencerShop } from "@/lib/kliveboxGuard";

export const dynamic = "force-dynamic";

/**
 * 주문서 전용 페이지.
 *
 * MT 회신 문자의 {{주문서}} 링크가 여기로 온다. 짧은 주소 /o/{slug} 도 이 페이지로 넘어온다.
 * 주문서 내용물은 셀러샵 팝업과 같은 ShopOrderForm 을 쓴다 — 입구만 둘, 구현은 하나.
 * 로그인 게이트는 셀러샵과 동일하게 먼저 뜬다(로그인하면 이름·연락처·배송지가 자동으로 채워진다).
 */

async function getSeller(slug: string) {
  return prisma.sellerProfile.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      shopName: true,
      shopLogo: true,
      isApproved: true,
      userId: true,
      user: { select: { isActive: true } },
    },
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }> | { slug: string };
}): Promise<Metadata> {
  const { slug } = await Promise.resolve(params);
  const seller = await getSeller(slug);
  const name = seller?.shopName ?? "셀러샵";
  return {
    title: `주문서 작성 · ${name}`,
    description: `${name}에 주문서를 작성합니다.`,
  };
}

export default async function ShopOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }> | { slug: string };
  searchParams?: Promise<Record<string, string | string[] | undefined>> | Record<string, string | string[] | undefined>;
}) {
  const { slug } = await Promise.resolve(params);
  const seller = await getSeller(slug);
  if (!seller) notFound();
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 (2026-11-22)
  if (await isInfluencerShop(seller.id)) notFound();
  // 승인 전·정지된 셀러는 주문을 받지 않는다 — 셀러샵 홈과 같은 안내를 보여 준다
  if (!isShopOpen(seller)) {
    const session = await auth().catch(() => null);
    if (!shopPreviewer(session?.user, seller.userId)) return <ShopNotReady />;
  }

  // 평생번호 구매링크(/o/{셀러}/3)로 들어온 경우 — 미리 담을 상품 번호가 mo= 로 붙는다
  const sp = (await Promise.resolve(searchParams)) ?? {};
  const moRaw = sp.mo;
  const moPreset = typeof moRaw === "string" ? moRaw : Array.isArray(moRaw) ? moRaw[0] : undefined;

  const shopHref = `/shop/${seller.slug}`;

  // 셀러샵 판매 방식이 "상품 진열해서 팔기" 면 빈 주문서는 받지 않는다 → 셀러샵 홈으로 안내.
  // 평생번호 구매링크(상품 번호가 붙은 링크)는 셀러가 직접 만든 것이므로 그대로 주문서를 연다.
  const { salesMode: savedSalesMode, orderFormVisible, displayMode: salesMode } = await getShopSalesPresentation({ id: seller.id });
  if (!showsOrderForm(savedSalesMode) && parseMoLinkSegment(moPreset).length === 0) {
    redirect(`${shopHref}?notice=${SHOP_NOTICE_NO_ORDER_FORM}`);
  }

  return (
    <div className="min-h-screen bg-white">
      <ShopContextSync
        shop={{ slug: seller.slug, name: seller.shopName, logo: seller.shopLogo ?? null, mode: salesMode, orderFormVisible }}
      />
      <ShopLoginGate sellerName={seller.shopName} sellerSlug={seller.slug} />

      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo ?? null}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        mode={salesMode}
      />

      <main className="px-4 pt-4 pb-28">
        <div className="mb-3">
          <Link
            href={shopHref}
            className="inline-flex items-center gap-1 text-[12.5px] text-gray-400 hover:text-gray-600 transition-colors"
          >
            ← {seller.shopName} 셀러샵
          </Link>
        </div>

        <div className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden flex flex-col">
          <ShopOrderForm
            sellerId={seller.id}
            sellerName={seller.shopName}
            variant="page"
            shopHref={shopHref}
            moPreset={moPreset || undefined}
          />
        </div>
      </main>

      <SellerShopBottomNav sellerSlug={seller.slug} mode={salesMode} orderFormVisible={orderFormVisible} />
    </div>
  );
}
