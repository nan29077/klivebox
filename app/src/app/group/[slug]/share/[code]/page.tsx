import type { Metadata } from "next";
import { shareCard } from "@/lib/klivebox/shareMetadata";
import { notFound } from "next/navigation";
import Link from "next/link";
import { siteImage } from "@/lib/klivebox/siteImagery";
import { publicStore, shopPath } from "@/lib/klivebox/group";
import { StoreBrand } from "@/components/klivebox/GroupStoreChrome";
import { shareImage, shareSlogan } from "@/lib/klivebox/storefrontDisplay";

type Params = { slug:string; code:string };
async function getInvite(params:Params) {
  const store=await publicStore(params.slug);
  if (!store || store.coupon!==params.code.toUpperCase()) notFound();
  return store;
}

export async function generateMetadata({params}:{params:Params}):Promise<Metadata> {
  const store=await getInvite(params);
  const title = store.seller.shopName + " 공동구매 초대";
  return { ...shareCard(title, shareSlogan, shareImage, store.seller.shopName), title: { absolute: title }, referrer: "no-referrer" };
}
export default async function Page({params}:{params:Params}) {
  const store=await getInvite(params);
  return <section className="ks-auth">
    <div className="ks-auth-photo"><img src={siteImage("market-day")} alt="미니어처 공동구매 장터"/></div>
    <div className="ks-auth-sheet"><StoreBrand seller={store.seller} href={shopPath(params.slug)}/><h1>{shareSlogan}</h1>
      <p>{store.seller.shopName}에서 준비한 공동구매로 초대합니다.</p>
      <Link className="ks-button" href={shopPath(params.slug)+"/invite/"+store.coupon} prefetch={false}>공동구매가로 입장</Link>
    </div>
  </section>;
}
