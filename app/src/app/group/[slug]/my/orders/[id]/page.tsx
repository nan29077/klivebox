import { firstParams } from "@/lib/firstParams";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { publicStore, shopPath } from "@/lib/klivebox/group";
import { groupViewer } from "@/lib/klivebox/groupMembers";
import { groupLoginPath } from "@/lib/klivebox/groupAuth";
import { serializeOrder } from "@/lib/mall/orderView";
import OrderDetailView from "@/components/mall/OrderDetailView";
import { StoreFooter, StoreHeader } from "@/components/klivebox/GroupStoreChrome";
export default async function Page({params,searchParams}:{params:{slug:string;id:string};searchParams:{via?:string;paid?:string;payFail?:string}}) {
  searchParams = firstParams(searchParams);
  const store=await publicStore(params.slug);
  if(!store) notFound();
  const via=searchParams.via==="invite";
  const viewer=await groupViewer(store,via);
  if(!viewer?.member || viewer.member.blocked) redirect(groupLoginPath(params.slug,via,"my"));
  const order=await prisma.mallOrder.findFirst({where:{id:params.id,groupSellerId:store.sellerId,userId:viewer.user.id},include:{items:true}});
  if(!order) notFound();
  const count=await prisma.groupCartItem.count({where:{sellerId:store.sellerId,userId:viewer.user.id}});
  const path=shopPath(params.slug);
  return <><StoreHeader seller={store.seller} invited={viewer.coupon} member count={count}/><main className="ks-container ks-inner"><Link href={path+"/my"+(viewer.coupon?"?via=invite":"")}>← 구매 내역</Link>
    <OrderDetailView initial={serializeOrder(order)} justPaid={searchParams.paid==="1"} payFail={searchParams.payFail || null} productHref={path} groupOrderPath={path+"/my/orders/"+order.id+"/manage"}/>
  </main><StoreFooter seller={store.seller}/></>;
}
