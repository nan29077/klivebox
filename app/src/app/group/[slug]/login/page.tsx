import Link from "next/link";
import { siteImage } from "@/lib/klivebox/siteImagery";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { publicStore, shopPath } from "@/lib/klivebox/group";
import { groupCookieOptions,groupLoginIntent,groupLoginPath } from "@/lib/klivebox/groupAuth";
import { groupOAuth, groupProviderReady, groupSocialProviders } from "@/lib/klivebox/groupOAuth";
import { localTestMode } from "@/lib/klivebox/accounts";
import { testLoginEnabled } from "@/lib/testLogin";
import { StoreBrand } from "@/components/klivebox/GroupStoreChrome";

async function enter(slug:string,invited:boolean,next:"cart"|"my",product:string,form:FormData) {
  "use server";
  if (!(await publicStore(slug))) notFound();
  const provider=groupSocialProviders.find(p=>p.key===form.get("provider"));
  if (!provider || !groupProviderReady(provider)) redirect(groupLoginPath(slug,invited,next,product));
  const finish=shopPath(slug)+"/login/complete?next="+next+(invited?"&via=invite":"")+(product?"&product="+encodeURIComponent(product):"");
  cookies().set(groupLoginIntent,slug,{...groupCookieOptions(shopPath(slug)),maxAge:600});
  try { await groupOAuth.signIn(provider.key,{redirectTo:finish}); }
  catch(e) {
    if (!(e instanceof AuthError)) throw e;
    redirect(groupLoginPath(slug,invited,next,product)+"&error=1");
  }
}

export default async function GroupLogin({params,searchParams}:{params:{slug:string};searchParams:{via?:string;next?:string;error?:string;product?:string}}) {
  const store=await publicStore(params.slug);
  if (!store) notFound();
  const test=localTestMode() && await testLoginEnabled();
  const invited=searchParams.via==="invite";
  const next=searchParams.next==="cart"?"cart":"my";
  const product=typeof searchParams.product==="string"?searchParams.product.slice(0,150):"";
  const path=shopPath(params.slug);
  return <section className="ks-auth">
    <div className="ks-auth-photo"><img src={siteImage("group-lane")} alt="공동구매 장터"/></div>
    <div className="ks-auth-sheet">
      <StoreBrand seller={store.seller} href={path+(invited?"?via=invite":"")}/>
      <h1>구매자 로그인</h1><p>처음 로그인하면 {store.seller.shopName} 구매 회원으로 가입됩니다.</p>
      {searchParams.error && <p role="alert">{searchParams.error==="blocked"?"이 몰의 이용이 제한되었습니다.":"로그인을 완료하지 못했습니다. 다시 시도해 주세요."}</p>}
      <form action={enter.bind(null,params.slug,invited,next,product)}>
        {groupSocialProviders.map(p=><button key={p.key} className={"ks-"+p.key} name="provider" value={p.key} disabled={!groupProviderReady(p)}>{p.label}로 계속{!groupProviderReady(p) && <small>연동 준비 중</small>}</button>)}
      </form>
      {test && <form method="post" action={path+"/login/test"}>
        <input type="hidden" name="via" value={invited?"invite":""}/><input type="hidden" name="next" value={next}/><input type="hidden" name="product" value={product}/>
        <button className="ks-test">구매자 테스트 로그인</button>
      </form>}
      <Link href={path+(invited?"?via=invite":"")}>몰 홈으로 돌아가기</Link>
    </div>
  </section>;
}
