"use client";

import { useState, type CSSProperties } from "react";
import { bannerUrl, findBanner, findDesign, storeBanners, storeDesigns } from "@/lib/klivebox/storefront";
import StoreCover from "./StoreCover";

type Props = { name: string; logo: string; description: string; color: string; design: string; banner: string; action: (values: FormData) => Promise<void> };
export default function StoreDesigner(props: Props) {
  const [name, setName] = useState(props.name);
  const [description, setDescription] = useState(props.description);
  const [design, setDesign] = useState(findDesign(props.design) ?? storeDesigns[0]);
  const [banner, setBanner] = useState(findBanner(props.banner) ?? storeBanners[0]);
  const [logo, setLogo] = useState(props.logo);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [color, setColor] = useState(props.color);
  return <form className="kg-designer" action={props.action}>
    <div className="kg-edit-fields"><label>몰 이름<input name="name" required maxLength={50} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>소개 문구<textarea name="description" maxLength={250} value={description} onChange={e=>setDescription(e.target.value)}/></label>
      <label>강조 색상<input type="color" name="color" value={color} onChange={e=>setColor(e.target.value)}/></label></div>
    <input type="hidden" name="logo" value={logo}/>
    <label>분양몰 이미지 로고<span className="text-xs font-normal text-gray-500">JPG, PNG, WebP 이미지를 올린 뒤 몰 디자인을 저장하세요.</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={async e => {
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
    <fieldset><legend>메인 배너</legend><div className="kg-banner-options">{storeBanners.map(b =>
      <label key={b.id}><input type="radio" name="banner" value={b.id} checked={b.id === banner.id} onChange={()=>setBanner(b)}/>
        <span><img src={bannerUrl(b.id)} alt="" loading="lazy"/><b>{b.name}</b></span>
      </label>)}</div></fieldset>
    <p className="kg-preview-label">구매자 화면 미리보기</p>
    <div className="kg-store ks-store kg-preview" data-design={design.id} style={{"--shop-color":color} as CSSProperties}>
      <StoreCover preview name={name || "내 공동구매 몰"} description={description} banner={banner.id}/>
    </div>
    <button className="kg-primary" disabled={uploading}>{uploading ? "로고 업로드 중" : "몰 디자인 저장"}</button>
  </form>;
}
