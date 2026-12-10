"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { imageOptions, landingSections, mallTones, siteImage, type LandingImages, type MallAppearance, type SiteImage } from "@/lib/klivebox/siteImagery";
import MallWelcome from "@/components/klivebox/MallWelcome";

type Props = { kind: "landing"; initial: LandingImages } | { kind: "mall"; initial: MallAppearance };
type Section = typeof landingSections[number]["id"];
const field = "w-full rounded-xl border border-[#d8ded3] px-3 py-2 text-sm";

export default function SiteImageryManager(props: Props) {
  const router = useRouter();
  const [landing, setLanding] = useState(props.kind === "landing" ? props.initial : null);
  const [mall, setMall] = useState(props.kind === "mall" ? props.initial : null);
  const [section, setSection] = useState<Section>(landingSections[0].id);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const selected = mall?.image ?? landing?.[section];
  const pick = (image: SiteImage) => {
    if (mall) setMall({ ...mall, image });
    if (landing) setLanding({ ...landing, [section]: image });
    setMessage("");
  };
  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/site/imagery", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: props.kind, value: mall ?? landing }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      setMessage("저장했습니다.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장에 실패했습니다.");
    } finally { setSaving(false); }
  }

  return <form className="space-y-5 rounded-2xl border bg-white p-4 sm:p-6" onSubmit={event => { event.preventDefault(); void save(); }}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-lg font-bold">{mall ? "K 브랜드몰 화면 디자인" : "메인 페이지 이미지 수정"}</h2>
        <p className="text-sm text-[#555f54]">{mall ? "배너 이미지와 문구, 배치 및 테마를 설정합니다." : "스크롤형 대문의 각 섹션에 표시할 이미지를 골라 저장하세요."}</p>
      </div>
      <a className="rounded-xl border px-3 py-2 text-sm font-semibold" href={mall ? "/mall" : "/site-preview#" + section} target="_blank" rel="noreferrer">저장된 화면 열기 ↗</a>
    </header>
    {landing && <fieldset>
      <legend className="mb-2 font-semibold">편집할 섹션</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{landingSections.map(item =>
        <button key={item.id} type="button" aria-pressed={section === item.id} onClick={() => setSection(item.id)}
          className={`overflow-hidden rounded-lg border text-left ${section === item.id ? "ring-2 ring-[#527259]" : ""}`}>
          <img className="aspect-video w-full object-cover" alt="" src={siteImage(landing[item.id], true)} />
          <span className="block px-2 py-1 text-xs font-semibold">{item.label}</span>
        </button>
      )}</div>
    </fieldset>}
    {mall && <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-semibold">배너 제목<input required maxLength={48} className={field} value={mall.title} onChange={e=>setMall({...mall,title:e.target.value})}/></label>
      <label className="grid gap-1 text-sm font-semibold">배너 소개<input required maxLength={160} className={field} value={mall.description} onChange={e=>setMall({...mall,description:e.target.value})}/></label>
      <label className="grid gap-1 text-sm font-semibold">색상 테마<select className={field} value={mall.tone} onChange={e=>setMall({...mall,tone:e.target.value as MallAppearance["tone"]})}>{mallTones.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm font-semibold">배너 배치<select className={field} value={mall.layout} onChange={e=>setMall({...mall,layout:e.target.value as MallAppearance["layout"]})}><option value="full">전체 이미지 위에 문구</option><option value="split">이미지와 문구 나란히</option></select></label>
    </div>}
    <fieldset>
      <legend className="mb-2 font-semibold">{mall ? "배너" : landingSections.find(item=>item.id===section)?.label} 이미지</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">{imageOptions.map(option=>
        <label key={option.id} className={`relative cursor-pointer overflow-hidden rounded-xl border focus-within:ring-2 focus-within:ring-[#527259] ${option.id===selected ? "border-[#315543] ring-1 ring-[#315543]" : ""}`}>
          <input type="radio" name="image" value={option.id} checked={option.id===selected} onChange={()=>pick(option.id)} className="absolute left-2 top-2 accent-[#315543]"/>
          <img alt="" src={siteImage(option.id,true)} className="aspect-video w-full object-cover" loading="lazy"/>
          <span className="block px-2 py-2 text-xs font-semibold">{option.name}</span>
        </label>
      )}</div>
    </fieldset>
    {mall && <MallWelcome appearance={mall} preview/>}
    <div className="flex flex-wrap items-center gap-3">
      <button className="rounded-xl bg-[#294c3d] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60" disabled={saving}>{saving ? "저장 중" : "변경 사항 저장"}</button>
      <p className="text-sm" role="status">{message}</p>
    </div>
  </form>;
}
