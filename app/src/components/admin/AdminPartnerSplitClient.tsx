"use client";
// 최고관리자 › 파트너 회원관리 › 파트너 배분·본사 추가 수수료 (K 라이브 박스 2026-11-28)
// - 본사 추가 수수료: 본사 공급 상품을 파트너 소속 셀러가 팔면 본사가 파트너에게 더 주는 금액(K 라이브 박스가 대신 지급 → 본사 정산에서 뺌).
//   공통값(기본 3%, 판매가 기준) + 파트너별 값(있으면 우선). 기준은 판매가(결제한 상품 금액) / 공급가 중 선택.
// - 배분 비율(파트너 몫 %)은 파트너가 정한다 — 여기서는 보기만.
// - 오픈(배분 기준 고정): 그 전까지는 모든 주문을 지금 설정으로 계산, 누른 뒤에는 주문 시점 값으로 고정.
import { useCallback, useEffect, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";
import PartnerSplitExample from "@/components/partner/PartnerSplitExample";

type Base = "SALE" | "SUPPLY";
type Row = {
  middleAdminId: string;
  name: string;
  isActive: boolean;
  sellerCount: number;
  partnerRate: number;
  bonusRate: number;
  bonusBase: Base;
  ownBonusRate: number | null;
  ownBonusBase: Base | null;
  customSellerCount: number;
  ownMallRate?: number | null;
  mallRate?: number;
};
type Resp = { partners: Row[]; ready: boolean; lockedAt: string | null; common: { bonusRate: number; bonusBase: Base }; mallCommon?: number; cardRate?: number; sellerFeeRate: number };

const pct = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}%`;
const okRate = (v: string) => /^\d{1,3}(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= 100;
const BASE_LABEL: Record<Base, string> = { SALE: "판매가 기준", SUPPLY: "공급가 기준" };
const SOFT = "rounded-lg bg-[#e8f1ff] px-3 py-1.5 text-xs font-semibold text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff] disabled:opacity-50";
const inputCls = "w-20 rounded-lg border border-gray-200 px-2 py-1.5 text-right text-sm focus:border-[#0050c8] focus:outline-none";
const selectCls = "rounded-lg border border-gray-200 px-2 py-1.5 text-[13px] focus:border-[#0050c8] focus:outline-none";
const ymdhm = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function AdminPartnerSplitClient() {
  const { appAlert, appConfirm } = useAppDialog();
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [common, setCommon] = useState<{ rate: string; base: Base }>({ rate: "3", base: "SALE" });
  const [edit, setEdit] = useState<Record<string, { rate: string; base: "" | Base }>>({});
  const [pick, setPick] = useState("");
  const [mallEdit, setMallEdit] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/partner-split", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      setD(j);
      setCommon({ rate: String(j.common.bonusRate), base: j.common.bonusBase });
      setEdit(Object.fromEntries(j.partners.map((p: Row) => [p.middleAdminId, { rate: p.ownBonusRate == null ? "" : String(p.ownBonusRate), base: p.ownBonusBase ?? "" }])));
      setMallEdit(Object.fromEntries(j.partners.map((p: Row) => [p.middleAdminId, p.ownMallRate == null ? "" : String(p.ownMallRate)])));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const post = async (key: string, body: any, okMsg: string) => {
    setBusy(key);
    try {
      const r = await fetch("/api/admin/partner-split", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "저장하지 못했어요.");
      await appAlert({ message: typeof okMsg === "string" ? okMsg : "저장했어요.", type: "success" });
      await load();
      return j;
    } catch (e) {
      await appAlert({ message: (e as Error).message, type: "warning" });
      return null;
    } finally {
      setBusy("");
    }
  };

  const saveCommon = () => {
    if (!okRate(common.rate)) return appAlert({ message: "공통 추가 수수료는 0~100 사이 숫자로 넣어 주세요. (없으면 0)", type: "warning" });
    return post("common", { action: "common", bonusRate: Number(common.rate), bonusBase: common.base }, `공통 추가 수수료를 ${pct(Number(common.rate))} · ${BASE_LABEL[common.base]}으로 저장했어요.`);
  };
  const savePartner = (p: Row) => {
    const e = edit[p.middleAdminId] ?? { rate: "", base: "" };
    if (e.rate.trim() !== "" && !okRate(e.rate)) return appAlert({ message: "추가 수수료는 0~100 사이 숫자로 넣어 주세요. (공통값을 쓰려면 비워 두세요)", type: "warning" });
    return post(p.middleAdminId, { action: "bonus", middleAdminId: p.middleAdminId, bonusRate: e.rate.trim() === "" ? null : Number(e.rate), bonusBase: e.base || null }, `${p.name} 추가 수수료를 저장했어요.`);
  };
  const saveMall = (p: Row) => {
    const v = (mallEdit[p.middleAdminId] ?? "").trim();
    if (v !== "" && (!okRate(v) || Number(v) > 30)) return appAlert({ message: "K 브랜드몰 수수료는 0~30 사이 숫자로 넣어 주세요. (공통값을 쓰려면 비워 두세요)", type: "warning" });
    return post(`mall:${p.middleAdminId}`, { action: "mall", middleAdminId: p.middleAdminId, mallRate: v === "" ? null : Number(v) }, `${p.name} K 브랜드몰 수수료를 저장했어요. 새 주문부터 적용돼요.`);
  };
  const lock = async () => {
    const ok = await appConfirm({
      title: "오픈 — 배분 기준을 고정할까요?",
      message:
        "지금까지의 파트너 관련 주문은 지금 설정(파트너 몫·추가 수수료)으로 기록되고, 이후 주문은 주문할 때의 값으로 고정돼요.\n고정한 뒤 비율이나 추가 수수료를 바꾸면 새 주문부터 적용돼요. 되돌릴 수 없어요.",
      confirmText: "고정하기",
    });
    if (!ok) return;
    const j = await post("lock", { action: "lock", confirm: true }, "고정했어요.");
    if (j && !j.already) await appAlert({ message: `지난 주문 상품 ${j.recorded}건을 지금 설정으로 기록했어요.`, type: "success" });
  };

  if (err) return <p className="py-10 text-center text-sm text-red-600">{err}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>;
  const sel = d.partners.find((p) => p.middleAdminId === pick) ?? d.partners[0];
  const feeVat = Number((d.sellerFeeRate * 1.1).toFixed(2));

  return (
    <section className="space-y-4" data-testid="admin-partner-split">
      <div>
        <h2 className="text-lg font-bold text-gray-900">파트너 배분 · 본사 추가 수수료</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-gray-600">
          파트너 소속 셀러가 팔면 판매가에서 공급가를 뺀 금액을 파트너가 정한 비율로 파트너·셀러가 나눠요. 셀러 수수료({pct(feeVat)})는 결제 금액 기준으로 셀러 몫에서 빠지고, 셀러 몫이 모자라면 셀러는 0원·모자란 금액은 파트너 몫에서 빠져요.
          본사 공급 상품이면 본사가 파트너에게 추가 수수료를 줘요(K 라이브 박스가 대신 지급하고 본사 정산에서 빼요). 파트너가 직접 소싱한 상품은 공급가(원가)를 파트너가 받고 추가 수수료는 없어요.
        </p>
      </div>

      {!d.ready && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800" data-testid="split-not-ready">
          DB 에 배분 설정 표가 아직 없어요. 추가 SQL(izbeau_partner_split_20261128.sql)을 실행하면 저장할 수 있어요. 그 전에는 기본값(파트너 몫 0%, 추가 수수료 3% 판매가 기준)으로 계산돼요.
        </p>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <p className="text-sm font-bold text-gray-900">공통 추가 수수료</p>
        <p className="mt-0.5 text-[12px] text-gray-500">파트너별 값을 정하지 않은 파트너에게 적용돼요. 판매가 기준 = 구매자가 결제한 상품 금액(할인 뒤, 배송비 제외).</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className={inputCls} inputMode="decimal" value={common.rate} onChange={(e) => setCommon((c) => ({ ...c, rate: e.target.value }))} data-testid="split-common-rate" />
          <span className="text-sm text-gray-600">%</span>
          <select className={selectCls} value={common.base} onChange={(e) => setCommon((c) => ({ ...c, base: e.target.value as Base }))} data-testid="split-common-base">
            <option value="SALE">판매가 기준</option>
            <option value="SUPPLY">공급가 기준</option>
          </select>
          <button type="button" className={SOFT} onClick={saveCommon} disabled={busy !== ""} data-testid="split-common-save">
            {busy === "common" ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="hidden grid-cols-[1.3fr_0.7fr_0.9fr_1.6fr] gap-2 bg-gray-50 px-4 py-2 text-[12px] font-semibold text-gray-500 md:grid">
          <span>파트너</span>
          <span className="text-right">소속 셀러</span>
          <span className="text-right">파트너 몫(파트너가 정함)</span>
          <span className="text-right">추가 수수료(비우면 공통값)</span>
        </div>
        {d.partners.length === 0 && <p className="py-10 text-center text-sm text-gray-500">파트너가 없어요.</p>}
        <ul className="divide-y divide-gray-50">
          {d.partners.map((p) => {
            const e = edit[p.middleAdminId] ?? { rate: "", base: "" };
            return (
              <li key={p.middleAdminId} className="grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-[1.3fr_0.7fr_0.9fr_1.6fr] md:items-center" data-testid="split-partner-row">
                <button type="button" className="min-w-0 text-left" onClick={() => setPick(p.middleAdminId)}>
                  <p className="truncate text-sm font-semibold text-gray-900">
                    {p.name}
                    {!p.isActive && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">쉬는 중</span>}
                  </p>
                  <p className="text-[11px] text-[#0050c8]">
                    적용 {pct(p.bonusRate)} · {BASE_LABEL[p.bonusBase]}
                    {p.ownBonusRate == null && p.ownBonusBase == null ? " (공통값)" : " (파트너별)"} · 예시 보기
                  </p>
                </button>
                <p className="text-[13px] text-gray-700 md:text-right">
                  <span className="text-gray-400 md:hidden">소속 셀러 </span>
                  {p.sellerCount}명{p.customSellerCount > 0 ? ` (셀러별 ${p.customSellerCount})` : ""}
                </p>
                <p className="text-[13px] text-gray-700 md:text-right">
                  <span className="text-gray-400 md:hidden">파트너 몫 </span>
                  {pct(p.partnerRate)} · 셀러 {pct(100 - p.partnerRate)}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    placeholder={String(d.common.bonusRate)}
                    value={e.rate}
                    onChange={(ev) => setEdit((x) => ({ ...x, [p.middleAdminId]: { ...e, rate: ev.target.value } }))}
                    data-testid="split-bonus-input"
                  />
                  <span className="text-sm text-gray-600">%</span>
                  <select className={selectCls} value={e.base} onChange={(ev) => setEdit((x) => ({ ...x, [p.middleAdminId]: { ...e, base: ev.target.value as "" | Base } }))} data-testid="split-bonus-base">
                    <option value="">공통 기준</option>
                    <option value="SALE">판매가 기준</option>
                    <option value="SUPPLY">공급가 기준</option>
                  </select>
                  <button type="button" className={SOFT} onClick={() => savePartner(p)} disabled={!d.ready || busy !== ""} data-testid="split-bonus-save">
                    {busy === p.middleAdminId ? "저장 중…" : "저장"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {d.mallCommon != null && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4" data-testid="split-mall">
          <p className="text-sm font-bold text-gray-900">K 브랜드몰 수수료 (파트너별)</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-gray-500">
            소속 셀러가 K 브랜드몰에서 판 금액에서 카드 결제 수수료({pct(d.cardRate ?? 2.86)})를 뺀 금액 × 수수료를 본사가 파트너에게 줘요(K 라이브 박스가 대신 지급 → 본사 정산에서 뺌). 비워 두면 공통값 {pct(d.mallCommon)}(수수료 설정에서 바꿀 수 있어요). 바꾸면 새 주문부터 적용되고, 취소·반품된 주문은 빠져요.
          </p>
          {d.partners.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500">파트너가 없어요.</p>
          ) : (
            <ul className="mt-3 divide-y divide-gray-50">
              {d.partners.map((p) => (
                <li key={p.middleAdminId} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="split-mall-row">
                  <p className="min-w-0 text-sm text-gray-900">
                    <span className="font-semibold">{p.name}</span>
                    <span className="ml-2 text-[11px] text-[#0050c8]">적용 {pct(p.mallRate ?? d.mallCommon!)}{p.ownMallRate == null ? " (공통값)" : " (파트너별)"}</span>
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input className={inputCls} inputMode="decimal" placeholder={String(d.mallCommon)} value={mallEdit[p.middleAdminId] ?? ""} onChange={(ev) => setMallEdit((x) => ({ ...x, [p.middleAdminId]: ev.target.value }))} aria-label={`${p.name} K 브랜드몰 수수료`} data-testid="split-mall-input" />
                    <span className="text-sm text-gray-600">%</span>
                    <button type="button" className={SOFT} onClick={() => saveMall(p)} disabled={busy !== ""} data-testid="split-mall-save">
                      {busy === `mall:${p.middleAdminId}` ? "저장 중…" : "저장"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-gray-900">오픈(배분 기준 고정)</p>
            <p className="mt-0.5 text-[12px] text-gray-500">
              {d.lockedAt
                ? `${ymdhm(d.lockedAt)}에 고정했어요. 이후 비율·추가 수수료를 바꾸면 새 주문부터 적용돼요.`
                : "아직 오픈 전이에요. 지금은 비율·추가 수수료를 바꾸면 지금까지의 주문도 모두 새 기준으로 다시 계산돼요."}
            </p>
          </div>
          {!d.lockedAt && (
            <button type="button" className={SOFT} onClick={lock} disabled={!d.ready || busy !== ""} data-testid="split-lock">
              {busy === "lock" ? "고정 중…" : "오픈하고 고정하기"}
            </button>
          )}
        </div>
      </div>

      {sel && (
        <PartnerSplitExample
          key={sel.middleAdminId}
          partnerRate={sel.partnerRate}
          sellerFeeRate={d.sellerFeeRate}
          bonusRate={sel.bonusRate}
          bonusBase={sel.bonusBase}
          title={`${sel.name} 예시`}
        />
      )}
    </section>
  );
}
