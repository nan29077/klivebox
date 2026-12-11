"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

let clock = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!timer) {
    clock = Date.now();
    timer = setInterval(()=>{ clock = Date.now(); listeners.forEach(update=>update()); }, 1000);
  }
  return ()=>{ listeners.delete(fn); if (!listeners.size) { clearInterval(timer); timer = undefined; } };
}
export function RefreshOffers({ nextStart }: { nextStart?: number }) {
  const router = useRouter();
  useEffect(()=>{
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const id = setInterval(refresh, 20000);
    const untilStart = nextStart === undefined ? Infinity : nextStart - Date.now();
    const startTimer = untilStart <= 20000 ? setTimeout(refresh, Math.max(0, untilStart) + 250) : undefined;
    document.addEventListener("visibilitychange", refresh);
    return ()=>{ clearInterval(id); clearTimeout(startTimer); document.removeEventListener("visibilitychange", refresh); };
  },[router,nextStart]);
  return null;
}
const startDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });

export default function CampaignStatus({limit,reserved,starts,ends,initialNow}:{limit:number;reserved:number;starts:number|null;ends:number;initialNow:number}) {
  const now = useSyncExternalStore(subscribe, ()=>clock || initialNow, ()=>initialNow);
  const pending = starts !== null && now < starts;
  const seconds = Math.max(0, Math.ceil(((pending ? starts : ends)-now)/1000));
  const left = Math.max(0,limit-reserved);
  const digits = (n:number)=>String(n).padStart(2,"0");
  const countdown = [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60].map(digits).join(":");
  return <div className="kg-campaign">
    <b>{!seconds ? "공동구매 마감" : !left && !pending ? "준비 수량 소진" : (pending ? "시작까지 " : "남은 시간 ") + (seconds>=86400 ? Math.floor(seconds/86400)+"일 " : "") + countdown}</b>
    {pending && <small>{startDate.format(starts)} 시작</small>}
    <progress max={limit} value={reserved} aria-label="전체 공동구매 주문 수량"/>
    <small>전체 {limit.toLocaleString("ko-KR")}개 중 {left.toLocaleString("ko-KR")}개 남음</small>
  </div>;
}
