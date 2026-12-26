import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Minus, Plus, Trash2 } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { publicStore, shopPath } from "@/lib/klivebox/group";
import { groupViewer } from "@/lib/klivebox/groupMembers";
import { groupLoginPath } from "@/lib/klivebox/groupAuth";
import { loadGroupCatalog } from "@/lib/klivebox/groupCatalog";
import { priceText } from "@/lib/klivebox/storefrontDisplay";
import { computeShipping } from "@/lib/mall/pricing";
import { StoreFooter, StoreHeader } from "@/components/klivebox/GroupStoreChrome";
import { changeCart, submitGroupOrder } from "../cart-actions";
import CartCheckout from "./checkout-form";

export default async function Page({params,searchParams}:{params:{slug:string};searchParams:{via?:string;error?:string}}) {
  const store=await publicStore(params.slug);
  if (!store) notFound();
  const via=searchParams.via==="invite";
  const viewer=await groupViewer(store,via);
  const member=Boolean(viewer?.member && !viewer.member.blocked);
  const saved=member ? await prisma.groupCartItem.findMany({
    where:{sellerId:store.sellerId,userId:viewer!.user.id},orderBy:[{productId:"asc"},{optionLabel:"asc"}],
    include:{product:{select:{name:true,thumbnail:true}}}
  }) : [];
  const invited=Boolean(viewer?.coupon);
  const {rates,products}=await loadGroupCatalog(store.sellerId,invited,saved.map(r=>r.productId));
  const data=new Map(products.map(x=>[x.id,x]));
  const entries=saved.map(row=>{
    const p=data.get(row.productId);
    const unit=p?.choices.find(c=>c.label===row.optionLabel)?.price;
    return {row,p,unit};
  });
  const totals=new Map<string,number>();
  for(const {row} of entries) totals.set(row.productId,(totals.get(row.productId) || 0)+row.quantity);
  const valid=(entry:typeof entries[number])=>{
    return entry.p?.available && entry.unit!==undefined && (totals.get(entry.row.productId) || 0)<=entry.p.left;
  };
  const canBuy=entries.length>0 && entries.length<=50 && entries.every(valid);
  const chosen=canBuy ? entries.map(({row,unit,p})=>({
    productId:row.productId,optionLabel:row.optionLabel,quantity:row.quantity,unit:unit!,shippingFee:p!.shippingFee
  })) : [];
  const amount=chosen.reduce((sum,row)=>sum+row.unit*row.quantity,0);
  const shipping=computeShipping(chosen.map(row=>({...row,name:"",unitListPrice:row.unit,unitSupply:0})),amount,rates);
  const home=shopPath(params.slug)+(invited?"?via=invite":"");
  return <><StoreHeader seller={store.seller} invited={invited} member={member} count={saved.reduce((sum, row) => sum + row.quantity, 0)}/>
    <main className="ks-container ks-inner"><h1>장바구니</h1>
      {!member ? <div className="ks-empty"><p>{viewer?.member?.blocked ? "이 몰의 이용이 제한되었습니다." : "로그인하면 이 몰의 장바구니를 이용할 수 있습니다."}</p>
        {!viewer?.member?.blocked && <Link className="ks-button" href={groupLoginPath(params.slug,via,"cart")}>구매자 로그인</Link>}</div>
      : !entries.length ? <div className="ks-empty"><p>장바구니가 비어 있습니다.</p><Link className="ks-button" href={home}>상품 보러 가기</Link></div>
      : <div className="ks-cart-layout"><section className="ks-box" aria-label="담은 상품">
        {searchParams.error && <p role="alert">남은 수량 또는 옵션을 확인해 주세요.</p>}
        {entries.map(entry=>{
          const {row,p,unit}=entry;
          return <article key={row.productId+row.optionLabel} className="ks-cart-row">
            <img src={row.product.thumbnail || "/no-image.png"} alt=""/><div><b>{row.product.name}</b>{row.optionLabel && <p>{row.optionLabel}</p>}
            <p>{unit===undefined ? "가격 확인 중" : priceText(unit)}{!valid(entry) && " · 수량 또는 판매 상태 확인 필요"}</p>
            </div>
            <div className="ks-row-actions">
              {p?.available && unit !== undefined && (
                <form action={changeCart.bind(null,params.slug,via,row.productId,"set")}>
                  <input type="hidden" name="option" value={row.optionLabel}/>
                  <button className="ks-qty-save">수량 변경</button>
                  <button name="targetQuantity" value={Math.min(row.quantity-1,p.left)} formNoValidate
                    aria-label={row.product.name+" 수량 줄이기"} disabled={row.quantity<=1 || p.left<1}>
                    <Minus size={18} aria-hidden />
                  </button>
                  <input key={row.quantity} type="number" name="quantity" aria-label={row.product.name+" 수량"}
                    defaultValue={row.quantity} min={1} max={Math.min(p.left,999)} required/>
                  <button name="targetQuantity" value={row.quantity+1} formNoValidate
                    aria-label={row.product.name+" 수량 늘리기"} disabled={row.quantity>=999 || (totals.get(row.productId) ?? 0)>=p.left}>
                    <Plus size={18} aria-hidden />
                  </button>
                </form>
              )}
              <form action={changeCart.bind(null,params.slug,via,row.productId,"remove")}>
                <input type="hidden" name="option" value={row.optionLabel}/>
                <button className="ks-cart-delete" aria-label={row.product.name+" 장바구니에서 삭제"}>
                  <Trash2 size={17} aria-hidden />삭제
                </button>
              </form>
            </div>
          </article>;
        })}
      </section><section className="ks-box"><h2>주문·배송 정보</h2>
        {canBuy ? <CartCheckout action={submitGroupOrder.bind(null,params.slug,via,randomUUID(),chosen)} amount={amount} shipping={shipping}/>
          : <p>구매할 수 없는 상품을 삭제하거나 수량을 변경해 주세요.</p>}
      </section></div>}
    </main><StoreFooter seller={store.seller}/></>;
}
