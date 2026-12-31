"use client";
// 수수료 설정 (최고관리자, 2026-11-24 회의 반영)
// K 라이브 박스(라이브 판매)와 몰(K 브랜드몰) 매출·수수료를 따로 본다. 본사 공급 수수료는 카테고리별(뷰티 3%).
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { MonthStepper } from "@/components/shared/DateRangeBar";
import { AGENCY_LABEL, MALL_NAME, SELLER_SERVICE_NAME } from "@/lib/accountLabels";

const ACCENT = "#0050c8";
const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const btn = "flex-shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50";
// 저장·추가 버튼: 연한 톤(앱 버튼 색 통일 2026-11-24)
const SOFT = "bg-[#e8f1ff] text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff]";
const box = "rounded-2xl border border-gray-200 bg-white p-5";
const SRC: Record<string, string> = { SET: "직접 정함", PARENT: "위 카테고리 값", BEAUTY: "뷰티 기본 3%", OTHER: "기타 값", DEFAULT: "기본 3%", NONE: "미설정" };

type Cat = { id: string; name: string; parentId: string | null; rate: number | null; source: string };
type Resp = {
  hq: boolean;
  thisMonth: string;
  config: { sellerFeeRate: number; sellerFeeRateVat: number; categoryRates: Record<string, number>; otherRate: number | null; mallPlatformRate: number | null; cardRate?: number; cardRateSet?: boolean; mallRewardPayer?: "HQ" | "KLIVEBOX"; partnerMallRate?: number };
  categories: Cat[];
  report: {
    month: string;
    main: null | { sales: number; fee: number; unsetSales: number; byCategory: { categoryId: string | null; name: string; rate: number | null; source: string; sales: number; fee: number }[] };
    mall: { sales: number; rate: number | null; fee: number | null; cardFee?: number; netBase?: number };
  };
  agency: { kliveboxRate: number; mallRate: number; kliveboxBase?: "SALE" | "SUPPLY" };
  mall: { sellerRate: number; discountRate: number } | null;
  error?: string;
};

function Row({ label, value, hint, href, linkLabel }: { label: string; value: string; hint?: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-50 py-2.5 last:border-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-gray-900">{label}</p>
        {hint && <p className="text-[11px] text-gray-500">{hint}</p>}
      </div>
      <div className="flex items-center gap-2">
        <b className="text-sm" style={{ color: ACCENT }}>{value}</b>
        {href && (
          <Link href={href} className="rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50">
            {linkLabel ?? "바꾸기"}
          </Link>
        )}
      </div>
    </div>
  );
}

export default function FeeConsole() {
  const { appAlert } = useAppDialog();
  const [month, setMonth] = useState("");
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [other, setOther] = useState("");
  const [mallRate, setMallRate] = useState("");
  const [cardRate, setCardRate] = useState("");
  const [payer, setPayer] = useState<"HQ" | "KLIVEBOX">("HQ");
  const [partnerRate, setPartnerRate] = useState("");
  const load = useCallback(async (m?: string) => {
    try {
      const r = await fetch(`/api/admin/fees${m ? `?month=${m}` : ""}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      setD(j);
      setMonth(j.report.month);
      setRates(Object.fromEntries(Object.entries(j.config.categoryRates).map(([k, v]) => [k, String(v)])));
      setOther(j.config.otherRate == null ? "" : String(j.config.otherRate));
      setMallRate(j.config.mallPlatformRate == null ? "" : String(j.config.mallPlatformRate));
      setCardRate(j.config.cardRateSet ? String(j.config.cardRate) : "");
      setPayer(j.config.mallRewardPayer === "KLIVEBOX" ? "KLIVEBOX" : "HQ");
      setPartnerRate(j.config.partnerMallRate == null || j.config.partnerMallRate === 2 ? "" : String(j.config.partnerMallRate));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // 카테고리를 위·아래 순서로(아래 카테고리는 들여쓰기)
  const ordered = useMemo(() => {
    const cats = d?.categories ?? [];
    const kids = new Map<string | null, Cat[]>();
    for (const c of cats) kids.set(c.parentId && cats.some((x) => x.id === c.parentId) ? c.parentId : null, [...(kids.get(c.parentId && cats.some((x) => x.id === c.parentId) ? c.parentId : null) ?? []), c]);
    const out: { c: Cat; depth: number }[] = [];
    const walk = (pid: string | null, depth: number) => {
      for (const c of kids.get(pid) ?? []) {
        out.push({ c, depth });
        if (depth < 4) walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [d]);

  const save = async (body: any, ok: string) => {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/fees", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "저장하지 못했어요.");
      await appAlert(ok);
      await load(month);
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="py-16 text-center text-sm text-red-600">{err}</p>;
  if (!d) return <p className="py-16 text-center text-sm text-gray-500">불러오는 중…</p>;
  const rep = d.report;

  return (
    <div className="space-y-5" data-testid="fee-console">
      <div>
        <h1 className="text-xl font-bold text-gray-900">수수료 설정</h1>
        <p className="mt-1 text-sm text-gray-600">
          {d.hq
            ? `${SELLER_SERVICE_NAME}(라이브 판매)와 ${MALL_NAME}(몰)의 매출을 따로 잡고, 수수료도 따로 정해요. 셀러 정산 계산은 바꾸지 않고, 본사와 주고받을 금액을 달마다 확인하는 곳이에요.`
            : `${MALL_NAME} 셀러·${AGENCY_LABEL} 기본 수수료를 한곳에서 확인해요.`}
        </p>
      </div>

      {d.hq && (
        <section className={box} data-testid="fee-card">
          <h2 className="text-base font-bold text-gray-900">카드 결제 수수료 ({SELLER_SERVICE_NAME}·{MALL_NAME} 공통)</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
            구매자가 카드로 낸 금액에 붙는 결제 수수료율이에요(기본 2.86% = 2.6% + 부가세). {SELLER_SERVICE_NAME} 판매분은 {SELLER_SERVICE_NAME}가 부담하고, {MALL_NAME} 판매분은 결제 금액에서 먼저 뺀 뒤 남은 금액을 본사가 나눠요. 바꾼 값은 앞으로 들어오는 주문부터 적용돼요(이미 받은 {MALL_NAME} 주문은 주문 당시 값 그대로).
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-sm text-gray-700">지금 <b style={{ color: ACCENT }}>{d.config.cardRate ?? 2.86}%</b>{d.config.cardRateSet ? "" : " (기본)"}</span>
            <input className="h-8 w-24 rounded-lg border border-gray-300 px-2 text-xs" inputMode="decimal" placeholder="비우면 2.86" value={cardRate} onChange={(e) => setCardRate(e.target.value)} aria-label="카드 결제 수수료율" data-testid="fee-card-input" />
            <span className="text-xs text-gray-500">%</span>
            <button className={`${btn} ${SOFT}`} disabled={busy} onClick={() => save({ cardRate }, "카드 결제 수수료율을 저장했어요.")} data-testid="fee-save-card">저장</button>
          </div>
        </section>
      )}

      {d.hq && (
        <section className={box} data-testid="fee-main">
          <h2 className="text-base font-bold text-gray-900">{SELLER_SERVICE_NAME} (라이브 판매)</h2>
          <div className="mt-2">
            <Row label={`셀러 → ${SELLER_SERVICE_NAME} 플랫폼 수수료`} value={`${d.config.sellerFeeRateVat}% (부가세 포함)`} hint={`= ${d.config.sellerFeeRate}% + 부가세. 셀러 정산에서 빼요(셀러별로 따로 정한 값이 있으면 그 값).`} href="/admin/settings" linkLabel="권한 설정에서 바꾸기" />
            <Row label={`${AGENCY_LABEL} 수수료(기본, 본사가 지급)`} value={`${d.agency.kliveboxRate}% · ${d.agency.kliveboxBase === "SUPPLY" ? "공급가 기준" : "판매가 기준"}`} hint={`소속 셀러가 판 본사 공급 상품 × 수수료(파트너 직접 소싱·셀러 직접 상품 제외). 본사가 내고, ${SELLER_SERVICE_NAME}가 대신 지급한 뒤 본사 정산에서 빼요. ${AGENCY_LABEL}마다 율을 바꿀 수 있어요.`} href="/admin/accounts?tab=agency" linkLabel={`${AGENCY_LABEL} 관리`} />
          </div>
          <h3 className="mt-4 text-sm font-bold text-gray-900">본사 → {SELLER_SERVICE_NAME} 수수료 (기본 3%, 카테고리별로 바꿀 수 있음)</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
            본사가 공급한 상품이 {SELLER_SERVICE_NAME}에서 팔리면 결제한 상품 금액(할인 뒤, 배송비 제외)의 몇 %를 본사가 {SELLER_SERVICE_NAME}에 주는지예요. 아무 값도 넣지 않으면 모든 카테고리 3%예요. 바꾸려면 카테고리 칸이나 ‘기타 카테고리’ 칸에 넣어 주세요(카테고리 값 → 위 카테고리 값 → 기타 값 → 기본 3% 순서). 셀러가 직접 올린 상품·파트너가 직접 소싱한 상품은 계산하지 않아요. 파트너 추가 수수료·{AGENCY_LABEL} 수수료는 본사가 따로 내요.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="[&_th]:whitespace-nowrap w-full min-w-[520px] text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr className="border-b border-gray-100"><th className="py-2">카테고리</th><th>지금 적용</th><th className="w-36">직접 정하기(%)</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {ordered.map(({ c, depth }) => (
                  <tr key={c.id}>
                    <td className="py-2" style={{ paddingLeft: depth * 16 }}>{depth ? "└ " : ""}{c.name}</td>
                    <td className="text-xs">
                      <b className={c.rate == null ? "text-amber-700" : "text-gray-900"}>{c.rate == null ? "미설정" : `${c.rate}%`}</b> <span className="text-gray-400">· {SRC[c.source] ?? c.source}</span>
                    </td>
                    <td>
                      <input className="h-8 w-24 rounded-lg border border-gray-300 px-2 text-xs" inputMode="decimal" placeholder="비움" value={rates[c.id] ?? ""} onChange={(e) => setRates((r) => ({ ...r, [c.id]: e.target.value }))} aria-label={`${c.name} 수수료`} />
                    </td>
                  </tr>
                ))}
                <tr className="bg-gray-50/60">
                  <td className="py-2 font-semibold">기타 카테고리(값이 없는 나머지 전부)</td>
                  <td className="text-xs text-gray-500">{d.config.otherRate == null ? "3% (기본)" : `${d.config.otherRate}%`}</td>
                  <td><input className="h-8 w-24 rounded-lg border border-gray-300 px-2 text-xs" inputMode="decimal" placeholder="비우면 3" value={other} onChange={(e) => setOther(e.target.value)} aria-label="기타 카테고리 수수료" /></td>
                </tr>
              </tbody>
            </table>
            {ordered.length === 0 && <p className="py-4 text-center text-xs text-gray-500">카테고리가 없어요. 상품 관리 &gt; 카테고리에서 먼저 만들어 주세요.</p>}
          </div>
          <div className="mt-3 flex justify-end">
            <button className={`${btn} ${SOFT}`} disabled={busy} onClick={() => save({ categoryRates: rates, otherRate: other }, "카테고리 수수료를 저장했어요.")} data-testid="fee-save-cats">
              카테고리 수수료 저장
            </button>
          </div>
        </section>
      )}

      <section className={box} data-testid="fee-mall">
        <h2 className="text-base font-bold text-gray-900">{MALL_NAME} (몰)</h2>
        <div className="mt-2">
          {d.mall && <Row label="셀러 판매 수익(기본 적립률)" value={`${d.mall.sellerRate}%`} hint={`셀러 쿠폰·코드로 들어온 크루 구매 금액의 몇 %를 셀러에게 주는지예요. 회원 할인 ${d.mall.discountRate}%. 셀러마다 바꿀 수 있어요.`} href="/admin/mall?tab=rates" linkLabel="몰 비율 설정" />}
          <Row label={`${AGENCY_LABEL} 수수료(기본)`} value={`${d.agency.mallRate}%`} hint={`소속 셀러의 ${MALL_NAME} 매출 × 수수료.`} href="/admin/accounts?tab=agency" linkLabel={`${AGENCY_LABEL} 관리`} />
        </div>
        {d.hq && (
          <div className="mt-3 rounded-xl bg-gray-50 p-3">
            <p className="text-sm font-semibold text-gray-900">본사 → {SELLER_SERVICE_NAME} 수수료 ({MALL_NAME} 매출 기준)</p>
            <p className="mt-0.5 text-[11px] text-gray-500">{MALL_NAME}에서 팔린 금액(할인 뒤, 배송비 제외)에서 카드 결제 수수료를 뺀 금액의 몇 %를 본사가 {SELLER_SERVICE_NAME}에 주는지예요. 비워 두면 기본 3%예요. 소속 {AGENCY_LABEL}·파트너 수수료도 본사가 내요.</p>
            <div className="mt-2 flex items-center gap-2">
              <input className="h-8 w-24 rounded-lg border border-gray-300 px-2 text-xs" inputMode="decimal" placeholder="비우면 3" value={mallRate} onChange={(e) => setMallRate(e.target.value)} aria-label="몰 플랫폼 수수료" />
              <span className="text-xs text-gray-500">%</span>
              <button className={`${btn} ${SOFT}`} disabled={busy} onClick={() => save({ mallPlatformRate: mallRate }, "저장했어요.")} data-testid="fee-save-mall">저장</button>
            </div>
          </div>
        )}
        {d.hq && (
          <>
            <div className="mt-3 rounded-xl bg-gray-50 p-3" data-testid="fee-partner-mall">
              <p className="text-sm font-semibold text-gray-900">파트너 수수료 (기본, 본사가 지급)</p>
              <p className="mt-0.5 text-[11px] text-gray-500">소속 셀러가 {MALL_NAME}에서 판 금액(카드 결제 수수료를 뺀 금액)의 몇 %를 파트너에게 주는지예요. 비워 두면 기본 2%예요. 파트너마다 바꿀 수 있어요(파트너 배분 비율 화면).</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-gray-700">지금 <b style={{ color: ACCENT }}>{d.config.partnerMallRate ?? 2}%</b></span>
                <input className="h-8 w-24 rounded-lg border border-gray-300 px-2 text-xs" inputMode="decimal" placeholder="비우면 2" value={partnerRate} onChange={(e) => setPartnerRate(e.target.value)} aria-label="파트너 K 브랜드몰 수수료" data-testid="fee-partner-mall-input" />
                <span className="text-xs text-gray-500">%</span>
                <button className={`${btn} ${SOFT}`} disabled={busy} onClick={() => save({ partnerMallRate: partnerRate }, "파트너 수수료를 저장했어요.")} data-testid="fee-save-partner-mall">저장</button>
                <Link href="/admin/middle-admins#partner-split" className="rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50">파트너별로 바꾸기</Link>
              </div>
            </div>
            <div className="mt-3 rounded-xl bg-gray-50 p-3" data-testid="fee-reward-payer">
              <p className="text-sm font-semibold text-gray-900">셀러 적립금은 누가 내나요?</p>
              <p className="mt-0.5 text-[11px] text-gray-500">{MALL_NAME}에서 셀러에게 쌓이는 적립금(카드 결제 수수료를 뺀 금액 기준)을 내는 쪽이에요. 기본은 본사예요. 바꾸면 앞으로 들어오는 주문부터 적용돼요.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {(["HQ", "KLIVEBOX"] as const).map((v) => (
                  <label key={v} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${payer === v ? "border-[#0050c8] bg-[#e8f1ff] text-[#0050c8]" : "border-gray-200 bg-white text-gray-700"}`}>
                    <input type="radio" className="sr-only" name="reward-payer" checked={payer === v} onChange={() => setPayer(v)} data-testid={`fee-payer-${v}`} />
                    {v === "HQ" ? "본사" : SELLER_SERVICE_NAME}
                  </label>
                ))}
                <button className={`${btn} ${SOFT}`} disabled={busy || payer === (d.config.mallRewardPayer ?? "HQ")} onClick={() => save({ mallRewardPayer: payer }, "저장했어요.")} data-testid="fee-save-payer">저장</button>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-dashed border-gray-200 p-3 text-[11px] leading-relaxed text-gray-600" data-testid="fee-mall-flow">
              <p className="font-semibold text-gray-800">{MALL_NAME} 돈 나누는 순서</p>
              <p className="mt-1">① 구매자 결제 금액은 모두 {SELLER_SERVICE_NAME}로 들어와요. ② 카드 결제 수수료({d.config.cardRate ?? 2.86}%)를 먼저 빼요. ③ 남은 금액에서 {SELLER_SERVICE_NAME} 수수료({d.config.mallPlatformRate ?? 3}%), 셀러 적립금({d.mall?.sellerRate ?? 10}%), {AGENCY_LABEL} 또는 파트너 수수료({d.agency.mallRate}% / {d.config.partnerMallRate ?? 2}%)를 나눠요. ④ 나머지와 배송비(카드 수수료 뺀 금액)는 본사 정산이에요.</p>
            </div>
          </>
        )}
      </section>

      <section className={box} data-testid="fee-report">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-gray-900">월별 금액(참고)</h2>
          {month && <MonthStepper value={month} max={d.thisMonth} onChange={(m) => load(m)} />}
        </div>
        <p className="mt-1 text-[11px] text-gray-500">결제 완료 주문(그달 결제일), 취소·환불·반품 제외, 배송비·부분취소 차감 기준이에요. 실제 주고받는 금액은 본사와 확인해 주세요.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {rep.main && (
            <div className="rounded-xl border border-gray-100 p-4">
              <p className="text-xs text-gray-500">{SELLER_SERVICE_NAME} · 본사 공급 상품 매출</p>
              <p className="mt-1 text-lg font-bold text-gray-900">{won(rep.main.sales)}</p>
              <p className="mt-1 text-sm">본사 → {SELLER_SERVICE_NAME} <b style={{ color: ACCENT }}>{won(rep.main.fee)}</b></p>
              {rep.main.unsetSales > 0 && <p className="mt-1 text-[11px] text-amber-700">수수료 미설정 카테고리 매출 {won(rep.main.unsetSales)}은 빠져 있어요. 위에서 값을 넣어 주세요.</p>}
            </div>
          )}
          <div className="rounded-xl border border-gray-100 p-4">
            <p className="text-xs text-gray-500">{MALL_NAME} 매출</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{won(rep.mall.sales)}</p>
            {d.hq && rep.mall.netBase != null && <p className="mt-1 text-[11px] text-gray-500">카드 결제 수수료 − {won(rep.mall.cardFee ?? 0)} → 나누는 기준 {won(rep.mall.netBase)}</p>}
            {d.hq && <p className="mt-1 text-sm">본사 → {SELLER_SERVICE_NAME} {rep.mall.fee == null ? <span className="text-amber-700">수수료 미정</span> : <b style={{ color: ACCENT }}>{won(rep.mall.fee)} ({rep.mall.rate}%)</b>}</p>}
          </div>
        </div>
        {rep.main && rep.main.byCategory.length > 0 && (
          <table className="[&_th]:whitespace-nowrap mt-3 w-full text-xs">
            <thead className="text-gray-500"><tr className="border-b border-gray-100"><th className="py-1.5 text-left font-medium">카테고리</th><th className="text-right font-medium">매출</th><th className="text-right font-medium">수수료율</th><th className="text-right font-medium">본사 → {SELLER_SERVICE_NAME}</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {rep.main.byCategory.map((r) => (
                <tr key={r.categoryId ?? "none"}>
                  <td className="py-1.5">{r.name}</td>
                  <td className="text-right">{won(r.sales)}</td>
                  <td className={`text-right ${r.rate == null ? "text-amber-700" : ""}`}>{r.rate == null ? "미설정" : `${r.rate}%`}</td>
                  <td className="text-right font-semibold">{won(r.fee)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
