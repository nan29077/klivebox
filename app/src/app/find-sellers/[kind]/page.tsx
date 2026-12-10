import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Radio, Search } from "lucide-react";
import SubPageHeader, { SubPageGuide } from "@/components/klivebox/SubPageHeader";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import { siteImage } from "@/lib/klivebox/siteImagery";
import { shareCard } from "@/lib/klivebox/shareMetadata";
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
  const title = kinds[params.kind as keyof typeof kinds] || "셀러 찾기";
  return { title, ...shareCard(title, params.kind === "group" ? "취향이 닮은 작은 몰에서 공동구매를 만나요." : "오늘의 방송과 라이브 셀러를 찾아보세요.") };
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
  const [rows,total,onAirCount]=await Promise.all([prisma.sellerProfile.findMany({where:criteria,skip:(page-1)*size,take:size+1,orderBy:[{totalFans:"desc"},{shopName:"asc"},{id:"asc"}],select:{
    slug:true,shopName:true,shopDescription:true,shopBanner:true,shopLogo:true,category:true,
    user:{select:{avatar:true,image:true}},groupStore:{select:{banner:true}},
    _count:{select:{groupListings:{where:{product:{isActive:true}}}}},
    liveStreams:{where:{status:"LIVE"},orderBy:{startedAt:"desc"},take:1,select:{title:true,shareCode:true,thumbnailImage:true}},
  }}),
    prisma.sellerProfile.count({where:{...criteria,OR:undefined,liveStreams:undefined}}),
    isGroup ? Promise.resolve(0) : prisma.sellerProfile.count({where:{...criteria,OR:undefined,liveStreams:{some:{status:"LIVE"}}}}),
  ]);
  const nav=(options:Record<string,string>={})=>{
    const q=new URLSearchParams({...query?{q:query}:{},...onAir?{on:"1"}:{},...options});
    return path+(q.size ? "?"+q : "");
  };
  return <div className={css.shell} data-kind={params.kind}>
    <SubPageHeader floor={isGroup?"3F":"2F"} title={title} current={path}/>
    <main>
      <div className={css.hero}>
        <img src={siteImage(isGroup ? "group-lane" : "live-lane")} alt="" fetchPriority="high"/>
        <div><span className={css.floor}>{isGroup?"3F":"2F"}</span><h1>{title}</h1><p>{isGroup ? "상품과 취향을 기준으로 새로운 공동구매 몰을 만나보세요." : "마음에 드는 셀러의 샵을 둘러보고 진행 중인 방송을 시청하세요."}</p>
          <ul className={css.stats}>
            <li><b>{total.toLocaleString()}</b>{isGroup?"공동구매 몰":"라이브 셀러"}</li>
            {isGroup ? <li><b>쿠폰</b>셀러 전용 공동구매가</li> : <li><b>{onAirCount.toLocaleString()}</b>지금 방송 중</li>}
          </ul>
          <div className={css.heroActions}>
            {isGroup ? <><Link href="/group" className={css.primary}>셀러 쿠폰 입장 <ArrowRight size={16}/></Link><Link href="/auth/register?for=business&role=SELLER">공동구매 셀러로 입점</Link></>
              : <><Link href="/live" className={css.primary}><Radio size={16}/> 지금 방송 보기</Link><Link href="/auth/register?for=business&role=SELLER">라이브 셀러로 입점</Link></>}
          </div>
        </div>
      </div>
      <div className={css.container}>
        <nav className={css.tabs} aria-label="셀러 종류"><Link href="/find-sellers/live" aria-current={!isGroup?"page":undefined}>라이브 셀러</Link><Link href="/find-sellers/group" aria-current={isGroup?"page":undefined}>공동구매 셀러</Link></nav>
        <form className={css.search} action={path}><Search size={20} aria-hidden="true"/><input aria-label="셀러 검색" type="search" name="q" placeholder={isGroup?"몰 이름·카테고리·상품 검색":"샵 이름·셀러 검색"} maxLength={70} defaultValue={query}/>
          {onAir && <input type="hidden" name="on" value="1"/>}<button>검색</button></form>
        {!isGroup && <div className={css.filters}><Link href={nav({on:"0"})} aria-current={!onAir?"page":undefined}>전체 셀러</Link><Link href={nav({on:"1"})} aria-current={onAir?"page":undefined}><Radio size={17}/> 방송 중</Link></div>}
        <div className={css.resultsHead}><h2>{query ? `‘${query}’ 검색 결과` : onAir ? "지금 방송 중인 셀러" : isGroup ? "셀러의 공동구매 쇼룸" : "라이브 셀러 쇼룸"}</h2><p>{isGroup ? "셀러의 몰에서 진행 중인 상품과 공동구매 일정을 확인하세요." : "방송 중인 셀러는 라이브로, 다른 셀러는 샵으로 안내해요."}</p></div>
        {rows.length===0 && <p className={css.empty}>{query ? "검색 결과가 없습니다. 이름이나 상품 검색어를 바꿔 보세요." : onAir ? "현재 방송 중인 셀러가 없습니다." : "등록된 셀러가 없습니다."}</p>}
        <div className={css.grid}>{rows.slice(0,size).map(s=>{
          const live=s.liveStreams[0];
          // 라이브 셀러: 방송 중이면 라이브 커머스 입구(/live/코드), 아니면 셀러샵. 공구 셀러: 그 셀러의 공구몰.
          const to=isGroup ? shopPath(s.slug) : live ? "/live/"+encodeURIComponent(live.shareCode) : "/shop/"+encodeURIComponent(s.slug);
          const cover=isGroup ? bannerUrl((findBanner(s.groupStore?.banner) ?? storeBanners[0]).id) : live?.thumbnailImage || s.shopBanner || siteImage("live-lane", true);
          const logo=sellerProfileImage(s);
          const cta=isGroup ? "공구몰 입장하기" : live ? "라이브 입장하기" : "셀러샵 보기";
          return <Link className={css.card} key={s.slug} href={to} data-live={live ? "1" : undefined} aria-label={s.shopName+" "+cta}>
            <span className={css.cover}><img alt="" loading="lazy" src={cover}/>
              {live ? <span className={css.liveBadge}><Radio size={13}/> LIVE</span> : isGroup ? <span className={css.groupBadge}>공구 {s._count.groupListings}개</span> : null}
            </span>
            <span className={css.cardBody}>
              <span className={css.identity}>
                <span className={css.avatar}>{logo ? <img src={logo} alt="" loading="lazy"/> : s.shopName.slice(0,1)}</span>
                <span><strong>{s.shopName}</strong>{s.category && <small>{s.category}</small>}</span>
              </span>
              {live ? <span className={css.description}>지금 방송 중 · {live.title}</span> : s.shopDescription ? <span className={css.description}>{s.shopDescription}</span> : <span className={css.description}>{isGroup ? "셀러가 고른 공동구매 상품을 공구가로 만나보세요." : "셀러가 고른 상품과 다음 방송을 셀러샵에서 확인하세요."}</span>}
              <span className={css.cta}>{cta}<ArrowRight size={16}/></span>
            </span>
          </Link>;
        })}</div>
        {(page>1 || rows.length>size) && <nav className={css.pages} aria-label="검색 결과 페이지">
          {page>1 && <Link href={nav({page:String(page-1)})}>이전</Link>}<span>{page} 페이지</span>
          {rows.length>size && <Link href={nav({page:String(page+1)})}>다음</Link>}
        </nav>}
        {isGroup ? <SubPageGuide eyebrow="How it works" title="공동구매는 이렇게 이용해요"
          steps={[
            {title:"셀러 몰 고르기",text:"마음에 드는 공동구매 몰을 둘러보거나, 셀러에게 받은 쿠폰 코드로 바로 입장해요."},
            {title:"몰 회원으로 로그인",text:"처음 로그인하면 그 셀러 몰의 회원이 돼요. 추천 링크나 쿠폰으로 입장하면 공동구매가가 열려요."},
            {title:"마감 전에 주문",text:"최고관리자가 배정한 수량과 마감 시간을 확인하고 주문하세요. 주문과 배송은 몰의 마이페이지에서 확인해요."},
          ]}
          actions={[{href:"/group",label:"쿠폰 코드 입력",primary:true},{href:"/find-sellers/live",label:"라이브 셀러 보기"},{href:"/auth/register?for=business&role=SELLER",label:"공동구매 셀러로 입점"}]}/>
        : <SubPageGuide eyebrow="How it works" title="라이브 셀러와 이렇게 만나요"
          steps={[
            {title:"셀러 샵 둘러보기",text:"셀러가 고른 상품과 라이브 판매가를 셀러 샵에서 먼저 확인해요."},
            {title:"방송에서 바로 구매",text:"방송 중 표시가 있는 셀러는 시청 화면에서 상품을 보며 바로 주문할 수 있어요."},
            {title:"구독하고 알림 받기",text:"마음에 드는 셀러를 구독해 두면 다음 방송과 혜택을 놓치지 않아요."},
          ]}
          actions={[{href:"/live",label:"지금 방송 보기",primary:true},{href:"/find-sellers/group",label:"공동구매 셀러 보기"},{href:"/auth/register?for=business&role=SELLER",label:"라이브 셀러로 입점"}]}/>}
        <ShowroomLinks current={path}/>
      </div>
    </main>
  </div>;
}
