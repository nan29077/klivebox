"use client";
import { notifyBrandChange } from "@/components/shared/BrandProvider";
import { brandTone, brandUrl } from "@/lib/klivebox/brand";
import { useEffect, useRef, useState } from "react";
import { Building2,ExternalLink,ImageIcon,Layers3, Store } from "lucide-react";
import { buildingV2Designs, buildingV2Image } from "@/lib/klivebox/buildingV2";
import { buildingDesigns, facadeImage, sideScenes, sideImage, type MainConcept } from "@/lib/klivebox/mainConcept";
import { saveMainConcept } from "@/lib/klivebox/saveMainConcept";
import { regularDesigns, regularDesign, regularImage, previewUrl } from "@/lib/klivebox/regular";

const layouts = [
  {id:"scroll",name:"스크롤형",text:"전체 화면 섹션 8개",Icon:Layers3},
  {id:"regular",name:"일반형",text:"계절·분위기별 시안 10종",Icon:ImageIcon},
  {id:"building",name:"건물형",text:"외관과 PC 배경을 조합",Icon:Building2},
  {id:"building-v2",name:"건물형 버전 2",text:"풍경이 담긴 통합 시안",Icon:Store},
] as const;

const v2Collections = [
  { title: "현대·계절 시안", items: buildingV2Designs.filter(design => "season" in design) },
  { title: "기존 시안", items: buildingV2Designs.filter(design => !("season" in design)) },
];

function RegularPreview({mobile,src}:{mobile:boolean;src:string}) {
  const container = useRef<HTMLDivElement>(null);
  const [available,setAvailable] = useState(0);
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setAvailable(entry.contentRect.width));
    observer.observe(container.current!);
    return ()=>observer.disconnect();
  },[]);
  const width=mobile?390:1366, height=mobile?780:768;
  const scale=Math.min(1,available/width);
  return <div ref={container} className="relative overflow-hidden rounded-xl bg-slate-100" style={{height:height*scale}}>
    <iframe title="일반형 미리보기" src={src} key={src} width={width} height={height}
      className="absolute left-1/2 top-0 origin-top-left max-w-none" style={{transform:`translateX(-${width*scale/2}px) scale(${scale})`}}/>
  </div>;
}

export default function MainConceptManager({initial}:{initial:MainConcept}) {
  const [draft,setDraft]=useState(initial);
  const [saved,setSaved]=useState(initial);
  const [pending,setPending]=useState(false);
  const [mobile,setMobile]=useState(false);
  const [message,setMessage]=useState("");
  const change=(value:Partial<MainConcept>)=>{setDraft(previous=>({...previous,...value}));setMessage("");};
  const tone = brandTone(draft);
  const { v2Motion, ...selection } = draft;
  const params=new URLSearchParams({ ...selection, v2Motion: String(v2Motion) });
  const preview=draft.layout==="regular" ? previewUrl(draft.regular) : "/main-preview?"+params;
  const cardClass = (selected: boolean) => "relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-white transition outline-offset-2 focus-within:outline focus-within:outline-2 focus-within:outline-[#52725e] " + (selected ? "border-[#344a3a] ring-1 ring-[#344a3a]" : "border-[#e5e2d9] hover:border-[#a6ac9c]");
  const radioClass = "absolute left-2 top-2 z-10 h-[18px] w-[18px] cursor-pointer appearance-none rounded-full border-2 border-[#c7cdc2] bg-white shadow-sm checked:border-[#eac25b] checked:bg-[#eac25b] checked:shadow-[inset_0_0_0_3px_#fffaf0]";
  async function save() {
    setPending(true);setMessage("");
    try {
      const result=await saveMainConcept(draft);
      if (result.status !== 200) throw new Error(result.error);
      notifyBrandChange();
      setSaved(result.value);setMessage("메인 콘셉트를 저장했습니다.");
    } catch(e) {setMessage(e instanceof Error ? e.message : "설정을 저장하지 못했습니다.");}
    finally {setPending(false);}
  }
  return <div className="space-y-5 rounded-2xl border border-gray-100 bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-bold">메인 콘셉트 관리</h2><p className="text-sm text-gray-600">현재 대문은 {layouts.find(item=>item.id===saved.layout)?.name}{saved.layout==="regular" && " · "+regularDesign(saved.regular)?.name}입니다.</p></div>
      <a href={preview} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold">새 창 미리보기 <ExternalLink size={15}/></a>
    </div>
    <fieldset className="space-y-2"><legend className="font-semibold">대문 방식</legend><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {layouts.map(({id,name,text,Icon})=>
        <label key={id} className={"flex cursor-pointer items-center gap-3 rounded-xl border p-3 "+(draft.layout===id?"border-indigo-500 bg-indigo-50":"border-gray-200")}>
          <input type="radio" name="main-layout" value={id} checked={draft.layout===id} onChange={()=>change({layout:id})}/><Icon size={20}/><span><b className="block">{name}</b><small>{text}</small></span>
        </label>)}</div>
    </fieldset>
    <div className="grid grid-cols-[1fr_1fr_24px] items-center gap-2 rounded-xl border border-slate-200 p-2 sm:flex sm:gap-3 sm:p-3">
      <span className="col-span-3 mr-auto text-xs font-semibold text-slate-700">로고와 기본 파비콘 미리보기</span>
      <img src={brandUrl(tone, "logo-light.svg")} alt="밝은 배경용 K-livebox" width={109} height={24} />
      <span className="rounded-lg bg-slate-900 px-2 py-1.5"><img src={brandUrl(tone, "logo-dark.svg")} alt="어두운 배경용 K-livebox" width={109} height={24} /></span>
      <img src={brandUrl(tone, "favicon.svg")} alt="기본 파비콘" width={24} height={24} />
    </div>
    {draft.layout==="regular" && <fieldset className="min-w-0 space-y-3">
      <legend className="font-bold">일반형 메인과 서브 페이지</legend>
      <p className="text-sm text-gray-600">시안을 골라 아래에서 메뉴별 화면을 확인하세요. 적용 버튼을 누르면 방문자에게 공개됩니다.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{regularDesigns.map(d=>
        <label key={d.id} className={cardClass(draft.regular===d.id)}>
          <input className={radioClass} type="radio" name="regular-design" value={d.id} checked={draft.regular===d.id} onChange={()=>change({regular:d.id})}/>
          <img src={regularImage(d.id,"thumb")} alt="" width={400} height={225} className="aspect-video w-full object-cover"/>
          <span className="flex flex-1 flex-wrap items-center justify-between gap-1 p-2 text-xs font-bold sm:text-sm" style={{background:d.paper,color:d.ink}}>
            {d.name}{saved.layout==="regular" && d.id===saved.regular && <small>적용 중</small>}
          </span>
        </label>)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <b className="mr-auto text-sm">{regularDesign(draft.regular)?.name} 미리보기</b>
        {["PC","모바일"].map((label,i)=><button key={label} type="button" onClick={()=>setMobile(!!i)} aria-pressed={mobile===!!i}
          className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-indigo-100">{label}</button>)}
      </div>
      <RegularPreview src={preview} mobile={mobile}/>
    </fieldset>}
    {draft.layout==="building-v2" && <label className="flex cursor-pointer items-center gap-3 rounded-xl border bg-[#f5f7f0] p-3">
      <input type="checkbox" role="switch" name="building-v2-motion" checked={draft.v2Motion} onChange={event=>change({v2Motion:event.target.checked})} className="h-5 w-5 shrink-0 accent-[#263a33]"/>
      <span><b className="block text-sm">실내 움직임</b><small className="text-gray-600">활성화하면 대문의 실내 인물과 미소 효과가 가볍게 움직입니다.</small></span>
      <span aria-hidden="true" className="ml-auto shrink-0 text-xs font-semibold text-[#263a33]">{draft.v2Motion ? "켜짐" : "꺼짐"}</span>
    </label>}
    <div className="flex flex-wrap items-center gap-3">
      <button onClick={save} disabled={pending} className="min-h-11 w-full rounded-xl bg-[#263a33] px-5 text-sm font-bold text-white disabled:opacity-60 sm:w-auto">{pending?"저장 중":"메인 콘셉트 적용"}</button>
      <p role="status" className="text-sm text-gray-700">{message}</p>
    </div>
    {draft.layout==="building" && <>
      <fieldset className="space-y-3"><legend className="text-base font-bold">건물 외관 시안</legend>
        <div className="grid grid-cols-2 gap-2 min-[365px]:grid-cols-3 lg:grid-cols-5">{buildingDesigns.map(d=>
          <label key={d.id} className={cardClass(draft.building===d.id)}>
            <input className={radioClass} type="radio" name="building-design" value={d.id} checked={draft.building===d.id} onChange={()=>change({building:d.id})}/>
            <span className="block aspect-[5/4] overflow-hidden" style={{background:`color-mix(in srgb, ${d.color} 21%, #f5efe4)`}}>
              <img src={facadeImage(d.id,"thumb")} alt="" width={330} height={320} loading="lazy" className="h-full w-full object-cover object-top"/>
            </span>
            <span className="grid gap-1 px-2.5 py-2.5 sm:px-3">
              <b className="break-keep text-[12px] leading-tight text-[#28342d] sm:text-sm">{d.name}</b>
              <small className="break-keep text-[10px] leading-snug text-[#666b60] sm:text-xs">{d.material}</small>
            </span>
          </label>)}</div>
      </fieldset>
      <fieldset className="space-y-3"><legend className="flex items-center gap-2 text-base font-bold"><ImageIcon size={17}/> PC 좌우 배경</legend>
        <div className="grid grid-cols-2 gap-2 min-[365px]:grid-cols-3 lg:grid-cols-5">{sideScenes.map(pic=>
          <label key={pic.id} className={cardClass(draft.side===pic.id)}>
            <input className={radioClass} type="radio" name="building-side" value={pic.id} checked={draft.side===pic.id} onChange={()=>change({side:pic.id})}/>
            <img src={sideImage(pic.id)} alt="" loading="lazy" className="aspect-[5/4] w-full object-cover"/>
            <span className="px-2.5 py-2 text-[12px] font-semibold leading-tight text-[#28342d] sm:text-sm">{pic.name}</span>
          </label>)}</div>
      </fieldset>
    </>}
    {draft.layout==="building-v2" && <fieldset className="space-y-3">
      <legend className="text-base font-bold">건물과 풍경 통합 시안</legend>
      {v2Collections.map(collection=><section key={collection.title} className="space-y-2">
        <h3 className="text-sm font-bold text-[#28342d]">{collection.title}</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">{collection.items.map(design=>
          <label key={design.id} className={cardClass(draft.v2===design.id)}>
            <input className={radioClass} type="radio" name="building-v2-design" value={design.id} checked={draft.v2===design.id} onChange={()=>change({v2:design.id})}/>
            <img src={buildingV2Image(design.id,"thumb")} alt="" width={400} height={225} loading="lazy" className="aspect-video w-full object-cover"/>
            <b className="break-keep px-2.5 py-2 text-[12px] leading-tight text-[#28342d] sm:text-sm">{design.name}</b>
            {"season" in design && <small className="px-2.5 pb-2 text-xs text-[#586851]">{design.season}</small>}
          </label>
        )}</div>
      </section>)}
    </fieldset>}
    {(draft.layout==="building" || draft.layout==="building-v2") && <iframe title="건물형 대문 미리보기" src={preview} className="h-[520px] w-full rounded-2xl border bg-[#f6efe1] sm:h-[620px]"/>}
  </div>;
}
