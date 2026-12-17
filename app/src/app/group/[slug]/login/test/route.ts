import { randomUUID, createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { localTestMode } from "@/lib/klivebox/accounts";
import { testLoginEnabled } from "@/lib/testLogin";
import { prisma } from "@/lib/prisma";
import { buyerCoupon, publicStore } from "@/lib/klivebox/group";
import { groupCookieOptions, groupLoginDestination, groupLoginPath, groupSessionCookie, groupTestCookie } from "@/lib/klivebox/groupAuth";
import { joinGroupStore } from "@/lib/klivebox/groupMembers";

export async function POST(request:NextRequest,{params}:{params:{slug:string}}) {
  if (!localTestMode() || !(await testLoginEnabled())) return new NextResponse(null,{status:404});
  const site=request.headers.get("sec-fetch-site");
  if (site && site!=="same-origin" && site!=="none") return new NextResponse(null,{status:403});
  const store=await publicStore(params.slug);
  if (!store) return new NextResponse(null,{status:404});
  const fields=await request.formData();
  const invited=fields.get("via")==="invite" && buyerCoupon(true)===store.coupon;
  const next=fields.get("next")==="cart"?"cart":"my";
  const product=String(fields.get("product") || "").slice(0,150);
  const cookie=request.cookies.get(groupTestCookie)?.value;
  const browser=cookie && /^[0-9a-f-]{36}$/i.test(cookie) ? cookie : randomUUID();
  const id="klb-shop-test-"+createHash("sha256").update(store.sellerId+":"+browser).digest("hex").slice(0,36);
  await prisma.user.createMany({data:{id,email:id+"@klivebox.test",name:"공동구매 몰 테스트 구매자",role:"BUYER"},skipDuplicates:true});
  await prisma.testAccount.createMany({data:{userId:id,label:"공동구매 몰 테스트 구매자"},skipDuplicates:true});
  const member=await joinGroupStore(store.sellerId,id,invited);
  const location=member.blocked ? groupLoginPath(params.slug,invited,next,product)+"&error=blocked" : groupLoginDestination(params.slug,invited,next,product);
  const response=new NextResponse(null,{status:303,headers:{Location:location,"Cache-Control":"no-store"}});
  response.cookies.set(groupTestCookie,browser,{...groupCookieOptions(),maxAge:14*24*3600});
  if (!member.blocked) response.cookies.set(groupSessionCookie(store.sellerId,params.slug,id));
  return response;
}
