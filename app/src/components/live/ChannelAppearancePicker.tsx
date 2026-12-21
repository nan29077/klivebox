"use client";
// 채널 방송 만들기 › 진행 셀러 고르기 (2026-12-08, K 라이브 박스) — 파트너·에이전시 방송실에서만 보인다(일반 셀러는 아무것도 그리지 않음)
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState } from "react";
import LiveSellerAvatar from "./LiveSellerAvatar";

type Me = { slot: { hostType: "PARTNER" | "AGENCY"; slotNo: number } | null; hostLabel?: string; hostName?: string; sellers?: { sellerId: string; shopName: string; slug: string; image: string | null; appearRate: number; liveNow: boolean }[] };

export default function ChannelAppearancePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    roomFetch("/api/live-channel/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { slot: null }))
      .then(setMe)
      .catch(() => setMe({ slot: null }));
  }, []);
  if (!me?.slot) return null;
  const sellers = me.sellers ?? [];
  const picked = sellers.find((s) => s.sellerId === value);
  return (
    <div className="rounded-xl border border-[#c9dcfb] bg-[#f5f8ff] p-3" data-testid="channel-appear-picker">
      <label className="text-xs font-bold text-gray-700">진행 셀러 (선택)</label>
      <select className="input-field mt-1.5" value={value} onChange={(e) => onChange(e.target.value)} data-testid="channel-appear-select">
        <option value="">진행 셀러 없이 방송</option>
        {sellers.map((s) => (
          <option key={s.sellerId} value={s.sellerId} disabled={s.liveNow}>
            {s.shopName} · 출연 수수료 {s.appearRate}%{s.liveNow ? " (지금 다른 방송 중)" : ""}
          </option>
        ))}
      </select>
      {picked && (
        <div className="mt-2 flex items-center gap-2.5 rounded-lg bg-white px-3 py-2">
          <LiveSellerAvatar appear={picked} className="h-10 w-10 shrink-0 ring-1 ring-blue-100" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900">{picked.shopName}</p>
            <p className="text-xs text-slate-600">이 프로필이 방송 대문과 시청 화면에 표시돼요.</p>
          </div>
        </div>
      )}
      <p className="mt-1.5 text-[11px] leading-relaxed text-gray-600">
        {me.hostLabel} {me.hostName} 채널 {me.slot.slotNo === 1 ? "스튜디오(방송실 1)" : `방송실 ${me.slot.slotNo}`}이에요. 매출은 채널 것이고, 진행 셀러는 출연 수수료(채널 순이익 × %)만 받아요. 순이익은 셀러가 팔았다면 받을 몫에서 플랫폼 수수료(판매가의 5.5%, 채널 방송은 채널이 내요)를 뺀 금액이에요.
        {picked ? ` 지금 고른 셀러: ${picked.shopName} ${picked.appearRate}%.` : ""} 한 셀러는 동시에 방송 하나에만 나올 수 있어요.
      </p>
      <p className="mt-1 text-[11px] font-semibold leading-relaxed text-[#3b5bdb]" data-testid="channel-appear-lock-note">
        방송을 만든 뒤에는 진행 셀러를 바꿀 수 없어요. 출연 수수료가 이 방송의 진행 셀러를 기준으로 계산되기 때문이에요. 바꾸려면 방송을 새로 만들어 주세요.
      </p>
    </div>
  );
}

/** 개인 방송이 막힌 셀러에게 라이브 화면 위에 안내(파트너·에이전시가 끈 경우) */
export function PersonalLiveNotice() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    roomFetch("/api/live-channel/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setMsg(j?.personalBlock ?? null))
      .catch(() => setMsg(null));
  }, []);
  if (!msg) return null;
  return (
    <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="personal-live-blocked">
      {msg} 지금은 새 방송을 만들거나 시작할 수 없어요.
    </p>
  );
}
