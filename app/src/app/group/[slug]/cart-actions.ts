"use server";
import { transactionWithRetry } from "@/lib/txRetry";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { buyerCoupon, publicStore, shopPath } from "@/lib/klivebox/group";
import { groupViewer } from "@/lib/klivebox/groupMembers";
import { groupLoginPath } from "@/lib/klivebox/groupAuth";
import { loadGroupCatalog } from "@/lib/klivebox/groupCatalog";
import { MallError, placeOrder } from "@/lib/mall/core";

export async function changeCart(slug:string, via:boolean, productId:string, mode:"add"|"set"|"remove", form:FormData) {
  const store=await publicStore(slug);
  if (!store) notFound();
  const viewer=await groupViewer(store,via);
  if (!viewer?.member) redirect(groupLoginPath(slug,via,"cart"));
  const path=shopPath(slug)+"/cart";
  const q=viewer.coupon ? "?via=invite" : "";
  if (viewer.member.blocked) redirect(path+q);
  const optionLabel=String(form.get("option") || "").slice(0,160);
  const key={sellerId:store.sellerId,userId:viewer.user.id,productId,optionLabel};
  if (mode==="remove") {
    await prisma.groupCartItem.deleteMany({where:key});
  } else {
    const qty=Number((mode === "set" ? form.get("targetQuantity") : null) ?? form.get("quantity"));
    const {products:[product]}=await loadGroupCatalog(store.sellerId,viewer.coupon,[productId]);
    if(!product?.available || !Number.isInteger(qty) || qty<1 || qty>Math.min(999,product.left) || !product.choices.some(x=>x.label===optionLabel)) {
      redirect(path+q+(q?"&":"?")+"error=stock");
    }
    // 구매자 행으로 같은 장바구니의 수량 변경과 주문 접수를 직렬화한다.
    const saved=await transactionWithRetry(prisma, async tx=>{
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${viewer.user.id} FOR UPDATE`;
      const previous=await tx.groupCartItem.findUnique({where:{sellerId_userId_productId_optionLabel:key}});
      const quantity=mode==="add" ? (previous?.quantity || 0)+qty : qty;
      if (quantity>Math.min(999,product.left)) return false;
      await tx.groupCartItem.upsert({where:{sellerId_userId_productId_optionLabel:key},create:{...key,quantity},update:{quantity}});
      return true;
    });
    if (!saved) redirect(path+q+(q?"&":"?")+"error=stock");
  }
  revalidatePath(path);
  if (mode==="add") redirect(path+q);
}

type PurchaseItem = {productId:string; quantity:number; optionLabel?:string|null; unit:number};
export async function submitGroupOrder(slug:string, via:boolean, requestId:string, basket:PurchaseItem[] | string, _last:string, fields:FormData) {
  const store=await publicStore(slug);
  if (!store) return "공동구매 몰을 찾을 수 없습니다.";
  const viewer=await groupViewer(store,via);
  if (!viewer?.member || viewer.member.blocked) return "이 몰의 구매 회원으로 로그인해 주세요.";
  const receiverName=String(fields.get("receiver") || "").trim().slice(0,40);
  const receiverPhone=String(fields.get("phone") || "").trim();
  const address1=String(fields.get("address") || "").trim().slice(0,200);
  if (!receiverName || !address1 || !/^[0-9 +()-]{8,20}$/.test(receiverPhone)) return "배송 정보를 확인해 주세요.";
  const items=typeof basket==="string" ? [{productId:basket,quantity:Number(fields.get("quantity")),optionLabel:String(fields.get("option") || ""),unit:Number(fields.get("unit"))}] : basket;
  if (items.some(item=>!Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>999)) return "수량을 확인해 주세요.";
  let id:string;
  try {
    const order=await placeOrder(prisma,{userId:viewer.user.id, items, address:{receiverName,receiverPhone,address1}, payMethod:"CARD",
      group:{slug,coupon:buyerCoupon(via),expectedUnits:items.map(i=>i.unit),expectedTotal:Number(fields.get("total")),requestId,clearCart:Array.isArray(basket)}});
    id=order.id;
  } catch(e) { if (e instanceof MallError) return e.message; throw e; }
  redirect(shopPath(slug)+"/my/orders/"+id+(viewer.coupon?"?via=invite":""));
}
