"use client";
import { useEffect, useState } from "react";
import { copyText } from "@/lib/clipboard";
import { shareSlogan } from "@/lib/klivebox/storefrontDisplay";

export default function CopyShopLink({ path, label, shopName }: { path: string; label: string; shopName: string }) {
  const [url, setUrl] = useState(path);
  const [notice, setNotice] = useState("");
  useEffect(() => setUrl(new URL(path, window.location.origin).href), [path]);
  async function copy() {
    setNotice(await copyText(url) ? "링크를 복사했습니다." : "주소를 선택해 직접 복사해 주세요.");
  }
  return <div className="flex flex-wrap items-end gap-2">
    <label className="min-w-0 flex-1">{label}<input readOnly value={url} onFocus={e=>e.currentTarget.select()}/></label>
    <button type="button" className="kg-primary" onClick={copy}>링크 복사</button>
    <button type="button" className="kg-primary" onClick={async()=>{
      if (!navigator.share) return copy();
      try { await navigator.share({title:shopName+" 공동구매 초대",text:shareSlogan,url}); }
      catch (e) { if (!(e instanceof Error && e.name==="AbortError")) await copy(); }
    }}>공유하기</button>
    {notice && <p className="w-full text-xs text-gray-600" role="status">{notice}</p>}
  </div>;
}
