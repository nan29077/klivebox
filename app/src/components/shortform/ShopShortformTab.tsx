"use client";
// 셀러샵 '숏폼' 탭 — 카드 목록 + 위로 넘기는 전체 화면 보기 + 숏폼 전용 할인가로 바로 구매
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Heart, Play } from "lucide-react";
import ShortformViewer from "./ShortformViewer";
import ProductBottomSheet from "@/components/shared/ProductBottomSheet";
import DirectProductOptionSheet from "@/components/shared/DirectProductOptionSheet";
import type { ShortFormCard, ShortFormProductView } from "@/lib/shortform/server";

const compact = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, "")}만` : n.toLocaleString("ko-KR"));
const mmss = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

export default function ShopShortformTab({
  shorts,
  sellerId,
  sellerSlug,
  themeColor,
}: {
  shorts: ShortFormCard[];
  sellerId: string;
  sellerSlug: string;
  themeColor: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [sheet, setSheet] = useState<{ productId: string; itemId: string } | null>(null);
  const [direct, setDirect] = useState<ShortFormProductView | null>(null);

  // 공유 링크(/shop/셀러?short=코드)로 들어오면 바로 연다
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("short");
    if (!code) return;
    const i = shorts.findIndex((s) => s.shareCode === code);
    if (i >= 0) setOpen(i);
  }, [shorts]);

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

  if (!shorts.length)
    return <div className="rounded-xl bg-gray-50 py-14 text-center text-xs text-gray-400">아직 공개한 숏폼이 없어요</div>;

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5">
        {shorts.map((s, i) => {
          const sale = s.products.find((p) => p.discountRate > 0);
          return (
            <button key={s.id} type="button" onClick={() => setOpen(i)} className="group relative aspect-[9/16] overflow-hidden rounded-xl bg-gray-900 text-left text-white">
              {s.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" />
              ) : (
                <span className="absolute inset-0 grid place-items-center">
                  <Play className="h-8 w-8 opacity-40" />
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 to-transparent" />
              <span className="absolute left-2 top-2 flex items-center gap-1">
                {sale && <span className="rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold">숏폼 {sale.discountRate}%</span>}
                {s.durationSec ? <span className="rounded-md bg-black/45 px-1.5 py-0.5 text-[10px] font-semibold">{mmss(s.durationSec)}</span> : null}
              </span>
              <span className="absolute inset-x-0 bottom-0 p-2.5">
                <span className="line-clamp-2 text-[12.5px] font-bold leading-snug">{s.title}</span>
                <span className="mt-1 flex items-center gap-2 text-[10px] text-white/75">
                  <span className="flex items-center gap-0.5">
                    <Eye className="h-3 w-3" /> {compact(s.viewCount)}
                  </span>
                  <span className="flex items-center gap-0.5">
                    <Heart className="h-3 w-3" /> {compact(s.likeCount)}
                  </span>
                  {s.products.length > 0 && <span>상품 {s.products.length}</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {open !== null && (
        <ShortformViewer
          items={shorts}
          initialIndex={open}
          onClose={() => setOpen(null)}
          onBuy={buy}
          accent={themeColor}
          shareUrl={(s) => `${window.location.origin}/shop/${sellerSlug}?short=${s.shareCode}`}
        />
      )}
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
