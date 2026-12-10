"use client";

export type CampaignForm = { saleChannel: string; groupLimit: string; groupEndsAt: string };
export const emptyCampaign = { saleChannel: "LIVE", groupLimit: "", groupEndsAt: "" };
export function localDateInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function campaignPayload(v: CampaignForm) {
  return { ...v, groupEndsAt: v.groupEndsAt ? new Date(v.groupEndsAt).toISOString() : null };
}
export default function CampaignFields({ value, change }: { value: CampaignForm; change: (v: CampaignForm) => void }) {
  return <fieldset className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2"><legend className="px-1 text-sm font-semibold">판매 채널</legend>
    <label className="block text-sm">대상 셀러<select className="input-field mt-1" value={value.saleChannel} onChange={e=>change({...value,saleChannel:e.target.value})}>
      <option value="LIVE">라이브 커머스 셀러</option><option value="GROUP">공동구매 셀러</option></select></label>
    {value.saleChannel === "GROUP" && <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">전체 몰 합산 총수량<input className="input-field mt-1" type="number" min={1} max={10000000} required value={value.groupLimit} onChange={e=>change({...value,groupLimit:e.target.value})}/></label>
      <label className="text-sm">공동구매 마감 일시<input className="input-field mt-1" type="datetime-local" required value={value.groupEndsAt} onChange={e=>change({...value,groupEndsAt:e.target.value})}/></label>
    </div>}
  </fieldset>;
}
