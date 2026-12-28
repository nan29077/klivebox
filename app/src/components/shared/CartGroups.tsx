"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CART_CHECKOUT_LIMIT, CART_LIMIT_MESSAGE } from "@/lib/cartLimits";
import type { BundlePlan } from "@/lib/quickProductShipping";

export type CartSession = { title:string; startedAt:string|null; expiresAt:number|null; closed:boolean };
type Line = {
  id:string; sellerId:string; sellerName?:string|null; liveStreamId?:string|null; session?:CartSession|null;
  productId:string; variantId?:string|null; quantity:number; price:number;
};
type Quote = BundlePlan & { discount:number };
type Estimate = { quote?:Quote; hasAddress?:boolean; error?:string; code?:string };
const won = (n:number) => n.toLocaleString("ko-KR")+"원";

export function SessionLabel({session}:{session?:CartSession|null}) {
  if (!session) return <>일반 상점</>;
  return <span className="break-words">{session.title}
    {session.startedAt && <time className="ml-1 inline-block text-xs font-medium" dateTime={session.startedAt}>
      {new Date(session.startedAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}
    </time>}
  </span>;
}

// 조회한 배송지와 이전 결제액은 주문 API가 직접 확인한다. 변경 직후에는 이전 견적을 표시하지 않는다.
function useEstimates(groups:Line[][], direct=false) {
  const [version,retry] = useState(0);
  const [result,setResult] = useState<{key:string;data:Estimate[]}>();
  const requests = JSON.stringify(groups.map(lines => !lines.length ? null : ({
    quoteOnly:true, defaultAddress:true, sellerId:lines[0].sellerId,
    items:lines.map(i => ({
      cartItemId:direct ? undefined : i.id, productId:i.productId, itemType:"PRODUCT", variantId:i.variantId,
      liveStreamId:i.liveStreamId, quantity:i.quantity, price:i.price,
    })),
  })));
  // 방송 구매창에 처음 포커스가 들어올 때 견적 영역이 줄어들면 누르는 중인 수량 버튼이 이동한다.
  // 동일 조건 재조회 동안만 직전 견적을 유지하고 수량·옵션·가격이 바뀌면 즉시 비운다.
  const key = direct && groups[0]?.[0]?.liveStreamId ? requests : version + requests;
  useEffect(()=>{
    const refresh = () => retry(v=>v+1);
    window.addEventListener("focus",refresh);
    window.addEventListener("pageshow",refresh);
    return () => { window.removeEventListener("focus",refresh); window.removeEventListener("pageshow",refresh); };
  },[]);
  useEffect(()=>{
    const controller = new AbortController();
    const timer = setTimeout(async ()=>{
      const data = await Promise.all(JSON.parse(requests).map(async (body:unknown)=>{
        if (!body) return {};
        try {
          const response = await fetch("/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify(body),signal:controller.signal,cache:"no-store"});
          const value = await response.json();
          if (value.quote || value.error) return value;
        } catch {}
        return {error:"예상액을 확인할 수 없어요."};
      }));
      if (!controller.signal.aborted) setResult({key,data});
    },150);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[requests,key,version]);
  return {data:result?.key===key ? result.data : undefined,retry:()=>retry(v=>v+1)};
}

function Breakdown({value,retry}:{value?:Estimate;retry:()=>void}) {
  const q = value?.quote;
  if (!q) return <div className="text-xs">{value?.error ?? "배송비 확인 중…"}
    {value?.error && <button type="button" onClick={retry} className="ml-2 min-h-10 font-bold underline">다시 조회</button>}
  </div>;
  return <div className="space-y-1 text-xs leading-relaxed">
    <p>{value?.hasAddress ? "기본 배송지 기준" : "배송지 입력 후 합산 확정"} · 배송비 {won(q.shippingFee)}
      {q.discount>0 && " · 할인 −"+won(q.discount)}
      {q.shippingAdjust>0 && " · 배송비 차감 −"+won(q.shippingAdjust)}</p>
    {q.remainForFree>0 && <p className="font-semibold text-brand-700">무료배송까지 {won(q.remainForFree)}</p>}
    {(q.freeApplied || (!q.shippingFee && !q.alreadyPaid && !q.remainForFree)) && <p className="font-bold text-brand-700">무료배송 달성</p>}
    {q.leftover>0 && <p>남은 배송비 차감액 {won(q.leftover)}</p>}
    <p className="text-sm font-bold text-slate-900">예상 결제액 {won(q.total)}</p>
  </div>;
}

export function PurchaseEstimate({line}:{line:Line}) {
  const {data,retry} = useEstimates([[line]],true);
  return <div className="rounded-xl bg-brand-50 px-3 py-2 text-slate-700">
    {line.session && <p className="mb-1 text-xs font-bold"><SessionLabel session={line.session}/></p>}
    <Breakdown value={data?.[0]} retry={retry}/>
  </div>;
}

export default function CartGroups<T extends Line>({items,blocked,disabled,renderRow,checkout}:{
  items:T[]; blocked:(item:T)=>string|null; disabled:boolean;
  renderRow:(item:T,reason:string|null)=>ReactNode; checkout:(lines:T[])=>void;
}) {
  const [unchecked,setUnchecked] = useState<string[]>([]);
  const [now,setNow] = useState(()=>Date.now());
  const expires = Math.min(...items.map(i=>i.session?.expiresAt ?? Infinity).filter(t=>t>now));
  useEffect(()=>{
    if (!Number.isFinite(expires)) return;
    const timer = setTimeout(()=>setNow(Date.now()),Math.max(0,expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[expires]);
  const byGroup = new Map<string,T[]>();
  const excluded = new Map<string,string|null>();
  for (const item of items) {
    const key=JSON.stringify([item.sellerId,item.liveStreamId ?? null]);
    if (!byGroup.has(key)) byGroup.set(key,[]);
    byGroup.get(key)!.push(item);
    excluded.set(item.id,item.session?.closed || (item.session?.expiresAt ?? Infinity)<=now ? "방송 판매 종료" : blocked(item));
  }
  const available = items.filter(i=>!excluded.get(i.id));
  const groups = [...byGroup.entries()].map(([key,rows])=>{
    const selected=rows.filter(i=>!excluded.get(i.id) && !unchecked.includes(i.id));
    return {key,rows,selected,quantity:selected.reduce((sum,i)=>sum+i.quantity,0),
      subtotal:selected.reduce((sum,i)=>sum+i.quantity*i.price,0)};
  });
  const {data,retry}=useEstimates(groups.map(g=>g.selected));
  const count=groups.reduce((sum,g)=>sum+g.selected.length,0);
  const ready=groups.every((g,index)=>!g.quantity || data?.[index]?.quote);
  const total=groups.reduce((sum,g,index)=>sum+(ready ? data?.[index]?.quote?.total ?? 0 : g.subtotal),0);
  return <div className="space-y-4 bg-white pb-5 text-sm text-slate-900">
    <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
      <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={count>0 && count===available.length}
        disabled={!available.length || disabled} onChange={e=>setUnchecked(e.target.checked?[]:available.map(i=>i.id))}/>
      전체 선택 ({count}/{items.length})
    </label>
    {groups.map(({key,rows,selected,quantity,subtotal},index)=>{
      const first=rows[0], value=data?.[index];
      const limit=selected.length>CART_CHECKOUT_LIMIT;
      return <section key={key} className="space-y-2 border-t border-slate-200 pt-3" data-testid="cart-group">
        <h3 className="text-sm font-bold leading-6 text-brand-800">
          {first.sellerName && <span className="block text-xs text-slate-600">{first.sellerName}</span>}
          <SessionLabel session={first.session}/>
        </h3>
        {rows.map(item=>{
          const reason=excluded.get(item.id) ?? null;
          const checked=selected.includes(item);
          return <div key={item.id} className={"rounded-xl border px-3 "+(checked?"border-brand-200":"border-slate-200")}>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 border-b border-slate-100 text-xs font-semibold">
              <input type="checkbox" disabled={disabled || !!reason} checked={checked} className="h-5 w-5 accent-brand-600"
                onChange={()=>setUnchecked(prev=>checked?[...prev,item.id]:prev.filter(id=>id!==item.id))}/>
              {reason ?? "상품 선택"}
            </label>
            {renderRow(item,reason)}
          </div>;
        })}
        <div className="space-y-1 rounded-xl bg-brand-50 p-3 text-slate-700" aria-live="polite">
          <p className="flex justify-between gap-1 font-bold"><span>선택 {quantity}개</span>
            <span data-testid="live-cart-subtotal">{won(subtotal)}</span></p>
          {quantity>0 && <Breakdown value={value} retry={retry}/>}
          {limit && <p role="alert">{CART_LIMIT_MESSAGE}</p>}
        </div>
        <button type="button" data-testid="live-cart-checkout" disabled={disabled || !quantity || limit}
          className="min-h-12 w-full rounded-xl bg-brand-600 px-2 font-bold text-white hover:bg-brand-700 disabled:opacity-50"
          onClick={()=>checkout(selected)}>
          {value?.code==="PENDING"?"진행 중인 결제 확인":quantity?"선택 상품 "+quantity+"개 주문하기":"상품을 선택해 주세요"}
        </button>
      </section>;
    })}
    <div className="flex flex-wrap items-center justify-between gap-1 border-t pt-4 font-bold" aria-live="polite">
      <span>{ready?"전체 예상 결제액":"선택 상품 합계"}</span><span className="text-lg text-brand-700">{won(total)}</span>
    </div>
    {groups.length>1 && <p className="text-xs text-slate-600">셀러와 방송 회차별로 따로 결제해요. 나머지 상품은 장바구니에 남아요.</p>}
  </div>;
}
