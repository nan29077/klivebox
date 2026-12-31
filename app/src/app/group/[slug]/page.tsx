import { firstParams } from "@/lib/firstParams";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { shareCard } from "@/lib/klivebox/shareMetadata";
import { notFound } from "next/navigation";
import { BadgePercent, Search } from "lucide-react";
import { kstWeekStart } from "@/lib/adminKpi/compute";
import { prisma } from "@/lib/prisma";
import { buyerCoupon, publicStore, shopPath } from "@/lib/klivebox/group";
import { getGroupFeatured } from "@/lib/klivebox/groupFeatured";
import { groupViewer } from "@/lib/klivebox/groupMembers";
import { groupLoginPath } from "@/lib/klivebox/groupAuth";
import { loadGroupCatalog, type GroupProduct } from "@/lib/klivebox/groupCatalog";
import StoreCover from "@/components/klivebox/StoreCover";
import { findBanner, storeBanners } from "@/lib/klivebox/storefront";
import { priceText, shareImage, shareSlogan } from "@/lib/klivebox/storefrontDisplay";
import { StoreHeader, StoreFooter, StoreQuickMenu, StoreWelcome } from "@/components/klivebox/GroupStoreChrome";
import CampaignStatus, { RefreshOffers } from "@/components/klivebox/CampaignStatus";
import { CategoryTiles, EmptyStore, HowItWorks, ProductCard, SellerIntro, StoreFaq, StoreHighlights, StoreSpotlight, discountRate } from "@/components/klivebox/GroupStoreSections";
import Checkout from "./checkout";
import { changeCart, submitGroupOrder } from "./cart-actions";
import { redeemCoupon } from "../actions";

export async function generateMetadata({params}:{params:{slug:string}}):Promise<Metadata> {
  const store=await publicStore(params.slug);
  if (!store) return {};
  const title=store.seller.shopName;
  return { title: { absolute: title }, ...shareCard(title, shareSlogan, shareImage, title) };
}

export default async function Page({params,searchParams}:{
  params:{slug:string};searchParams:{via?:string;product?:string;error?:string;category?:string;q?:string}
}) {
  searchParams = firstParams(searchParams);
  const store=await publicStore(params.slug);
  if (!store) notFound();
  const path=shopPath(params.slug);
  const entered=buyerCoupon(searchParams.via==="invite")===store.coupon;
  const viewer=await groupViewer(store,entered);
  // 쿠폰을 쓴 회원은 쿠폰 입력 없이도 공동구매가로 본다.
  const invited=entered || Boolean(viewer?.coupon);
  const [catalog, featuredId]=await Promise.all([loadGroupCatalog(store.sellerId,invited),getGroupFeatured(store.sellerId)]);
  const {products, now, rates}=catalog;
  const member=Boolean(viewer?.member && !viewer.member.blocked);
  const count=member ? await prisma.groupCartItem.count({where:{sellerId:store.sellerId,userId:viewer!.user.id}}) : 0;
  const query=typeof searchParams.q === "string" ? searchParams.q.trim().slice(0,70) : "";
  const category=searchParams.category || "";
  const categories=[...new Map(products.map(p=>[p.category.slug,p.category.name])).entries()].sort((a,b)=>a[1].localeCompare(b[1],"ko"));
  const href=(values:Record<string,string>={})=>{
    const q=new URLSearchParams(invited ? {via:"invite",...values} : values);
    return path+(q.size ? "?"+q : "");
  };
  const selected=products.find(p=>p.id===searchParams.product);
  if(searchParams.product&&!selected) notFound();
  const nextStart = (selected ? [selected] : products).reduce<number | undefined>((soonest, product) => (
    product.starts !== null && product.starts > now && (soonest === undefined || product.starts < soonest) ? product.starts : soonest
  ), undefined);
  const navigated=Boolean(category||query);
  const filtered=products.filter(p=>(!category||p.category.slug===category)&&(!query||[p.name,p.brand,p.category.name].join(" ").toLowerCase().includes(query.toLowerCase())));
  const active=products.filter(p=>p.available);
  const weeklyOrders = !selected && !navigated && active.length ? await prisma.mallOrderItem.groupBy({
    by: ["productId"], where: { productId: { in: active.map(product=>product.id) }, order: {
      groupSellerId: store.sellerId, paidAt: { gte: kstWeekStart(new Date(now)) }, status: { in: ["PAID","PREPARING","SHIPPING","DELIVERED","CONFIRMED"] }
    } },
    _sum: { quantity: true }, orderBy: [{ _sum: { quantity: "desc" } }, { productId: "asc" }], take: 4,
  }) : [];
  const byId = new Map(active.map(product=>[product.id,product]));
  const weekly = weeklyOrders.flatMap(({productId})=>{const product=byId.get(productId);return product ? [product] : [];});
  const today=[...active].sort((a,b)=>a.ends-b.ends).slice(0,4);
  const deals=[...active].sort((a,b)=>discountRate(b)-discountRate(a)||a.ends-b.ends).slice(0,4);
  const featured=active.find(product=>product.id===featuredId) ?? active[0];
  const banner=findBanner(store.banner) ?? storeBanners[0];
  return <>
    <StoreHeader seller={store.seller} invited={invited} member={member} count={count}/>
    <StoreQuickMenu seller={store.seller} invited={invited} member={member} count={count}/>
    <main>
      {(!selected && products.length>0 || nextStart!==undefined) && <RefreshOffers nextStart={nextStart}/>}
      {!selected && !navigated && <><StoreCover banner={banner.id}/><StoreWelcome seller={store.seller} invited={invited} member={member} count={count}/></>}
      <div className="ks-container">
        {!selected && !navigated && featured && <StoreSpotlight product={featured} href={href({product:featured.id})} now={now} invited={invited}/>}
        {!selected && !navigated && products.length>0 && <StoreHighlights products={products} now={now} freeShipping={rates.freeShippingThreshold} invited={invited}/>}
        <div className="ks-coupon" id="store-coupon">
          <div><BadgePercent size={22}/><span>{invited ? "공동구매가 적용 중" : "셀러에게 받은 쿠폰이 있나요?"}</span></div>
          {invited ? <p>이 몰의 공동구매가를 확인하세요.</p> : <form action={redeemCoupon}><input name="code" aria-label="셀러 쿠폰" placeholder="쿠폰 코드 입력" maxLength={32} required/><input type="hidden" name="slug" value={params.slug}/><button>적용</button></form>}
          {searchParams.error && <p role="alert">이 몰에서 사용할 수 있는 쿠폰을 확인해 주세요.</p>}
        </div>
        {!selected && <div className="ks-shop-nav" id="shop-list"><nav aria-label="상품 카테고리">
          <Link aria-current={!category?"page":undefined} href={href(query ? {q:query} : {})+"#shop-list"}>전체 상품</Link>
          {categories.map(([slug,name])=><Link key={slug} aria-current={category===slug?"page":undefined} href={href(query?{category:slug,q:query}:{category:slug})+"#shop-list"}>{name}</Link>)}
        </nav><form action={path}><Search size={18}/><input name="q" placeholder="상품·브랜드 검색" aria-label="상품·브랜드 검색" defaultValue={query} maxLength={70}/>
          {invited && <input type="hidden" name="via" value="invite"/>}{category && <input type="hidden" name="category" value={category}/>}<button>검색</button></form></div>}
        {selected ? <div className="ks-detail">
          <Link className="ks-back" href={href()+"#shop-list"}>← 상품 목록</Link>
          <img className="ks-detail-image" src={selected.image || "/no-image.png"} alt={selected.name}/>
          <div><p className="ks-eyebrow">{selected.category.name}{selected.brand ? " / "+selected.brand : ""}</p><h1>{selected.name}</h1>
            {selected.description && <p className="ks-description">{selected.description.replace(/<[^>]*>/g," ").slice(0,600)}</p>}
            <p className="ks-price">{invited && discountRate(selected)>0 && <em>{discountRate(selected)}%</em>}{selected.choices.length>0 ? priceText(selected.choices[0].price) : "가격 확인 중"} {invited && discountRate(selected)>0 && <s>{priceText(selected.choices[0].regular)}</s>} <small>{invited?"공동구매가":"일반가"}</small></p>
            {!invited && selected.available && <p className="ks-hint">셀러에게 받은 쿠폰으로 입장하면 공동구매가로 구매할 수 있어요.</p>}
            <CampaignStatus limit={selected.limit} reserved={selected.reserved} starts={selected.starts} ends={selected.ends} initialNow={now}/>
            {!selected.available ? <p className="ks-empty">{nextStart !== undefined ? "공동구매가 시작되면 구매할 수 있습니다." : "현재 주문할 수 없는 상품입니다."}</p> : !member ? <Link className="ks-button" href={groupLoginPath(params.slug,invited,"cart",selected.id)}>로그인하고 구매하기</Link> :
              <><form className="ks-cart-inline" action={changeCart.bind(null,params.slug,invited,selected.id,"add")}>
                {selected.choices[0].label && <label>옵션<select name="option">{selected.choices.map(o=><option key={o.label} value={o.label}>{o.label} · {priceText(o.price)}</option>)}</select></label>}
                <label>수량<input defaultValue={1} type="number" name="quantity" min={1} max={Math.min(selected.left,999)} required/></label><button className="ks-button">장바구니 담기</button>
              </form><details className="ks-direct"><summary>바로 구매</summary><Checkout action={submitGroupOrder.bind(null,params.slug,invited,randomUUID(),selected.id)} choices={selected.choices} maxQuantity={selected.left} ends={selected.ends} rates={rates} shippingFee={selected.shippingFee}/></details></>}
          </div>
        </div> : <>
          {!navigated && <Grid id="store-today" title="오늘의 공동구매" subtitle="마감이 가까운 공동구매부터 확인하세요." products={today} now={now} href={p=>href({product:p.id})} invited={invited} emptyText="다음 공동구매를 준비하고 있어요."/>}
          {!navigated && <Grid id="store-week" title="이번 주 인기 공동구매" subtitle="이번 주 이 몰에서 결제된 수량을 기준으로 소개해요." products={weekly} now={now} href={p=>href({product:p.id})} invited={invited} ranked emptyText="이번 주 인기 상품을 집계하고 있어요."/>}
          {!navigated && <CategoryTiles products={active} href={slug=>href({category:slug})+"#shop-list"}/>}
          {!navigated && invited && new Set(active.map(discountRate)).size>1 && <Grid title="할인 폭이 큰 상품" subtitle="일반가 대비 공동구매가 할인이 큰 순서예요." products={deals} now={now} href={p=>href({product:p.id})} invited={invited}/>}
          <Grid title={categories.find(c=>c[0]===category)?.[1] || (query?"검색 결과":"전체 공동구매")} products={filtered} now={now} href={p=>href({product:p.id})} invited={invited} empty={!navigated && products.length===0 ? store.seller.shopName : undefined}/>
          {!navigated && <HowItWorks invited={invited}/>}
          {!navigated && <SellerIntro seller={store.seller} invited={invited} member={member} loginHref={groupLoginPath(params.slug,invited,"my")}/>}
          {!navigated && <StoreFaq freeShipping={rates.freeShippingThreshold}/>}
        </>}
      </div>
    </main>
    <StoreFooter seller={store.seller}/>
  </>;
}

function Grid({id,title,subtitle,products,now,href,invited,ranked,empty,emptyText}:{id?:string;title:string;subtitle?:string;products:GroupProduct[];now:number;href:(p:GroupProduct)=>string;invited:boolean;ranked?:boolean;empty?:string;emptyText?:string}) {
  return <section id={id} className="ks-section"><div className="ks-section-head"><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
    {products.length===0 ? (empty ? <EmptyStore name={empty}/> : <p className="ks-empty">{emptyText || "표시할 상품이 없습니다."}</p>) :
      <div className="ks-grid">{products.map((p,i)=><ProductCard key={p.id} product={p} now={now} href={href(p)} invited={invited} rank={ranked?i+1:undefined}/>)}</div>}
  </section>;
}
