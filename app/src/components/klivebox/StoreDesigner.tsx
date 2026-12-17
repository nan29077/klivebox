"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { backdropUrl, bannerUrl, defaultBackdrop, findBackdrop, findBanner, findDesign, storeBackdrops, storeBanners, storeDesigns, type BackdropId } from "@/lib/klivebox/storefront";
import StoreCover from "./StoreCover";
import StoreIdentity from "./StoreIdentity";

type Props = { storeUrl: string; portrait: string | null; backdrop?: BackdropId; featured: string; products: { id: string; name: string }[]; name: string; logo: string; description: string; color: string; design: string; banner: string; action: (values: FormData) => Promise<void> };
export default function StoreDesigner(props: Props) {
  const [name, setName] = useState(props.name);
  const [description, setDescription] = useState(props.description);
  const [design, setDesign] = useState(findDesign(props.design) ?? storeDesigns[0]);
  const [backdrop, setBackdrop] = useState(findBackdrop(props.backdrop)?.id ?? defaultBackdrop);
  const [banner, setBanner] = useState(findBanner(props.banner) ?? storeBanners[0]);
  const [logo, setLogo] = useState(props.logo);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [color, setColor] = useState(props.color);
  return <form className="kg-designer" action={props.action}>
    <div className="kg-edit-fields"><label>몰 이름<input name="name" required maxLength={50} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>소개 문구<textarea name="description" maxLength={250} value={description} onChange={e=>setDescription(e.target.value)}/></label>
      <label>강조 색상<span style={{display:"flex",alignItems:"center",gap:10}}><input type="color" name="color" value={color} onChange={e=>setColor(e.target.value)} aria-label="강조 색상 선택" style={{width:56,height:40,padding:3,cursor:"pointer"}}/><span className="text-sm font-normal text-gray-600">{color.toUpperCase()} · 눌러서 색을 고르세요</span></span></label></div>
    <label className="mt-3">첫 화면 추천 상품<select name="featured" defaultValue={props.products.some(product=>product.id===props.featured) ? props.featured : ""} className="rounded-lg border bg-white px-3 py-2"><option value="">진행 중인 상품에서 자동 추천</option>{props.products.map(product=><option key={product.id} value={product.id}>{product.name}</option>)}</select><span className="text-xs font-normal text-gray-500">진열 중인 상품을 고를 수 있어요. 마감된 상품은 자동으로 다른 상품으로 바뀝니다.</span></label>
    <input type="hidden" name="logo" value={logo}/>
    <label>몰 로고 이미지<span className="text-xs font-normal text-gray-500">JPG, PNG, WebP 이미지를 올린 뒤 몰 디자인을 저장하세요.</span><span style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}><span className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold" style={{cursor:uploading?"wait":"pointer"}}>{uploading ? "올리는 중…" : logo ? "다른 이미지로 바꾸기" : "이미지 선택"}</span><span className="text-sm font-normal text-gray-500">{logo ? "로고가 등록됐어요" : "선택된 이미지 없음"}</span></span><input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      setUploading(true); setUploadError("");
      try {
        const body = new FormData(); body.append("file", file);
        const response = await fetch("/api/upload", { method: "POST", body });
        const result = await response.json();
        const url = result.urls?.[0];
        if (!response.ok || typeof url !== "string" || !url.startsWith("/uploads/")) throw new Error(result.error || "이미지를 올리지 못했습니다.");
        setLogo(url);
      } catch (error) { setUploadError(error instanceof Error ? error.message : "이미지를 다시 올려 주세요."); }
      finally { setUploading(false); }
    }}/></label>
    {logo && <div className="flex items-center gap-3"><img src={logo} alt="몰 로고 미리보기" className="h-11 w-11 rounded-lg object-contain"/><button type="button" onClick={()=>setLogo("")}>로고 삭제</button></div>}
    {uploadError && <p role="alert">{uploadError}</p>}
    <fieldset><legend>몰 디자인</legend><div className="kg-design-options">{storeDesigns.map(d =>
      <label key={d.id}><input type="radio" name="design" value={d.id} checked={d.id === design.id} onChange={()=>setDesign(d)}/>
        <span className="kg-design-choice"><i className={"kg-wire kg-wire-" + d.id} aria-hidden="true"><i/><i/><i/></i><b>{d.name}</b><small>{d.description}</small></span>
      </label>)}</div></fieldset>
    <fieldset><legend>메인 배너</legend><p className="mb-3 text-sm text-gray-600">16:9 배너 10종을 전체 이미지로 확인하고 선택하세요.</p><div className="kg-banner-options">{storeBanners.map(b =>
      <label key={b.id}><input type="radio" name="banner" value={b.id} checked={b.id === banner.id} onChange={()=>setBanner(b)}/>
        <span><img src={bannerUrl(b.id,"thumb")} alt="" loading="lazy"/><b>{b.name}</b></span>
      </label>)}</div></fieldset>
    <fieldset><legend>PC 여백 이미지</legend><p className="mb-3 text-sm text-gray-600">가운데 몰 화면 양옆에 표시할 배경을 선택하세요.</p><div className="kg-banner-options">{storeBackdrops.map(option =>
      <label key={option.id}><input type="radio" name="backdrop" value={option.id} checked={option.id === backdrop} onChange={()=>setBackdrop(option.id)}/>
        <span><img src={backdropUrl(option.id,"thumb")} alt="" loading="lazy"/><b>{option.name}</b></span>
      </label>)}</div></fieldset>
    <div className="kg-banner-preview"><p className="kg-preview-label">구매자 화면 미리보기</p><Link href={props.storeUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-3 py-2 text-sm">저장된 공동구매 몰 새 창으로 보기 ↗</Link></div>
    <div className="kg-store ks-store kg-preview" data-design={design.id} style={{"--shop-color":color, "--store-backdrop": `url("${backdropUrl(backdrop)}")`} as CSSProperties}>
      <div className="ks-frame"><StoreCover preview banner={banner.id}/><StoreIdentity preview name={name || "내 공동구매 몰"} image={props.portrait} description={description}/></div>
    </div>
    <button className="kg-primary" disabled={uploading}>{uploading ? "로고 업로드 중" : "몰 디자인 저장"}</button>
  </form>;
}
