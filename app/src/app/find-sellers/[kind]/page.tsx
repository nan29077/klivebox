import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Radio, Search } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { shopPath } from "@/lib/klivebox/group";
import { bannerUrl, findBanner, storeBanners } from "@/lib/klivebox/storefront";
import { channelSlotIds } from "@/lib/liveChannel";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";
import { sellerProfileImage } from "@/lib/sellerLive";
import css from "./sellers.module.css";

const kinds={live:"라이브 셀러 찾기",group:"공동구매 셀러 찾기"} as const;
type Params={kind:string};
export function generateMetadata({params}:{params:Params}):Metadata {
  return {title:kinds[params.kind as keyof typeof kinds] || "셀러 찾기"};
}

export default async function Page({params,searchParams}:{params:Params;searchParams:{q?:string;on?:string;page?:string}}) {
  if (params.kind!=="live" && params.kind!=="group") notFound();
  const isGroup=params.kind==="group";
  const title=kinds[params.kind];
  const path="/find-sellers/"+params.kind;
  const query=typeof searchParams.q==="string" ? searchParams.q.trim().slice(0,70) : "";
  const onAir=!isGroup && searchParams.on==="1";
  const requested=Number(searchParams.page);
  const page=Number.isSafeInteger(requested) ? Math.max(1,Math.min(250,requested)) : 1;
  const [hidden,channels,tests]=await Promise.all([
    isGroup ? [] : influencerOnlyUserIds(),
    isGroup ? [] : channelSlotIds().catch(()=>[] as string[]),
    process.env.NODE_ENV === "production" ? prisma.testAccount.findMany({select:{userId:true}}) : []
  ]);
  const criteria: Prisma.SellerProfileWhereInput={
    isApproved:true,
    user:{isActive:true,role:"SELLER"},
    userId:{notIn:[...hidden,...tests.map(x=>x.userId)]},
    groupStore:isGroup ? {isNot:null} : {is:null},
    ...(isGroup ? {} : {id:{notIn:channels}}),
    ...(onAir ? {liveStreams:{some:{status:"LIVE"}}} : {}),
    ...(query ? {OR:[
      {shopName:{contains:query}},{slug:{contains:query}},{category:{contains:query}},{shopDescription:{contains:query}},
      ...(isGroup ? [{groupListings:{some:{product:{isActive:true,name:{contains:query}}}}}] : [])
    ]} : {})
  };
  const size=24;
  const rows=await prisma.sellerProfile.findMany({where:criteria,skip:(page-1)*size,take:size+1,orderBy:[{totalFans:"desc"},{shopName:"asc"},{id:"asc"}],select:{
    slug:true,shopName:true,shopDescription:true,shopBanner:true,shopLogo:true,category:true,
    user:{select:{avatar:true,image:true}},groupStore:{select:{banner:true}},
    _count:{select:{groupListings:{where:{product:{isActive:true}}}}},
    liveStreams:{where:{status:"LIVE"},orderBy:{startedAt:"desc"},take:1,select:{title:true,shareCode:true,thumbnailImage:true}},
  }});
  const nav=(options:Record<string,string>={})=>{
    const q=new URLSearchParams({...query?{q:query}:{},...onAir?{on:"1"}:{},...options});
    return path+(q.size ? "?"+q : "");
  };
  return <div className={css.shell} data-kind={params.kind}>
    <header><Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo/></Link><Link href="/auth/login">로그인 <ArrowRight size={16}/></Link></header>
    <main>
      <div className={css.hero}>
        <img src={isGroup?"/klivebox/find-group.webp":"/klivebox/find-live.webp"} alt="" fetchPriority="high"/>
        <div><h1>{title}</h1><p>{isGroup ? "상품과 취향을 기준으로 새로운 공동구매 몰을 만나보세요." : "마음에 드는 셀러의 샵을 둘러보고 진행 중인 방송을 시청하세요."}</p></div>
      </div>
      <div className={css.container}>
        <nav className={css.tabs} aria-label="셀러 종류"><Link href="/find-sellers/live" aria-current={!isGroup?"page":undefined}>라이브 셀러</Link><Link href="/find-sellers/group" aria-current={isGroup?"page":undefined}>공동구매 셀러</Link></nav>
        <form className={css.search} action={path}><Search size={20} aria-hidden="true"/><input aria-label="셀러 검색" type="search" name="q" placeholder={isGroup?"몰 이름·카테고리·상품 검색":"샵 이름·셀러 검색"} maxLength={70} defaultValue={query}/>
          {onAir && <input type="hidden" name="on" value="1"/>}<button>검색</button></form>
        {!isGroup && <div className={css.filters}><Link href={nav({on:"0"})} aria-current={!onAir?"page":undefined}>전체 셀러</Link><Link href={nav({on:"1"})} aria-current={onAir?"page":undefined}><Radio size={17}/> 방송 중</Link></div>}
        {rows.length===0 && <p className={css.empty}>{query ? "검색 결과가 없습니다. 이름이나 상품 검색어를 바꿔 보세요." : onAir ? "현재 방송 중인 셀러가 없습니다." : "등록된 셀러가 없습니다."}</p>}
        <div className={css.grid}>{rows.slice(0,size).map(s=>{
          const live=s.liveStreams[0];
          const to=isGroup ? shopPath(s.slug) : "/shop/"+encodeURIComponent(s.slug);
          const cover=isGroup ? bannerUrl((findBanner(s.groupStore?.banner) ?? storeBanners[0]).id) : live?.thumbnailImage || s.shopBanner || "/klivebox/find-live.webp";
          const logo=sellerProfileImage(s);
          return <article className={css.card} key={s.slug}>
            <Link className={css.cover} href={to} aria-label={s.shopName+" 샵 열기"}><img alt="" loading="lazy" src={cover}/>{live && <span><Radio size={14}/> 방송 중</span>}</Link>
            <div className={css.cardBody}><div className={css.identity}>{logo && <img src={logo} alt="" loading="lazy"/>}<div><h2>{s.shopName}</h2>{s.category && <p>{s.category}</p>}</div></div>
              {s.shopDescription && <p className={css.description}>{s.shopDescription}</p>}
              {isGroup && <p className={css.info}>공동구매 상품 {s._count.groupListings}개</p>}
              {live && <p className={css.info}>{live.title}</p>}
              <div className={css.actions}><Link href={to}>{isGroup?"분양몰 보기":"셀러 샵 보기"}<ArrowRight size={16}/></Link>
                {live && <Link href={"/live/"+encodeURIComponent(live.shareCode)}>방송 시청 <ArrowRight size={16}/></Link>}
              </div>
            </div>
          </article>;
        })}</div>
        {(page>1 || rows.length>size) && <nav className={css.pages} aria-label="검색 결과 페이지">
          {page>1 && <Link href={nav({page:String(page-1)})}>이전</Link>}<span>{page} 페이지</span>
          {rows.length>size && <Link href={nav({page:String(page+1)})}>다음</Link>}
        </nav>}
      </div>
    </main>
  </div>;
}
