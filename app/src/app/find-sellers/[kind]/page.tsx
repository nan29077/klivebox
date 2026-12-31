import { firstParams } from "@/lib/firstParams";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Radio } from "lucide-react";
import SubPageHeader, { SubPageGuide } from "@/components/klivebox/SubPageHeader";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import SellerFinder, { readFinderQuery } from "@/components/klivebox/SellerFinder";
import { siteImage } from "@/lib/klivebox/siteImagery";
import { shareCard } from "@/lib/klivebox/shareMetadata";
import css from "./sellers.module.css";

const kinds={live:"라이브 셀러 찾기",group:"공동구매 셀러 찾기"} as const;
type Params={kind:string};
export function generateMetadata({params}:{params:Params}):Metadata {
  const title = kinds[params.kind as keyof typeof kinds] || "셀러 찾기";
  return { title, ...shareCard(title, params.kind === "group" ? "취향이 닮은 작은 몰에서 공동구매를 만나요." : "오늘의 방송과 라이브 셀러를 찾아보세요.") };
}

export default async function Page({params,searchParams}:{params:Params;searchParams:{q?:string;on?:string;page?:string}}) {
  searchParams = firstParams(searchParams);
  if (params.kind!=="live" && params.kind!=="group") notFound();
  const isGroup=params.kind==="group";
  const title=kinds[params.kind];
  const path="/find-sellers/"+params.kind;
  const finder=await readFinderQuery(params.kind,searchParams);
  const {total,onAirCount}=finder;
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
        <SellerFinder data={finder} path={path}/>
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
