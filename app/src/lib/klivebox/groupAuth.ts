import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { shopPath } from "./group";

export const groupLoginIntent = "klb-group-login";
export const groupOAuthSessionCookie = "klb.group.oauth";
export const groupTestCookie = "klb-group-test-browser";
const sessionAge = 60*60*24*14;

export function groupCookieOptions(path = "/") {
  return {path,httpOnly:true,sameSite:"lax" as const,secure:headers().get("x-forwarded-proto")==="https" || process.env.AUTH_URL?.startsWith("https://")===true};
}
export function groupLoginPath(slug:string, invited=false, next?:"cart"|"my", product?:string) {
  const query=new URLSearchParams();
  if (invited) query.set("via","invite");
  if (next) query.set("next",next);
  if (product) query.set("product",product);
  return shopPath(slug)+"/login"+(query.size?"?"+query:"");
}
export function groupLoginDestination(slug:string, invited:boolean, next:"cart"|"my", product:string) {
  const query=new URLSearchParams();
  if (invited) query.set("via","invite");
  if (product) query.set("product",product);
  return shopPath(slug)+(product?"":"/"+next)+(query.size?"?"+query:"");
}
export function hasGroupIntent(slug:string) { return cookies().get(groupLoginIntent)?.value===slug; }

const realmName=(sellerId:string)=>"klb.shop."+createHmac("sha256","klb-shop-cookie").update(sellerId).digest("hex").slice(0,20);
function signature(sellerId:string, payload:string) {
  const secret=process.env.AUTH_SECRET;
  if (!secret) throw new Error("공동구매 몰 세션 서명 키가 필요합니다.");
  return createHmac("sha256",secret).update("shop-session:"+sellerId+":"+payload).digest();
}
export function groupSessionCookie(sellerId:string, slug:string, userId:string|null) {
  const payload=Buffer.from(JSON.stringify({userId,exp:Math.floor(Date.now()/1000)+sessionAge})).toString("base64url");
  return {name:realmName(sellerId),value:userId?payload+"."+signature(sellerId,payload).toString("base64url"):"",
    ...groupCookieOptions(shopPath(slug)),maxAge:userId?sessionAge:0};
}
export function groupSessionBuyer(sellerId:string) {
  const raw=cookies().get(realmName(sellerId))?.value;
  if (!raw || raw.length>500) return null;
  const [payload, encoded, extra]=raw.split(".");
  if (!payload || !encoded || extra!==undefined) return null;
  try {
    const mac=Buffer.from(encoded,"base64url");
    const valid=signature(sellerId,payload);
    if (mac.length!==valid.length || !timingSafeEqual(mac,valid)) return null;
    const value=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    return typeof value.userId==="string" && Number(value.exp)>Date.now()/1000 ? value.userId as string : null;
  } catch { return null; }
}
