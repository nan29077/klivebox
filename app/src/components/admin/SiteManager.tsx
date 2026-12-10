"use client";
import { useState } from "react";
import SocialLinksManager from "@/components/admin/SocialLinksManager";
import FooterManager from "@/components/admin/FooterManager";
import FooterContentManager from "@/components/admin/FooterContentManager";
import FaviconManager from "@/components/admin/FaviconManager";
import ShopPolicyManager from "@/components/admin/ShopPolicyManager";
import SiteImageryManager from "@/components/admin/SiteImageryManager";
import type { LandingImages } from "@/lib/klivebox/siteImagery";
import MainConceptManager from "@/components/admin/MainConceptManager";
import type { MainConcept } from "@/lib/klivebox/mainConcept";
import type { SocialLinks } from "@/lib/featureFlags";
import type { FooterSettings } from "@/lib/settings";

const tabs=[
  {id:"concept",title:"메인 콘셉트 관리"},{id:"imagery",title:"메인 페이지 이미지 수정"},{id:"favicon",title:"파비콘"},{id:"social",title:"소셜 링크"},
  {id:"footer",title:"사업자·푸터 정보"},{id:"footer-content",title:"약관·푸터 콘텐츠"},{id:"policy",title:"셀러샵 정책"}
] as const;

export default function SiteManager({concept,images,initialSocialLinks,initialFooterSettings}:{
  concept:MainConcept;images:LandingImages;initialSocialLinks:SocialLinks;initialFooterSettings:FooterSettings
}) {
  const [tab,setTab]=useState<typeof tabs[number]["id"]>("concept");
  return <div>
    <h1 className="text-xl font-bold">K 라이브 박스 사이트 관리</h1>
    <nav className="mb-5 mt-3 flex gap-2 overflow-x-auto border-b" aria-label="사이트 관리 메뉴">
      {tabs.map(item=><button type="button" key={item.id} onClick={()=>setTab(item.id)} aria-pressed={tab===item.id}
        className={"whitespace-nowrap border-b-2 px-3 py-3 text-sm "+(tab===item.id?"border-gray-900 font-bold":"border-transparent text-gray-500")}>{item.title}</button>)}
    </nav>
    <div hidden={tab!=="concept"}><MainConceptManager initial={concept}/></div>
    <div hidden={tab!=="imagery"}><SiteImageryManager kind="landing" initial={images}/></div>
    {tab==="favicon"&&<FaviconManager/>}
    {tab==="social"&&<SocialLinksManager initialLinks={initialSocialLinks}/>}
    {tab==="footer"&&<FooterManager initialSettings={initialFooterSettings}/>}
    {tab==="footer-content"&&<FooterContentManager/>}
    {tab==="policy"&&<ShopPolicyManager/>}
  </div>;
}
