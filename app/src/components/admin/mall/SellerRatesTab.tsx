"use client";
// 셀러별 비율 — 셀러 단계 할인율·셀러 적립률·셀러 본인 구매 할인율을 셀러마다 지정(빈 칸 = 공통값)
import { useState } from "react";
import { api, Badge, Btn, Card, ErrorNote, inputCls, Pager, useResource } from "./shared";

type Rates = { discountRate: number; commissionRate: number; selfDiscountRate: number };
type Override = { discountRate: number | null; commissionRate: number | null; selfDiscountRate: number | null } | null;
type Row = { sellerId: string; shopName: string; slug: string; ownerName: string; crewCount: number; override: Override; effective: Rates };
type Data = { total: number; page: number; take: number; common: Rates; sellers: Row[] };
const KEYS: { key: keyof Rates; label: string }[] = [
  { key: "discountRate", label: "데려온 회원 할인율" },
  { key: "commissionRate", label: "셀러 적립률" },
  { key: "selfDiscountRate", label: "셀러 본인 구매 할인율" },
];

export default function SellerRatesTab() {
  const [query, setQuery] = useState({ page: 1, q: "", onlySet: "" });
  const [q, setQ] = useState("");
  const { data, error, reload } = useResource<Data>("seller-rates", query);
  const [edit, setEdit] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");

  const val = (r: Row, k: keyof Rates) => edit[r.sellerId]?.[k] ?? (r.override?.[k] == null ? "" : String(r.override[k]));
  const set = (r: Row, k: keyof Rates, v: string) => setEdit({ ...edit, [r.sellerId]: { ...(edit[r.sellerId] ?? {}), [k]: v.replace(/[^0-9.]/g, "") } });
  const save = async (r: Row, clear = false) => {
    setBusy(r.sellerId);
    setErr("");
    try {
      const body = clear
        ? { sellerId: r.sellerId, discountRate: null, commissionRate: null, selfDiscountRate: null }
        : { sellerId: r.sellerId, ...Object.fromEntries(KEYS.map(({ key }) => [key, val(r, key) === "" ? null : Number(val(r, key))])) };
      await api("seller-rates", { method: "PUT", body });
      setEdit((e) => { const n = { ...e }; delete n[r.sellerId]; return n; });
      setSaved(r.sellerId);
      setTimeout(() => setSaved(""), 1500);
      reload();
    } catch (e) {
      setErr(`${r.shopName}: ${(e as Error).message}`);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-4">
      <ErrorNote error={error || err} />
      <Card title="셀러별 비율">
        <p className="mb-3 text-xs text-gray-600">
          칸을 비워 두면 공통값을 써요. 값을 넣으면 그 셀러에게는 공통값보다 이 값이 먼저 적용돼요. 셀러별 값은 셀러가 직접 데려온 회원(A)과 셀러 본인 구매에만 적용되고,
          회원이 데려온 회원(B·C)은 크루 단계 공통값을 따라요. 바꾼 값은 다음 주문부터 적용돼요.
        </p>
        {data && (
          <p className="mb-3 rounded-xl bg-[#eff5ff] px-4 py-2.5 text-sm text-gray-800">
            지금 공통값 · 데려온 회원 할인 <b>{data.common.discountRate}%</b> · 셀러 적립 <b>{data.common.commissionRate}%</b> · 셀러 본인 구매 <b>{data.common.selfDiscountRate}%</b>
          </p>
        )}
        <form onSubmit={(e) => { e.preventDefault(); setQuery({ ...query, page: 1, q }); }} className="mb-3 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="샵 이름·셀러 이름" />
          <Btn variant="ghost" type="submit">검색</Btn>
          <label className="ml-1 flex items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={query.onlySet === "1"} onChange={(e) => setQuery({ ...query, page: 1, onlySet: e.target.checked ? "1" : "" })} />
            따로 정한 셀러만
          </label>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs text-gray-600">
                <th className="py-2 pr-2">셀러</th>
                {KEYS.map((k) => <th key={k.key} className="pr-2">{k.label} (%)</th>)}
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.sellers.map((r) => (
                <tr key={r.sellerId} className="border-b border-gray-100 align-top">
                  <td className="py-2.5 pr-2">
                    <p className="font-medium text-gray-900">{r.shopName} {r.override && <Badge tone="blue">별도 지정</Badge>}</p>
                    <p className="text-xs text-gray-500">{r.ownerName} · 데려온 회원 {r.crewCount}명</p>
                  </td>
                  {KEYS.map(({ key }) => (
                    <td key={key} className="py-2.5 pr-2">
                      <input className={`${inputCls} h-9 w-24`} inputMode="decimal" value={val(r, key)} placeholder={`공통 ${data.common[key]}`} onChange={(e) => set(r, key, e.target.value)} aria-label={key} />
                      <p className="mt-1 text-[11px] text-gray-500">적용 {r.effective[key]}%</p>
                    </td>
                  ))}
                  <td className="py-2.5 text-right">
                    <div className="flex justify-end gap-1.5">
                      {r.override && <Btn variant="ghost" onClick={() => save(r, true)} disabled={busy === r.sellerId}>공통값으로</Btn>}
                      <Btn onClick={() => save(r)} disabled={busy === r.sellerId}>{saved === r.sellerId ? "저장됨" : "저장"}</Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.sellers.length === 0 && <p className="py-10 text-center text-sm text-gray-500">셀러가 없어요.</p>}
        </div>
        {data && <Pager page={data.page} total={data.total} take={data.take} onPage={(page) => setQuery({ ...query, page })} />}
      </Card>
    </div>
  );
}
