import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicStore } from "@/lib/klivebox/group";
import { findDesign, storeDesigns } from "@/lib/klivebox/storefront";
import { shareImage, shareSlogan } from "@/lib/klivebox/storefrontDisplay";
import "../shop.css";
import "../storefront.css";

export async function generateMetadata({params}:{params:{slug:string}}):Promise<Metadata> {
  const store=await publicStore(params.slug);
  if (!store) return {};
  return {title:{absolute:store.seller.shopName},description:store.seller.shopDescription || shareSlogan,
    icons:{icon:store.seller.shopLogo || shareImage}};
}

export default async function Layout({children,params}:{children:ReactNode;params:{slug:string}}) {
  const store=await publicStore(params.slug);
  if (!store) notFound();
  const color=store.seller.shopThemeColor;
  return <div className="kg-store ks-store" data-design={(findDesign(store.design) ?? storeDesigns[0]).id}
    style={{"--shop-color": color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#387252"} as CSSProperties}>{children}</div>;
}
