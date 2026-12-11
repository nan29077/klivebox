import { prisma } from "@/lib/prisma";
import { eligibleOffers, remaining } from "./campaign";
import { channelPrices, channelUnitPrice } from "./prices";
import { loadMallRates, parseOptions, sellerEffectiveRates } from "@/lib/mall/core";
import { withLinkedStock } from "@/lib/mall/linkedStock";

export async function loadGroupCatalog(sellerId: string, invited: boolean, ids?: string[]) {
  const [list, rates] = await Promise.all([
    prisma.groupListing.findMany({ where:{sellerId,product:{isActive:true}, ...(ids ? {productId:{in:ids}} : {})},
      include:{product:{include:{category:{select:{name:true,id:true}}}}}, orderBy:[{createdAt:"desc"},{productId:"asc"}] }),
    loadMallRates(prisma)
  ]);
  const offers = new Map((await eligibleOffers(prisma,list.flatMap(row=>row.product.linkedProductId ? [row.product.linkedProductId] : []))).map(o=>[o.id,o]));
  const available = list.filter(row=>offers.get(row.product.linkedProductId || "")?.groupEndsAt);
  const [prices, sellerRates, stock, sourceCategories] = await Promise.all([
    channelPrices(prisma,available.map(row=>row.product)),
    sellerEffectiveRates(prisma,sellerId,rates),
    withLinkedStock(available.map(({product:p})=>({id:p.id,soldOut:p.isSoldOut,options:parseOptions(p.options)}))),
    prisma.product.findMany({where:{id:{in:[...offers.keys()]}},select:{id:true,category:{select:{name:true,slug:true}}}})
  ]);
  const stockMap=new Map(stock.map(s=>[s.id,s]));
  const categories=new Map(sourceCategories.map(s=>[s.id,s.category]));
  const now=Date.now();
  return {rates,now,products:available.map(({product:p,createdAt})=>{
    const offer=offers.get(p.linkedProductId!)!;
    const status=stockMap.get(p.id);
    const choices=(status?.options.length ? status.options : [{label:"",extraPrice:0,soldOut:false}]).flatMap(option=>{
      const price=channelUnitPrice(prices.get(p.id),sellerRates.discountRate,invited,option.extraPrice);
      // 화면에서 할인 폭을 보여 주려고 일반가(인터넷 최저가)도 함께 넘긴다.
      const regular=channelUnitPrice(prices.get(p.id),sellerRates.discountRate,false,option.extraPrice);
      return price === null || option.soldOut ? [] : [{label:option.label,price,regular:regular ?? price}];
    });
    const left=remaining(offer);
    const starts=offer.groupStartsAt?.getTime() ?? null;
    const ends=offer.groupEndsAt!.getTime();
    return {id:p.id,name:p.name,brand:p.brandName,image:p.thumbnail,description:p.description,
      category:(p.category && {name:p.category.name,slug:p.category.id}) || categories.get(p.linkedProductId!) || {slug:"uncategorized",name:"기타"},
      shippingFee:Number(p.shippingFee),choices,left,starts,ends,limit:offer.groupLimit || 0,reserved:offer.groupReserved,
      available:!status?.soldOut && left>0 && (starts===null || starts<=now) && ends>now && choices.length>0,createdAt};
  })};
}
export type GroupProduct = Awaited<ReturnType<typeof loadGroupCatalog>>["products"][number];
