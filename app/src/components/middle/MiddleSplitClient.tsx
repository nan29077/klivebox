"use client";
// 파트너 › 정산 비율 (K 라이브 박스 2026-11-28)
// 소속 셀러가 팔면 셀러 몫이 될 금액(판매가 − 공급가)을 파트너·셀러가 나누는 비율(파트너 몫 %)을 정한다.
// 기본값 + 소속 셀러별 값(비우면 기본값). 본사 추가 수수료는 최고관리자가 정하므로 보기만 한다.
// 셀러 몫이 셀러 수수료(결제 금액의 5.5%)보다 적어질 수 있으면 저장 전에 경고한다(셀러 0원, 부족분은 파트너 몫에서).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";
import PartnerSplitExample, { splitExample } from "@/components/partner/PartnerSplitExample";

type Settings = {
  partnerRate: number;
  bonusRate: number;
  bonusBase: "SALE" | "SUPPLY";
  sellers: { sellerId: string; shopName: string; slug: string | null; partnerRate: number | null; appliedRate: number }[];
  products: { name: string; sale: number; supply: number }[];
  ready: boolean;
  lockedAt: string | null;
  sellerFeeRate: number;
};

const pct = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}%`;
const okRate = (v: string) => v.trim() === "" || (/^\d{1,3}(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= 100);
const SOFT = "rounded-lg bg-[#e8f1ff] px-4 py-2 text-sm font-semibold text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff] disabled:opacity-50";
const inputCls = "w-20 rounded-lg border border-gray-200 px-2 py-1.5 text-right text-sm focus:border-[#0050c8] focus:outline-none";

/** 이 파트너 몫 %에서 셀러 몫이 수수료보다 적어지는 마진율(판매가 대비 %) — 이보다 마진이 작은 상품은 셀러 0원 */
const riskMargin = (partnerRate: number, sellerFeeRate: number) => {
  const sellerPart = (100 - partnerRate) / 100;
  if (sellerPart <= 0) return 100;
  return Math.min(100, (sellerFeeRate * 1.1) / sellerPart);
};

export default function MiddleSplitClient() {
  const { appAlert, appConfirm } = useAppDialog();
  const [d, setD] = useState<Settings | null>(null);
  const [err, setErr] = useState("");
  const [base, setBase] = useState("");
  const [rows, setRows] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const apply = (j: Settings) => {
    setD(j);
    setBase(String(j.partnerRate));
    setRows(Object.fromEntries(j.sellers.map((s) => [s.sellerId, s.partnerRate == null ? "" : String(s.partnerRate)])));
  };
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/middle/split", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      apply(j);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const baseNum = d && okRate(base) && base.trim() !== "" ? Number(base) : d?.partnerRate ?? 0;
  // 지금 입력값 중 가장 큰 파트너 몫 기준으로, 셀러 몫이 수수료보다 적어지는 우리 상품
  const maxRate = useMemo(() => {
    const vals = Object.values(rows).filter((v) => v.trim() !== "" && okRate(v)).map(Number);
    return Math.max(baseNum, ...vals, 0);
  }, [rows, baseNum]);
  const risky = useMemo(() => {
    if (!d) return [];
    return d.products.filter((p) => splitExample({ sale: p.sale, supply: p.supply, partnerRate: maxRate, sellerFeeRate: d.sellerFeeRate, kind: "SOURCED", bonusRate: 0, bonusBase: "SALE" }).shortfall > 0);
  }, [d, maxRate]);

  const save = async () => {
    if (!d) return;
    if (!okRate(base) || base.trim() === "") return appAlert({ message: "기본 파트너 몫은 0~100 사이 숫자로 넣어 주세요.", type: "warning" });
    const bad = Object.values(rows).find((v) => !okRate(v));
    if (bad !== undefined) return appAlert({ message: "셀러별 값은 0~100 사이 숫자로 넣거나 비워 주세요.", type: "warning" });
    const margin = riskMargin(maxRate, d.sellerFeeRate);
    if (risky.length > 0 || margin >= 20) {
      const names = risky.slice(0, 3).map((p) => p.name).join(", ");
      const ok = await appConfirm({
        title: "셀러 몫이 수수료보다 적어질 수 있어요",
        message:
          (margin >= 100
            ? `파트너 몫 ${pct(maxRate)}이면 거의 모든 상품에서 셀러 몫이 셀러 수수료(결제 금액의 ${pct(Number((d.sellerFeeRate * 1.1).toFixed(2)))})보다 적어져요.`
            : `파트너 몫 ${pct(maxRate)}이면 마진(판매가 − 공급가)이 판매가의 ${pct(Number(margin.toFixed(1)))}보다 작은 상품은 셀러 몫이 셀러 수수료(결제 금액의 ${pct(Number((d.sellerFeeRate * 1.1).toFixed(2)))})보다 적어져요.`) +
          (risky.length ? `\n우리 상품 중 ${risky.length}개가 해당돼요${names ? `: ${names}${risky.length > 3 ? " 등" : ""}` : ""}.` : "") +
          "\n그때 셀러 정산은 0원이 되고, 모자란 금액은 파트너 몫에서 빠져요. 그래도 저장할까요?",
        confirmText: "저장",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/middle/split", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerRate: Number(base),
          sellers: Object.entries(rows).map(([sellerId, v]) => ({ sellerId, partnerRate: v.trim() === "" ? null : Number(v) })),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "저장하지 못했어요.");
      if (j.settings) apply({ ...j.settings, sellerFeeRate: d.sellerFeeRate });
      await appAlert({ message: "정산 비율을 저장했어요.", type: "success" });
    } catch (e) {
      await appAlert({ message: (e as Error).message, type: "warning" });
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="py-16 text-center text-sm text-red-600">{err}</p>;
  if (!d) return <p className="py-16 text-center text-sm text-gray-500">불러오는 중…</p>;
  const feeVat = Number((d.sellerFeeRate * 1.1).toFixed(2));

  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="middle-split">
      <div>
        <h1 className="text-xl font-bold text-gray-900">정산 비율</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-600">
          소속 셀러가 상품을 팔면, 판매가에서 공급가를 뺀 금액을 아래 비율대로 우리(파트너)와 셀러가 나눠요. 셀러 수수료({pct(feeVat)}, 결제 금액 기준)는 셀러 몫에서 빠져요.
        </p>
        <ul className="mt-2 space-y-1 text-[12px] text-gray-500">
          <li>· 본사 공급 상품: 공급가는 본사, 본사가 우리에게 추가 수수료를 따로 줘요(정산은 K 라이브 박스가 함께 지급).</li>
          <li>· 우리가 직접 소싱한 상품: 공급가(원가)는 우리가 받아요. 추가 수수료는 없어요.</li>
        </ul>
      </div>

      {!d.ready && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800" data-testid="split-not-ready">
          아직 저장 준비가 안 됐어요(서버 DB 작업 전). 지금은 기본값으로 계산돼요. 준비되면 바로 저장할 수 있어요.
        </p>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-50 pb-3">
          <div>
            <p className="text-sm font-semibold text-gray-900">본사 추가 수수료</p>
            <p className="text-[11px] text-gray-500">본사 공급 상품이 팔리면 본사가 우리에게 더 주는 금액 · 최고관리자가 정해요</p>
          </div>
          <b className="text-sm text-[#0050c8]" data-testid="split-bonus-rate">
            {pct(d.bonusRate)} · {d.bonusBase === "SUPPLY" ? "공급가 기준" : "판매가 기준"}
          </b>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
          <div>
            <p className="text-sm font-semibold text-gray-900">기본 파트너 몫</p>
            <p className="text-[11px] text-gray-500">셀러별 값을 따로 정하지 않은 셀러에게 적용 · 나머지는 셀러 몫</p>
          </div>
          <div className="flex items-center gap-1.5">
            <input className={inputCls} inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} data-testid="split-base-input" />
            <span className="text-sm text-gray-600">%</span>
            <span className="ml-1 text-[12px] text-gray-500">셀러 {pct(100 - baseNum)}</span>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <p className="text-sm font-bold text-gray-900">소속 셀러별 파트너 몫</p>
        <p className="mt-0.5 text-[11px] text-gray-500">비워 두면 기본값({pct(baseNum)})을 써요.</p>
        {d.sellers.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-500">아직 소속 셀러가 없어요.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-50">
            {d.sellers.map((s) => {
              const v = rows[s.sellerId] ?? "";
              const applied = v.trim() !== "" && okRate(v) ? Number(v) : baseNum;
              return (
                <li key={s.sellerId} className="flex flex-wrap items-center justify-between gap-2 py-2.5" data-testid="split-seller-row">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-900">{s.shopName}</p>
                    <p className="text-[11px] text-gray-500">
                      적용: 파트너 {pct(applied)} · 셀러 {pct(100 - applied)}
                      {v.trim() === "" ? " (기본값)" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      className={inputCls}
                      inputMode="decimal"
                      placeholder={String(baseNum)}
                      value={v}
                      onChange={(e) => setRows((r) => ({ ...r, [s.sellerId]: e.target.value }))}
                      data-testid="split-seller-input"
                    />
                    <span className="text-sm text-gray-600">%</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {(risky.length > 0 || riskMargin(maxRate, d.sellerFeeRate) >= 20) && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-800" data-testid="split-risk-warn">
          {riskMargin(maxRate, d.sellerFeeRate) >= 100
            ? `파트너 몫 ${pct(maxRate)}이면 거의 모든 상품에서 셀러 몫이 수수료보다 적어져요`
            : `파트너 몫 ${pct(maxRate)}이면 마진이 판매가의 ${pct(Number(riskMargin(maxRate, d.sellerFeeRate).toFixed(1)))}보다 작은 상품은 셀러 몫이 수수료보다 적어져요`}
          {risky.length ? ` (우리 상품 ${risky.length}개 해당)` : ""}. 그때 셀러 정산은 0원이 되고 모자란 금액은 파트너 몫에서 빠져요.
        </p>
      )}

      <PartnerSplitExample partnerRate={baseNum} sellerFeeRate={d.sellerFeeRate} bonusRate={d.bonusRate} bonusBase={d.bonusBase} title="기본 비율 예시" />

      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-gray-500">
          {d.lockedAt ? "바꾼 비율은 저장한 뒤 들어오는 주문부터 적용돼요." : "오픈 전이라 지금까지의 주문도 저장한 비율로 다시 계산돼요."}
        </p>
        <button type="button" className={`${SOFT} shrink-0 whitespace-nowrap`} onClick={save} disabled={busy || !d.ready} data-testid="split-save">
          {busy ? "저장 중…" : "저장"}
        </button>
      </div>
    </div>
  );
}
