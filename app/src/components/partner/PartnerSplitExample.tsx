"use client";
// K 라이브 박스 파트너 배분 예시 (2026-11-28) — 계산식은 lib/partnerSplit.ts 의 calcItem 과 같다.
// 판매가·공급가를 바꿔 보며 공급사·파트너·셀러·K 라이브 박스가 얼마씩 받는지 미리 본다(할인 없음 가정).
import { useState } from "react";

const won = (n: number) => `${Math.round(n || 0).toLocaleString("ko-KR")}원`;
const pct = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}%`;
export type ExampleKind = "SUPPLIED" | "SOURCED";

/** 클라이언트 미리보기용 계산 — lib/partnerSplit.ts calcItem 과 같은 식 */
export function splitExample(o: { sale: number; supply: number; partnerRate: number; sellerFeeRate: number; kind: ExampleKind; bonusRate: number; bonusBase: "SALE" | "SUPPLY" }) {
  const sale = Math.max(0, Math.round(o.sale || 0));
  const supply = Math.min(sale, Math.max(0, Math.round(o.supply || 0)));
  const pool = sale - supply;
  const fee = Math.round((sale * (o.sellerFeeRate || 0) * 1.1) / 100);
  let partnerShare = Math.round((pool * (o.partnerRate || 0)) / 100);
  const sellerShare = pool - partnerShare;
  let sellerNet = sellerShare - fee;
  let shortfall = 0;
  let fromPartner = 0;
  if (sellerNet < 0) {
    shortfall = -sellerNet;
    fromPartner = Math.min(shortfall, partnerShare);
    partnerShare -= fromPartner;
    sellerNet = 0;
  }
  const bonus = o.kind === "SUPPLIED" ? Math.round(((o.bonusBase === "SUPPLY" ? supply : sale) * (o.bonusRate || 0)) / 100) : 0;
  const partnerTotal = (o.kind === "SOURCED" ? supply : 0) + partnerShare + bonus;
  // 2026-12-07: 추가 수수료는 K 라이브 박스가 대신 지급하고 본사 공급 정산에서 뺀다(lib/orderFee.ts supplierSettle).
  //   예전 미리보기는 K 라이브 박스 몫에서 빼서 '본사가 내요' 문구와 숫자가 맞지 않았다.
  const platform = fee - (shortfall - fromPartner);
  return { sale, supply, pool, fee, sellerShare, sellerNet, shortfall, fromPartner, partnerShare, bonus, partnerTotal, platform, supplierGets: o.kind === "SUPPLIED" ? supply - bonus : 0 };
}

export default function PartnerSplitExample({
  partnerRate,
  sellerFeeRate,
  bonusRate,
  bonusBase,
  title = "예시로 미리 보기",
}: {
  partnerRate: number;
  sellerFeeRate: number;
  bonusRate: number;
  bonusBase: "SALE" | "SUPPLY";
  title?: string;
}) {
  const [sale, setSale] = useState("10000");
  const [supply, setSupply] = useState("4000");
  const [kind, setKind] = useState<ExampleKind>("SUPPLIED");
  const ex = splitExample({ sale: Number(sale), supply: Number(supply), partnerRate, sellerFeeRate, kind, bonusRate, bonusBase });
  const feeVat = Number(((sellerFeeRate || 0) * 1.1).toFixed(2));
  const input = "w-28 rounded-lg border border-gray-200 px-2 py-1.5 text-right text-sm focus:border-[#0050c8] focus:outline-none";
  const tab = (k: ExampleKind, label: string) => (
    <button
      type="button"
      onClick={() => setKind(k)}
      className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold ${kind === k ? "bg-white text-[#0050c8] shadow-sm ring-1 ring-[#c9dcfb]" : "text-gray-500"}`}
      data-testid={`split-example-${k}`}
    >
      {label}
    </button>
  );
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4" data-testid="split-example">
      <p className="text-sm font-bold text-gray-900">{title}</p>
      <div className="mt-3 flex gap-1 rounded-xl bg-gray-100 p-1">
        {tab("SUPPLIED", "본사 공급 상품")}
        {tab("SOURCED", "파트너 직접 소싱 상품")}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-gray-700">
        <label className="flex items-center gap-1.5">
          판매가
          <input inputMode="numeric" className={input} value={sale} onChange={(e) => setSale(e.target.value.replace(/[^0-9]/g, ""))} />
        </label>
        <label className="flex items-center gap-1.5">
          {kind === "SOURCED" ? "공급가(파트너 원가)" : "공급가"}
          <input inputMode="numeric" className={input} value={supply} onChange={(e) => setSupply(e.target.value.replace(/[^0-9]/g, ""))} />
        </label>
      </div>
      <div className="mt-3 divide-y divide-gray-50 text-[13px]">
        <Line label="나눌 금액 (판매가 − 공급가)" value={won(ex.pool)} />
        <Line label={`파트너 몫 ${pct(partnerRate)}`} value={won(ex.partnerShare + ex.fromPartner)} />
        <Line label={`셀러 몫 ${pct(100 - partnerRate)}`} value={won(ex.sellerShare)} />
        <Line label={`셀러 수수료 ${pct(feeVat)} (결제 금액 기준, 셀러 몫에서)`} value={`-${won(ex.fee)}`} />
        {ex.shortfall > 0 && <Line label="셀러 몫보다 많은 수수료 → 파트너 몫에서" value={`-${won(ex.fromPartner)}`} warn />}
        {kind === "SUPPLIED" && <Line label={`본사 추가 수수료 ${pct(bonusRate)} (${bonusBase === "SUPPLY" ? "공급가" : "판매가"} 기준, 파트너에게)`} value={`+${won(ex.bonus)}`} />}
      </div>
      <div className={`mt-3 grid gap-2 text-center ${kind === "SUPPLIED" ? "grid-cols-4" : "grid-cols-3"}`}>
        {kind === "SUPPLIED" && <Total label="공급사" value={ex.supplierGets} />}
        <Total label="파트너" value={ex.partnerTotal} accent />
        <Total label="셀러" value={ex.sellerNet} accent />
        <Total label="K 라이브 박스" value={ex.platform} />
      </div>
      {ex.shortfall > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800" data-testid="split-example-warn">
          셀러 몫({won(ex.sellerShare)})이 수수료({won(ex.fee)})보다 적어요. 셀러 정산은 0원이 되고 모자란 금액은 파트너 몫에서 빠져요.
        </p>
      )}
      <p className="mt-2 text-[11px] text-gray-500">
        합계 {won(ex.supplierGets + ex.partnerTotal + ex.sellerNet + ex.platform)} = 판매가 {won(ex.sale)}
        {kind === "SUPPLIED" && ex.bonus > 0 ? ` (추가 수수료 ${won(ex.bonus)}은 본사 공급 정산에서 빠져요)` : ""}
      </p>
    </div>
  );
}

function Line({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <span className={warn ? "text-amber-700" : "text-gray-600"}>{label}</span>
      <b className={warn ? "text-amber-700" : "text-gray-900"}>{value}</b>
    </div>
  );
}
function Total({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className={`rounded-xl px-2 py-2 ${accent ? "bg-[#e8f1ff]" : "bg-gray-50"}`}>
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className={`text-sm font-bold ${accent ? "text-[#0050c8]" : "text-gray-900"}`}>{won(value)}</p>
    </div>
  );
}
