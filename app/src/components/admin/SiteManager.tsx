"use client";
import { useState } from "react";
import { Building2, FileText, ImageIcon, Landmark, Link2, PanelsTopLeft, Store } from "lucide-react";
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
  {id:"concept",title:"메인 콘셉트 관리",icon:PanelsTopLeft},
  {id:"imagery",title:"메인 페이지 이미지 수정",icon:ImageIcon},
  {id:"favicon",title:"파비콘",icon:Landmark},
  {id:"social",title:"소셜 링크",icon:Link2},
  {id:"footer",title:"사업자·푸터 정보",icon:Building2},
  {id:"footer-content",title:"약관·푸터 콘텐츠",icon:FileText},
  {id:"policy",title:"셀러샵 정책",icon:Store}
] as const;

export default function SiteManager({concept,images,initialSocialLinks,initialFooterSettings}:{
  concept:MainConcept;images:LandingImages;initialSocialLinks:SocialLinks;initialFooterSettings:FooterSettings
}) {
  const [tab,setTab]=useState<typeof tabs[number]["id"]>("concept");
  return <div>
    <h1 className="text-xl font-bold">K 라이브 박스 사이트 관리</h1>
    <nav className="relative z-[13] mb-5 mt-3 grid grid-cols-6 auto-rows-fr gap-1.5 rounded-2xl bg-slate-100 p-1.5 md:flex md:flex-wrap md:gap-1 md:rounded-none md:border-b md:bg-transparent md:p-0" aria-label="사이트 관리 메뉴">
      {tabs.map(({id,title,icon:Icon}, index) => (
        <button type="button" key={id} onClick={()=>setTab(id)} aria-pressed={tab===id}
          className={`${index < 4 ? "col-span-3" : "col-span-2"} flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border-2 px-0.5 py-1 text-[clamp(11px,3.2vw,13px)] font-semibold leading-tight tracking-tight transition-colors md:min-h-11 md:rounded-none md:border-0 md:border-b-2 md:px-3 md:py-3 md:text-sm ${tab===id
            ? "border-brand-200 bg-white text-brand-600 shadow-sm md:border-gray-900 md:font-bold md:text-gray-900 md:shadow-none"
            : "border-transparent text-gray-500 hover:text-gray-800"}`}>
          <Icon size={16} aria-hidden="true" className="md:hidden" />
          <span className="break-keep">{title}</span>
        </button>
      ))}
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
