"use client";

export type CampaignForm = { saleChannel: string; groupLimit: string; groupStartsAt: string; groupEndsAt: string };
export const emptyCampaign: CampaignForm = { saleChannel: "LIVE", groupLimit: "", groupStartsAt: "", groupEndsAt: "" };
const seoulOffset = 9 * 60 * 60 * 1000;
const seoulTime = (value: string) => Date.parse(`${value}+09:00`);

export function localDateInput(iso: string | null) {
  const time = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(time) ? new Date(time + seoulOffset).toISOString().slice(0, 16) : "";
}

export function campaignFormError(value: CampaignForm, registering = false) {
  if (value.saleChannel !== "GROUP") return "";
  const quantity = Number(value.groupLimit);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000000) return "공동구매 총수량을 확인해 주세요.";
  const end = seoulTime(value.groupEndsAt);
  if (!Number.isFinite(end) || (registering && end <= Date.now())) return "공동구매 마감 일시를 확인해 주세요.";
  if (value.groupStartsAt && !(seoulTime(value.groupStartsAt) < end)) return "시작 일시는 마감 일시보다 앞서야 합니다.";
  return "";
}

export function campaignPayload(v: CampaignForm) {
  const iso = (value: string) => value ? new Date(seoulTime(value)).toISOString() : null;
  return { ...v, groupStartsAt: v.saleChannel === "GROUP" ? iso(v.groupStartsAt) : null, groupEndsAt: v.saleChannel === "GROUP" ? iso(v.groupEndsAt) : null };
}
export default function CampaignFields({ value, change }: { value: CampaignForm; change: (v: CampaignForm) => void }) {
  return <fieldset className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2"><legend className="px-1 text-sm font-semibold">판매 채널</legend>
    <label className="block text-sm">대상 셀러<select className="input-field mt-1" value={value.saleChannel} onChange={e=>change({...value,saleChannel:e.target.value})}>
      <option value="LIVE">라이브 커머스 셀러</option><option value="GROUP">공동구매 셀러</option></select></label>
    {value.saleChannel === "GROUP" && <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm">전체 몰 합산 총수량<input className="input-field mt-1" type="number" min={1} max={10000000} required value={value.groupLimit} onChange={e=>change({...value,groupLimit:e.target.value})}/></label>
      <label className="text-sm">공동구매 시작 일시<input name="groupStartsAt" className="input-field mt-1" type="datetime-local" value={value.groupStartsAt} onChange={e=>change({...value,groupStartsAt:e.target.value})}/></label>
      <label className="text-sm">공동구매 마감 일시<input className="input-field mt-1" type="datetime-local" required value={value.groupEndsAt} onChange={e=>change({...value,groupEndsAt:e.target.value})}/></label>
      <p className="text-xs text-slate-600 sm:col-span-3">한국 시간 기준입니다. 시작 일시를 비워 두면 진열과 함께 판매를 시작합니다.</p>
    </div>}
  </fieldset>;
}
