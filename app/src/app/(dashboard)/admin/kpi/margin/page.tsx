// 최고관리자 > 핵심 지표 > 본사 마진 (2026-12-06, K 라이브 박스)
import Link from "next/link";
import { requireSuperAdminPage } from "@/lib/adminPageGuard";
import { getAdminKpi } from "@/lib/adminKpi/compute";
import { marginOf, pct, realMarginOf, type MarginPart } from "@/lib/adminKpi/shared";
import KpiRefreshButton from "@/components/admin/kpi/KpiRefreshButton";
import IzbeauCostEditor from "@/components/admin/kpi/IzbeauCostEditor";
import { cnt, kstDateTime, rate, won } from "@/components/admin/kpi/format";

export const dynamic = "force-dynamic";

const th = "px-2 py-1.5 text-left text-[11px] font-semibold text-gray-500";
const td = "px-2 py-1.5 text-[12px] text-gray-800";

function Waterfall({ p }: { p: MarginPart }) {
  const steps: { label: string; v: number; tone: string; minus?: boolean }[] = [
    { label: "매출", v: p.sales, tone: "bg-gray-800" },
    { label: "원가", v: p.cost, tone: "bg-red-400", minus: true },
    { label: "파트너·셀러 몫", v: p.sellerPartner, tone: "bg-orange-400", minus: true },
    { label: "물류비", v: p.shipping, tone: "bg-amber-400", minus: true },
    { label: "마진", v: marginOf(p), tone: "bg-pink-600" },
    { label: "본사→K 라이브 박스 수수료", v: p.izbeauFee, tone: "bg-sky-400", minus: true },
    { label: "파트너 추가·K 브랜드몰 수수료", v: p.bonus + p.partnerFee, tone: "bg-sky-400", minus: true },
    { label: "에이전시 수수료", v: p.agencyFee, tone: "bg-sky-400", minus: true },
    { label: "카드 결제 수수료(몰)", v: p.cardFee, tone: "bg-sky-400", minus: true },
    { label: "실질 마진", v: realMarginOf(p), tone: "bg-pink-800" },
  ];
  const max = Math.max(1, p.sales);
  return (
    <div className="space-y-1.5" data-testid="margin-waterfall">
      {steps.map((s) => (
        <div key={s.label} className="grid grid-cols-[150px_1fr_110px] items-center gap-2 text-[12px] sm:grid-cols-[190px_1fr_130px]">
          <span className="text-gray-600">{s.minus ? "− " : ""}{s.label}</span>
          <span className="h-3 rounded bg-gray-50">
            <span className={`block h-3 rounded ${s.tone}`} style={{ width: `${Math.min(100, Math.max(0, (Math.abs(s.v) / max) * 100))}%` }} />
          </span>
          <span className={`text-right font-semibold ${s.v < 0 ? "text-red-600" : "text-gray-900"}`}>{won(s.v)}</span>
        </div>
      ))}
    </div>
  );
}

export default async function AdminKpiMarginPage() {
  await requireSuperAdminPage();
  const k = await getAdminKpi();
  const m = k.margin;
  const err = k.errors.find((e) => e.section === "본사 마진율");
  const parts: [string, MarginPart][] = m ? [["카드", m.byPay.card], ["간편계좌", m.byPay.bank], ["K 브랜드몰", m.byPay.mall], ["전체", m.total]] : [];
  const withSales = m ? m.products.filter((x) => x.sales > 0 && x.rate !== null) : [];
  const top = [...withSales].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)).slice(0, 10);
  const bottom = [...withSales].sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0)).slice(0, 10);
  return (
    <div className="animate-fade-in space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin/kpi" className="text-[11px] text-gray-400 hover:text-gray-600">← 핵심 지표</Link>
          <h1 className="text-lg font-bold text-gray-900 sm:text-xl">본사 마진율</h1>
          <p className="mt-0.5 text-xs text-gray-400">최근 30일 · 본사 공급 상품만(파트너 직접 소싱·셀러 직접 상품 제외) · {kstDateTime(k.computedAt)} 계산</p>
        </div>
        <KpiRefreshButton />
      </div>

      {err && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-800">계산하지 못했어요: {err.message}</div>}

      {m && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["본사 마진율", rate(m.rate), "text-pink-600"],
              ["마진", won(m.margin), "text-gray-900"],
              ["실질 마진율", rate(m.realRate), "text-pink-800"],
              ["실질 마진", won(m.realMargin), "text-gray-900"],
            ].map(([l, v, c]) => (
              <div key={l} className="rounded-xl border border-gray-100 bg-white p-3 sm:p-4">
                <p className="text-[10px] text-gray-400">{l}</p>
                <p className={`mt-1 text-base font-bold sm:text-xl ${c}`}>{v}</p>
              </div>
            ))}
          </div>

          {m.total.sales === 0 && (
            <div className="rounded-xl border border-gray-100 bg-white px-4 py-3 text-[12px] text-gray-500" data-testid="margin-no-sales">
              최근 30일 동안 팔린 본사 공급 상품이 없어 마진율을 계산할 수 없어요. (셀러 직접 상품·파트너 직접 소싱 상품, 상품이 연결되지 않은 주문서 결제는 마진 계산에 들어가지 않아요)
            </div>
          )}

          {m.missingCostProducts > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-800" data-testid="margin-missing-cost">
              최근 30일 팔린 상품 중 <b>{cnt(m.missingCostProducts, "개")}</b>의 원가가 비어 있어요 —{" "}
              {m.costZeroed && !m.costEstimated ? "원가 0원으로 계산해 마진이 실제보다 높게 보여요." : `공급가 × 기본 원가율(${k.settings.defaultCostRate}%)로 계산했어요.`} 아래에서 원가를 넣어 주세요.
            </div>
          )}

          <section className="rounded-xl border border-gray-100 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-bold text-gray-900">계산 흐름 (전체)</h2>
            <p className="mt-0.5 text-[11px] text-gray-400">마진율 = (매출 − 원가 − 파트너·셀러 마진 − 물류비) ÷ 매출 · 실질 마진율은 본사가 내는 수수료까지 뺀 값</p>
            <div className="mt-3"><Waterfall p={m.total} /></div>
          </section>

          <section className="rounded-xl border border-gray-100 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-bold text-gray-900">결제 수단별</h2>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead><tr>{["구분", "매출", "원가", "파트너·셀러 몫", "물류비", "마진", "마진율", "본사 부담 수수료", "실질 마진율"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
                <tbody>{parts.map(([l, p]) => {
                  const fee = p.izbeauFee + p.bonus + p.agencyFee + p.partnerFee + p.cardFee;
                  return (
                    <tr key={l} className={`border-t border-gray-50 ${l === "전체" ? "font-bold" : ""}`}>
                      <td className={td}>{l} <span className="text-[10px] font-normal text-gray-400">{cnt(p.orderCount, "건")}</span></td>
                      <td className={`${td} text-right`}>{won(p.sales)}</td><td className={`${td} text-right`}>{won(p.cost)}</td><td className={`${td} text-right`}>{won(p.sellerPartner)}</td>
                      <td className={`${td} text-right`}>{won(p.shipping)}</td><td className={`${td} text-right`}>{won(marginOf(p))}</td><td className={`${td} text-right`}>{rate(pct(marginOf(p), p.sales))}</td>
                      <td className={`${td} text-right`}>{won(fee)}</td><td className={`${td} text-right`}>{rate(pct(realMarginOf(p), p.sales))}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
            <p className="mt-2 text-[10px] text-gray-400">
              파트너·셀러 몫: 셀러샵 주문 = 매출 − 공급가 / K 브랜드몰 = 본사가 낸 셀러 적립금(크루 포인트 포함). 본사 부담 수수료: 본사→K 라이브 박스 수수료 + 파트너 추가 수수료·K 브랜드몰 수수료 + 에이전시 수수료 + 몰 카드 결제 수수료.
              물류비: 일반 {won(k.settings.shipCostMain)}/건 · 몰 {won(k.settings.shipCostMall)}/건 (지표 설정에서 변경). 구매자가 낸 배송비는 넣지 않았어요.
            </p>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            {[["마진율 높은 상품 10", top], ["마진율 낮은 상품 10", bottom]].map(([title, list]) => (
              <div key={String(title)} className="rounded-xl border border-gray-100 bg-white p-4">
                <h2 className="text-sm font-bold text-gray-900">{String(title)}</h2>
                <p className="mt-0.5 text-[10px] text-gray-400">상품별 마진 = 공급가(몰은 판매금액) − 원가, 물류비·수수료 배분 전</p>
                <table className="mt-2 w-full"><thead><tr><th className={th}>상품</th><th className={`${th} text-right`}>매출</th><th className={`${th} text-right`}>마진율</th></tr></thead>
                  <tbody>{(list as typeof top).map((r) => (
                    <tr key={r.key} className="border-t border-gray-50">
                      <td className={`${td} max-w-[200px] truncate`}>{r.name}{!r.costKnown && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-600">원가 없음</span>}</td>
                      <td className={`${td} text-right`}>{won(r.sales)}</td><td className={`${td} text-right`}>{rate(r.rate)}</td>
                    </tr>))}
                    {(list as typeof top).length === 0 && <tr><td className={`${td} text-gray-400`} colSpan={3}>최근 30일 판매가 없어요.</td></tr>}
                  </tbody></table>
              </div>
            ))}
          </section>
        </>
      )}

      <section className="rounded-xl border border-gray-100 bg-white p-4 sm:p-5" id="costs">
        <h2 className="text-sm font-bold text-gray-900">본사 원가 입력</h2>
        <p className="mt-0.5 text-[11px] text-gray-400">1개당 원가(매입가). 최고관리자만 보여요. 원가를 넣은 뒤 처음 계산할 때 그 주문의 원가가 고정돼, 나중에 원가를 바꿔도 지난 주문 마진은 그대로예요.</p>
        <div className="mt-3"><IzbeauCostEditor /></div>
      </section>
    </div>
  );
}
