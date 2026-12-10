"use client";
import { useFormState, useFormStatus } from "react-dom";
import { priceText } from "@/lib/klivebox/storefrontDisplay";

function Submit() {
  const {pending}=useFormStatus();
  return <button className="ks-button" disabled={pending}>{pending ? "주문 접수 중…" : "주문 접수"}</button>;
}
export default function CartCheckout({action,amount,shipping}:{action:(prev:string,form:FormData)=>Promise<string>;amount:number;shipping:number}) {
  const [error,submit]=useFormState(action,"");
  return <form className="ks-fields" action={submit}>
    <label>받는 분<input name="receiver" autoComplete="name" required maxLength={40}/></label>
    <label>연락처<input name="phone" type="tel" autoComplete="tel" required maxLength={20}/></label>
    <label>배송지<input name="address" autoComplete="street-address" required maxLength={200}/></label>
    <input type="hidden" name="total" value={amount+shipping}/>
    <p>상품 {priceText(amount)} · 배송 {priceText(shipping)}</p>
    <strong>총 주문 금액 {priceText(amount+shipping)}</strong>
    {error && <p role="alert">{error}</p>}<Submit/>
  </form>;
}
