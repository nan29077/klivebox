import { NextRequest, NextResponse } from "next/server";
import { joinGroupStore } from "@/lib/klivebox/groupMembers";
import { publicStore, shopPath, buyerCoupon } from "@/lib/klivebox/group";
import { groupCookieOptions,groupLoginDestination,groupLoginIntent,groupLoginPath,groupOAuthSessionCookie,groupSessionCookie,hasGroupIntent } from "@/lib/klivebox/groupAuth";
import { groupOAuth } from "@/lib/klivebox/groupOAuth";

export async function GET(request:NextRequest,{params}:{params:{slug:string}}) {
  const store=await publicStore(params.slug);
  if (!store) return new NextResponse("몰을 찾을 수 없습니다.",{status:404});
  const invited=request.nextUrl.searchParams.get("via")==="invite" && buyerCoupon(true)===store.coupon;
  const next=request.nextUrl.searchParams.get("next")==="cart"?"cart":"my";
  const product=(request.nextUrl.searchParams.get("product") || "").slice(0,150);
  const jump=(location:string)=>new NextResponse(null,{status:303,headers:{Location:location,"Cache-Control":"no-store"}});
  const userId=(await groupOAuth.auth())?.user?.id;
  if (!userId?.startsWith("klb-shop-oauth-") || !hasGroupIntent(params.slug)) return jump(groupLoginPath(params.slug,invited,next,product));
  const member=await joinGroupStore(store.sellerId,userId,invited);
  const response=jump(member.blocked ? groupLoginPath(params.slug,invited,next,product)+"&error=blocked" : groupLoginDestination(params.slug,invited,next,product));
  response.cookies.set(groupLoginIntent,"",{...groupCookieOptions(shopPath(params.slug)),maxAge:0});
  response.cookies.set(groupOAuthSessionCookie,"",{...groupCookieOptions(),maxAge:0});
  if (!member.blocked) response.cookies.set(groupSessionCookie(store.sellerId,params.slug,userId));
  return response;
}
