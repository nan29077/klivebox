"use client";

import CartItemActions from "@/components/shared/CartItemActions";
import ProductImage from "@/components/shared/ProductImage";
import type { LiveCartItem } from "@/lib/live/useLiveCart";

type Props = {
  item: LiveCartItem;
  excluded?: string | null;
  canIncrease: boolean;
  pendingId: string | null;
  onChange: (quantity: number | null) => void;
};

export function lineAmount(item: LiveCartItem) {
  return (item.livePrice ?? item.variant?.price ?? item.product.basePrice) * item.quantity;
}

export default function LiveCartRow({ item, excluded, canIncrease, pendingId, onChange }: Props) {
  const stock = item.variant?.stock ?? item.product.stock;
  return (
    <div className={excluded ? "bg-slate-50 py-3" : "py-3"}>
      <div className="flex items-start gap-3">
        <div className="h-[60px] w-[60px] shrink-0 overflow-hidden rounded-xl border border-gray-100 bg-brand-50">
          <ProductImage src={item.product.thumbnail} alt="" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{item.product.name}</p>
          {item.variant && <p className="mt-0.5 text-xs text-gray-600">{item.variant.name}</p>}
          <p className="mt-1 text-xs text-gray-600">{stock ? "남은 수량 " + stock + "개" : "품절"}</p>
          <p className={excluded ? "mt-1 text-sm font-bold text-slate-500" : "mt-1 text-sm font-bold text-brand-700"}>
            {lineAmount(item).toLocaleString("ko-KR")}원
          </p>
          {excluded && <p className="mt-1 text-xs font-semibold text-slate-600">{excluded} · 이번 주문 제외</p>}
          {excluded && item.variant && <a className="inline-block py-2 text-xs underline" href="/cart">장바구니에서 옵션 다시 선택</a>}
        </div>
      </div>
      <CartItemActions
        name={item.product.name} quantity={item.quantity}
        canDecrease={stock > 0} canIncrease={canIncrease}
        pending={pendingId === item.id} disabled={!!pendingId}
        onChange={onChange}
      />
    </div>
  );
}
