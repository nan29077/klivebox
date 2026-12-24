"use client";
// 기존 공유 링크로 들어온 경우에만 셀러샵 위에 숏폼 시청 화면을 연다.
import { useState } from "react";
import { useRouter } from "next/navigation";
import ShortformViewer from "./ShortformViewer";
import ProductBottomSheet from "@/components/shared/ProductBottomSheet";
import DirectProductOptionSheet from "@/components/shared/DirectProductOptionSheet";
import type { ShortFormCard, ShortFormProductView } from "@/lib/shortform/server";

export default function ShopShortformTab({
  shorts,
  shareCode,
  sellerId,
  sellerSlug,
  themeColor,
}: {
  shorts: ShortFormCard[];
  shareCode: string;
  sellerId: string;
  sellerSlug: string;
  themeColor: string;
}) {
  const router = useRouter();
  const [closed, setClosed] = useState(false);
  const initialIndex = shorts.findIndex((s) => s.shareCode === shareCode);
  const [sheet, setSheet] = useState<{ productId: string; itemId: string } | null>(null);
  const [direct, setDirect] = useState<ShortFormProductView | null>(null);

  const buy = (_s: ShortFormCard, p: ShortFormProductView) => {
    if (p.soldOut) return;
    if (p.kind === "PRODUCT") {
      if (p.hasOptions) return setSheet({ productId: p.productId, itemId: p.itemId });
      return router.push(`/checkout?productId=${p.productId}&sellerId=${sellerId}&quantity=1&sf=${p.itemId}`);
    }
    if (p.kind === "DIRECT") {
      if (p.hasOptions) return setDirect(p);
      return router.push(`/checkout?type=direct&productId=${p.productId}&sellerId=${sellerId}&quantity=1&options=${encodeURIComponent("[]")}&sf=${p.itemId}`);
    }
  };

  if (closed || initialIndex < 0) return null;

  return (
    <>
      <ShortformViewer
        items={shorts}
        initialIndex={initialIndex}
        onClose={() => setClosed(true)}
        onBuy={buy}
        accent={themeColor}
        shareUrl={(s) => `${window.location.origin}/shop/${sellerSlug}?short=${s.shareCode}`}
      />
      <div className="relative z-[90]">
        <ProductBottomSheet
          productId={sheet?.productId ?? null}
          sellerId={sellerId}
          sellerSlug={sellerSlug}
          themeColor={themeColor}
          shortFormItemId={sheet?.itemId ?? null}
          onClose={() => setSheet(null)}
        />
        <DirectProductOptionSheet
          product={direct ? { id: direct.productId, name: direct.name, price: direct.price, options: direct.options ?? [] } : null}
          checkoutHref={direct ? `/checkout?type=direct&productId=${direct.productId}&sellerId=${sellerId}&quantity=1&sf=${direct.itemId}` : ""}
          themeColor={themeColor}
          onClose={() => setDirect(null)}
        />
      </div>
    </>
  );
}
