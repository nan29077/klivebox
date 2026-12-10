"use client";

import { useEffect, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { computeShipping } from "@/lib/mall/pricing";
import type { MallRates } from "@/lib/mall/rates";

function Submit({ closed }: {closed:boolean}) {
  const { pending } = useFormStatus();
  return <button className="kg-primary" disabled={pending || closed}>{closed ? "공동구매 마감" : pending ? "주문 접수 중…" : "이 금액으로 주문하기"}</button>;
}
type Choice = { label: string; price: number };
export default function Checkout({ action, choices, shippingFee, rates, maxQuantity, ends }: {
  action: (previous: string, form: FormData) => Promise<string>; choices: Choice[]; maxQuantity:number; ends:number; shippingFee: number; rates: MallRates;
}) {
  const [closed, setClosed] = useState(false);
  useEffect(()=>{ const update=()=>setClosed(Date.now()>=ends); update(); const id=setInterval(update,1000);return ()=>clearInterval(id); },[ends]);
  const [option, setOption] = useState(choices[0].label);
  const [quantity, setQuantity] = useState(1);
  const [error, submit] = useFormState(action, "");
  const unit = choices.find(c => c.label === option)!.price;
  const itemAmount = unit * quantity;
  const shipping = computeShipping([{ productId: "", name: "", quantity, unitListPrice: unit, unitSupply: 0, shippingFee }], itemAmount, rates);
  const total = itemAmount + shipping;
  return <form className="kg-form" action={submit}>
    {choices[0].label && <label>옵션<select name="option" value={option} onChange={e => setOption(e.target.value)}>{choices.map(c => <option key={c.label} value={c.label}>{c.label} · {c.price.toLocaleString("ko-KR")}원</option>)}</select></label>}
    <label>수량<input name="quantity" type="number" min={1} max={Math.min(999,maxQuantity)} required value={quantity} onChange={e => setQuantity(Number(e.target.value))}/></label>
    <label>받는 분<input name="receiver" autoComplete="name" required maxLength={40}/></label><label>연락처<input name="phone" type="tel" autoComplete="tel" required pattern="[0-9 +()-]{8,20}" maxLength={20}/></label>
    <label>배송지<input name="address" autoComplete="street-address" required maxLength={200}/></label>
    <input type="hidden" name="unit" value={unit}/><input type="hidden" name="total" value={total}/>
    <p>상품 {itemAmount.toLocaleString("ko-KR")}원 + 배송비 {shipping.toLocaleString("ko-KR")}원</p><strong>주문 금액 {total.toLocaleString("ko-KR")}원</strong>
    {error && <p role="alert">{error}</p>}<Submit closed={closed}/>
  </form>;
}
