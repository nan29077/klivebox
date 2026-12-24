import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";
import HexNumBadge from "./HexNumBadge";
import SafeImage from "./SafeImage";

type Props = {
  id: string;
  name: string;
  thumbnail: string | null;
  price: number;
  comparePrice?: number | null;
  number?: number | null;
  status?: string;
  note?: string;
  liveId?: string;
} & ({ href: string; onOpen?: never } | { href?: never; onOpen: () => void });

/** 셀러샵의 모든 상품 카드는 상세로만 연결한다. 옵션과 주문은 상세에서 처리한다. */
export default function ShopProductCard({
  id, name, thumbnail, price, comparePrice, number, status, note, liveId, href, onOpen,
}: Props) {
  const discount = comparePrice && comparePrice > price ? Math.round((1 - price / comparePrice) * 100) : 0;
  const action = (
    <>
      자세히 보기
      <ChevronRight size={15} aria-hidden="true" />
    </>
  );
  const actionClass = "mt-2.5 flex min-h-11 w-full scroll-my-28 items-center justify-center gap-1 rounded-xl bg-brand-50 text-[13px] font-bold text-brand-700 transition-colors after:absolute after:inset-0 after:rounded-2xl group-hover:bg-brand-100 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-500";
  const label = `${name} 자세히 보기`;

  return (
    <article
      data-testid={liveId ? "shop-live-product" : "shop-product"}
      data-product-id={id}
      data-live-id={liveId}
      aria-label={number != null ? `${number}번 ${name}` : name}
      className="group relative flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-2 shadow-sm transition-colors hover:border-brand-200 min-[375px]:p-2.5"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-slate-50">
        <SafeImage src={thumbnail} alt="" fallbackText={name} placeholder={DEFAULT_PRODUCT_IMAGE}
          width={220} height={220} className="h-full w-full object-cover" />
        {status && (
          <span className="absolute inset-x-0 bottom-0 bg-slate-900/80 px-1 py-1.5 text-center text-xs font-bold text-white">
            {status}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-start gap-1">
        {number != null && <HexNumBadge size={18} fontSize={10} className="shrink-0">{number}</HexNumBadge>}
        <h3 className="line-clamp-2 min-w-0 break-words text-[13px] font-bold leading-snug text-slate-900 min-[375px]:text-sm">
          {name}
        </h3>
      </div>
      <div className="mb-auto mt-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          {discount > 0 && <span className="text-sm font-bold text-rose-600">{discount}%</span>}
          <strong className="text-[15px] font-extrabold tracking-tight text-slate-900 min-[375px]:text-base">{price.toLocaleString("ko-KR")}원</strong>
          {discount > 0 && comparePrice && <s className="text-[11px] text-slate-500">{comparePrice.toLocaleString("ko-KR")}원</s>}
        </div>
        {note && <p className="mt-1 break-keep text-[11px] font-medium leading-snug text-slate-600">{note}</p>}
      </div>
      {onOpen ? (
        <button type="button" aria-haspopup="dialog" aria-label={label} className={actionClass} onClick={onOpen}>{action}</button>
      ) : (
        <Link href={href} prefetch={false} aria-label={label} className={actionClass}>{action}</Link>
      )}
    </article>
  );
}
