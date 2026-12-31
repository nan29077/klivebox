import ShowMore, { listLimit } from "@/components/klivebox/ShowMore";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PackageCheck, Ticket, ReceiptText } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { publicStore, shopPath } from "@/lib/klivebox/group";
import { groupViewer } from "@/lib/klivebox/groupMembers";
import { groupSessionCookie, groupLoginPath } from "@/lib/klivebox/groupAuth";
import { dateText, priceText } from "@/lib/klivebox/storefrontDisplay";
import { StoreFooter, StoreHeader } from "@/components/klivebox/GroupStoreChrome";
import { MALL_ORDER_STATUS_LABEL } from "@/lib/mall/orderView";
import { cookies } from "next/headers";

async function logout(slug:string) {
  "use server";
  const store=await publicStore(slug);
  if (!store) notFound();
  cookies().set(groupSessionCookie(store.sellerId,slug,null));
  redirect(shopPath(slug));
}

export default async function Page({params,searchParams}:{params:{slug:string};searchParams:{via?:string;tab?:string;n?:string}}) {
  const limit=listLimit(searchParams.n);
  const store=await publicStore(params.slug);
  if(!store) notFound();
  const via=searchParams.via==="invite";
  const path=shopPath(params.slug);
  const viewer=await groupViewer(store,via);
  if(!viewer?.member || viewer.member.blocked) redirect(groupLoginPath(params.slug,via,"my"));
  const key={sellerId:store.sellerId,userId:viewer.user.id};
  const [found,count]=await Promise.all([
    prisma.mallOrder.findMany({where:{groupSellerId:key.sellerId,userId:key.userId},orderBy:{createdAt:"desc"},take:limit+1,
      include:{items:{select:{productName:true,quantity:true}}}}),
    prisma.groupCartItem.count({where:key})
  ]);
  const orders=found.slice(0,limit);
  const query=viewer.coupon?"&via=invite":"";
  const tabs=[{id:"orders",name:"구매 내역", icon:ReceiptText},{id:"shipping",name:"배송 조회",icon:PackageCheck},{id:"coupons",name:"쿠폰 내역",icon:Ticket}];
  const tab=tabs.find(t=>t.id===searchParams.tab)?.id || "orders";
  const shipments=orders.filter(o=>["PAID","PREPARING","SHIPPING","DELIVERED","CONFIRMED"].includes(o.status));
  return <><StoreHeader seller={store.seller} invited={viewer.coupon} member count={count}/><main className="ks-container ks-inner">
    <section className="ks-profile"><div><p className="ks-eyebrow">마이페이지</p><h1>{viewer.user.name || "구매 회원"}님</h1><p>{store.seller.shopName} · {dateText(viewer.member.joinedAt)} 가입</p></div>
      <form action={logout.bind(null,params.slug)}><button>로그아웃</button></form>
    </section>
    <nav className="ks-mytabs" aria-label="마이페이지 메뉴">{tabs.map(({id,name,icon:Icon})=><Link key={id} aria-current={id===tab?"page":undefined} href={path+"/my?tab="+id+query}><Icon size={21}/>{name}</Link>)}</nav>
    {tab==="coupons" ? <section className="ks-box"><h2>공동구매 쿠폰</h2>
      {viewer.member.couponUsedAt ? <p>{dateText(viewer.member.couponUsedAt)} · 셀러 쿠폰 또는 초대 링크로 입장했습니다.</p> : <p>사용한 셀러 쿠폰이 없습니다.</p>}
      <p>{viewer.member.couponUsedAt ? "이 몰에서는 다음 방문에도 쿠폰 입력 없이 공동구매가가 적용돼요." : viewer.coupon ? "현재 방문에 공동구매가가 적용되어 있습니다." : "몰 홈에서 셀러 쿠폰을 입력하면 공동구매가가 적용돼요."}</p>
      {viewer.coupon ? <Link href={path+"?via=invite"}>공동구매 상품 보러 가기 →</Link> : <Link href={path+"#store-coupon"}>쿠폰 입력하러 가기 →</Link>}
    </section> : <section className="ks-box">
      <h2>{tab==="shipping"?"배송 조회":"구매 내역"}</h2>
      {(tab==="shipping"?shipments:orders).length===0 && <p className="ks-empty">표시할 {tab==="shipping"?"배송":"주문"} 내역이 없습니다.</p>}
      {(tab==="shipping"?shipments:orders).map(o=><article key={o.id} className="ks-my-order">
        <div><p>{dateText(o.createdAt)} · {o.orderNumber}</p><b>{o.items.map(i=>i.productName+" × "+i.quantity).join(", ")}</b></div>
        <div><strong>{MALL_ORDER_STATUS_LABEL[o.status]}</strong><p>{o.trackingNo ? [o.courier,o.trackingNo].filter(Boolean).join(" · ") : priceText(Number(o.finalAmount))}</p></div>
        <Link href={path+"/my/orders/"+o.id+(viewer.coupon?"?via=invite":"")}>주문 상세 →</Link>
      </article>)}
      <ShowMore more={found.length>limit} limit={limit} params={{tab,via:viewer.coupon?"invite":undefined}}/>
    </section>}
  </main><StoreFooter seller={store.seller}/></>;
}
