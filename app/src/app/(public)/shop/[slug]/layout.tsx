import type { ReactNode } from "react";
import { prisma } from "@/lib/prisma";
import { isInfluencerOnly } from "@/lib/sellerdaGuard";
import LiveMarginBackdrop from "@/components/shared/LiveMarginBackdrop";
import { getLiveMarginDesignBySrc } from "@/lib/liveSiteSettings";
import { getSellerShopMargin } from "@/lib/shopAppearanceSettings";
import { ShopNotReady } from "@/components/shared/ShopNotReady";

export default async function SellerShopLayout({ children, params }: { children: ReactNode; params: { slug: string } }) {
  const seller = await prisma.sellerProfile.findUnique({
    where: { slug: params.slug },
    select: { id: true, userId: true },
  });
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 — 샵·주문서·장바구니 등 하위 화면 모두 (2026-11-22)
  // 2026-11-27: 영어 404 대신 '준비 중인 샵' 안내
  if (seller && (await isInfluencerOnly(seller.userId))) return <ShopNotReady />;
  const shopMargin = seller ? await getSellerShopMargin(seller.id) : null;
  const wideDesign = getLiveMarginDesignBySrc(shopMargin);
  const backgroundImage = shopMargin ? `url(${JSON.stringify(shopMargin)})` : undefined;

  return (
    <>
      {wideDesign ? (
        <LiveMarginBackdrop designId={wideDesign.id} placement="shop" />
      ) : backgroundImage && (
        // 공통 본문 영역보다 뒤에서 좌우 칸만 덮어, 선택한 샵을 벗어나면 사이트 배경이 드러난다.
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 hidden grid-cols-[minmax(0,1fr)_var(--app-w)_minmax(0,1fr)] lg:grid">
          <div className="col-start-1 row-start-1 bg-cover bg-center" style={{ backgroundImage }} />
          <div className="col-start-3 row-start-1 bg-cover bg-center" style={{ backgroundImage }} />
        </div>
      )}
      {children}
    </>
  );
}
