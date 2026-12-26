"use client";

import CartGroups from "@/components/shared/CartGroups";
import {hasCartRoom, type LiveCartItem} from "@/lib/live/useLiveCart";
import LiveCartRow from "./LiveCartRow";

export default function LiveCartGroups({items,pendingId,onChange,onCheckout,blocked}:{
  items: LiveCartItem[];
  pendingId:string|null;
  onChange:(id:string,quantity:number|null)=>void;
  onCheckout:(url:string)=>void;
  blocked?:(item:LiveCartItem)=>string|null;
}) {
  const lines=items.map(item=>({...item,variantId:item.variant?.id ?? null,
    price:item.livePrice ?? item.variant?.price ?? item.product.basePrice}));
  return <CartGroups items={lines} disabled={!!pendingId}
    blocked={item=>{
      const stock=item.variant?.stock ?? item.product.stock;
      return blocked?.(item) ?? (!stock ? "품절" : item.quantity>stock ? "수량 조정 필요" : null);
    }}
    checkout={rows=>onCheckout("/checkout?cart="+encodeURIComponent(rows.map(row=>row.id).join(",")))}
    renderRow={(item,reason)=><LiveCartRow item={item} excluded={reason}
      canIncrease={!reason && hasCartRoom(items,item)} pendingId={pendingId}
      onChange={quantity=>onChange(item.id,quantity)}/>}/>;
}
