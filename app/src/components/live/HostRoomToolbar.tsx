"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2 } from "lucide-react";
import { GetApp } from "@/components/seller/klive/Connect";
import { hostRoomPath } from "@/lib/live/roomClient";

import { RoomContext, type HostRoom, type Slot } from "./useHostRoom";

const tabs = [
  ["live", "라이브/예정"], ["assistant", "AI 비서"], ["channels", "YouTube 연동"], ["vod", "지난 방송"],
  ["overlay", "K-LIVE 효과"], ["games", "게임"], ["orders", "주문"],
  ["bot", "AI 챗봇"], ["settings", "라이브 사이트 설정"],
  ["shop", "채널 샵"], ["shortform", "숏폼"], ["alimtalk", "알림톡"],
];

export default function HostRoomToolbar({ name, slots, children, ...room }: HostRoom & {
  name: string; slots: Slot[]; children: React.ReactNode;
}) {
  const { hostType, slot, panel } = room;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const studio = slot.slotNo === 1;
  const common = ["live", "assistant", "channels", "vod", "overlay", "games", "orders"];
  const settings = tabs.filter(([key]) => !common.includes(key));
  return (
    <RoomContext.Provider value={room}>
      <div className="min-w-0" data-testid="host-room" data-slot={slot.slotNo}>
        <div className="mb-4 flex flex-wrap justify-end"><GetApp toolbar /></div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#0050c8] px-4 py-3 text-white" data-testid="channel-mode-banner">
          <p className="min-w-0 flex-auto break-words text-sm font-semibold leading-6">
            {hostType === "PARTNER" ? "파트너" : "에이전시"} {name} · 방송실 {slot.slotNo}
            <span className="block text-xs font-medium text-blue-50 sm:ml-2 sm:inline sm:text-sm">이 방송실의 매출은 채널에 귀속됩니다.</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <select aria-label="방송실 전환" className="h-9 appearance-none rounded-lg bg-white pl-3 pr-8 text-sm font-bold text-slate-900"
                disabled={pending} value={slot.sellerId} onChange={e => {
                  const path = hostRoomPath(hostType, e.target.value);
                  startTransition(() => router.push(path));
                }}>
                {slots.map(s => <option key={s.sellerId} value={s.sellerId}>방송실 {s.slotNo}</option>)}
              </select>
              {pending ? <Loader2 className="absolute right-2 top-2.5 animate-spin text-blue-700" size={16} />
                : <ChevronDown className="pointer-events-none absolute right-2 top-2.5 text-blue-700" size={16} />}
            </label>
            <Link href={hostRoomPath(hostType)} data-testid="channel-mode-exit"
              className="flex h-9 items-center rounded-lg bg-white px-3 text-sm font-bold text-[#0050c8]">채널로 돌아가기</Link>
          </div>
        </div>
        <nav aria-label="방송실 관리" className="relative mb-5 mt-2 flex flex-wrap gap-1.5">
          {tabs.filter(([key]) => common.includes(key) && (studio || key !== "channels")).map(([key, label]) => (
            <Link key={key} prefetch={false} href={hostRoomPath(hostType, slot.sellerId, key)}
              aria-current={key === panel ? "page" : undefined}
              className={`inline-flex min-h-10 items-center rounded-xl border px-2 text-xs sm:px-3 sm:text-[13px] font-bold transition-colors ${key === panel ? "border-[#bfd7ff] bg-[#e8f1ff] text-[#0050c8]" : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"}`}>
              {label}
            </Link>
          ))}
          {studio && (
            <details className="lg:relative" key={panel}>
              <summary className={`inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-xl border px-2 text-xs font-bold sm:px-3 sm:text-[13px] ${common.includes(panel) ? "border-slate-200 bg-white text-slate-800" : "border-blue-200 bg-blue-50 text-blue-700"}`}>
                {settings.find(([key]) => key === panel)?.[1] || "채널 설정"} <ChevronDown size={14} />
              </summary>
              <div className="absolute right-0 top-full z-20 mt-1 grid w-40 gap-1 rounded-xl border bg-white p-1 shadow-lg">
                {settings.map(([key, label]) => <Link key={key} prefetch={false} href={hostRoomPath(hostType, slot.sellerId, key)}
                  onClick={e=>e.currentTarget.closest("details")?.removeAttribute("open")}
                  aria-current={key === panel ? "page" : undefined}
                  className="rounded-lg p-2.5 text-[13px] font-semibold hover:bg-blue-50 aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-700">{label}</Link>)}
              </div>
            </details>
          )}
        </nav>
        {children}
      </div>
    </RoomContext.Provider>
  );
}
