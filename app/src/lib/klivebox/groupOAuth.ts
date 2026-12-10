import NextAuth from "next-auth";
import Kakao from "next-auth/providers/kakao";
import Naver from "next-auth/providers/naver";
import Google from "next-auth/providers/google";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { groupOAuthSessionCookie } from "./groupAuth";

export const groupSocialProviders = [
  {key:"kakao", label:"카카오",id:"KAKAO_CLIENT_ID",secret:"KAKAO_CLIENT_SECRET"},
  {key:"naver", label:"네이버",id:"NAVER_CLIENT_ID",secret:"NAVER_CLIENT_SECRET"},
  {key:"google",label:"Google",id:"GOOGLE_CLIENT_ID",secret:"GOOGLE_CLIENT_SECRET"}
] as const;
export function groupProviderReady(provider: typeof groupSocialProviders[number]) {
  return Boolean(process.env[provider.id] && process.env[provider.secret]);
}
const secure = process.env.AUTH_URL?.startsWith("https://")===true;
const sessionOptions={httpOnly:true,sameSite:"lax" as const,path:"/",secure};
const oauthCookie=(part:string)=>({name:"klb.group."+part,options:{...sessionOptions,maxAge:900}});
export const groupOAuth=NextAuth({
  basePath:"/api/group-auth",trustHost:true,secret:process.env.AUTH_SECRET,
  session:{strategy:"jwt",maxAge:600},
  cookies:{
    sessionToken:{name:groupOAuthSessionCookie,options:sessionOptions},
    csrfToken:oauthCookie("csrf"),callbackUrl:oauthCookie("callback"),state:oauthCookie("state"),
    nonce:oauthCookie("nonce"),pkceCodeVerifier:oauthCookie("pkce"),
  },
  providers:groupSocialProviders.filter(groupProviderReady).map(provider=>{
    const config={clientId:process.env[provider.id]!,clientSecret:process.env[provider.secret]!};
    if (provider.key==="kakao") return Kakao({...config,authorization:{
      url:"https://kauth.kakao.com/oauth/authorize",params:{scope:"profile_nickname,profile_image"}
    }});
    if (provider.key==="naver") return Naver(config);
    return Google(config);
  }),
  callbacks:{
    async jwt({token,user,account}) {
      if (!user || !account) return token;
      const key=createHash("sha256").update(account.provider+":"+account.providerAccountId).digest("hex").slice(0,36);
      const id="klb-shop-oauth-"+key;
      await prisma.user.createMany({data:{id,email:key+"@group.klivebox.local",name:user.name?.slice(0,100) || "구매 회원",role:"BUYER",image:user.image},skipDuplicates:true});
      token.sub=id;
      return token;
    },
    async session({session,token}) {
      session.user.id=token.sub || "";
      return session;
    }
  }
});
