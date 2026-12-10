import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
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
  const requestHeaders=headers();
  const forwarded=requestHeaders.get("x-forwarded-host");
  const host=(forwarded || requestHeaders.get("host") || "").toLowerCase();
  const origin=requestHeaders.get("x-forwarded-proto")==="https" && /^[a-z0-9-]+\.trycloudflare\.com$/.test(host)
    ? "https://" + host : process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099";
  const title=store.seller.shopName+" 공동구매 초대";
  return {
    title: {absolute:title}, description:shareSlogan, referrer:"no-referrer",
    openGraph:{type:"website",title,siteName:store.seller.shopName,description:shareSlogan,locale:"ko_KR",
      images:[{url:new URL(shareImage,origin).href,width:1200,height:630,alt:"이웃이 함께 장을 보는 공동구매 시장"}]},
    twitter:{card:"summary_large_image",title,description:shareSlogan,images:[new URL(shareImage,origin).href]},
  };
}
export default async function Page({params}:{params:Params}) {
  const store=await getInvite(params);
  return <section className="ks-auth">
    <div className="ks-auth-photo"><img src={shareImage} alt="공동구매 장터"/></div>
    <div className="ks-auth-sheet"><StoreBrand seller={store.seller} href={shopPath(params.slug)}/><h1>{shareSlogan}</h1>
      <p>{store.seller.shopName}에서 준비한 공동구매로 초대합니다.</p>
      <Link className="ks-button" href={shopPath(params.slug)+"/invite/"+store.coupon} prefetch={false}>공동구매가로 입장</Link>
    </div>
  </section>;
}
