// K 라이브 박스 최고관리자 대시보드 — 핵심 지표 8개 카드 (2026-12-06)
// 서버 컴포넌트. 계산은 lib/adminKpi(1시간 캐시). 실패해도 대시보드 나머지는 그대로 보인다.
// PC 한 줄 4장 · 모바일 한 줄 2장. 카드를 누르면 핵심 지표 상세로 간다.
import Link from "next/link";
import { getAdminKpi } from "@/lib/adminKpi/compute";
import type { KpiResult } from "@/lib/adminKpi/shared";
import { cnt, kstDateTime, rate, won } from "./format";

type Card = {
  no: string;
  group: "셀러" | "고객" | "상품·수익";
  title: string;
  value: string;
  small?: boolean; // 숫자 대신 글자(예: 활동 셀러 없음)일 때 조금 작게
  sub?: string;
  extra?: string; // 보조 둘째 줄(강조)
  warn?: string;
  formula: string;
  href: string;
  accent?: boolean;
};

const GROUP_TONE: Record<Card["group"], string> = {
  셀러: "bg-blue-50 text-blue-600",
  고객: "bg-teal-50 text-teal-600",
  "상품·수익": "bg-orange-50 text-orange-600",
};

function cards(k: KpiResult): Card[] {
  const a = k.activeSellers, ns = k.newSellers, rev = k.revenue, per = k.revenuePerSeller, aov = k.aov, cv = k.conversion, rp = k.repeat, pr = k.products, mg = k.margin;
  const noActive = !!a && a.value === 0;
  const noIzbeauSales = !!mg && mg.total.sales === 0;
  const diff = ns ? ns.thisWeek - ns.lastWeek : 0;
  return [
    { no: "01", group: "셀러", title: "활동 셀러 수", value: a ? cnt(a.value, "명") : "-", sub: a ? `승인 셀러 ${cnt(a.approved, "명")}` : undefined, formula: "최근 30일 동안 4회 이상 방송한 셀러", href: "/admin/kpi#active" },
    {
      no: "02", group: "셀러", title: "신규 셀러 유입", value: ns ? cnt(ns.thisWeek, "명") : "-",
      sub: ns ? `지난주 ${cnt(ns.lastWeek, "명")}${diff ? ` · ${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)}명` : ""}` : undefined,
      formula: "그 주에 가입 승인된 셀러 수", href: "/admin/kpi#new",
    },
    noActive
      ? { no: "03", group: "셀러", title: "셀러당 월 매출", value: "활동 셀러 없음", small: true, sub: rev ? `30일 매출 ${won(rev.total.amount)}` : undefined, formula: "최근 30일 셀러 매출 ÷ 활동 셀러 수", href: "/admin/kpi#revenue" }
      : { no: "03", group: "셀러", title: "셀러당 월 매출", value: per ? won(per.total) : "-", sub: per ? `카드 ${won(per.card)} · 간편계좌 ${won(per.bank)} · 몰 ${won(per.mall)}` : undefined, formula: "최근 30일 셀러 매출 ÷ 활동 셀러 수", href: "/admin/kpi#revenue" },
    { no: "04", group: "고객", title: "객단가", value: aov ? won(aov.total) : "-", sub: rev ? `30일 매출 ${won(rev.total.amount)} · ${cnt(rev.total.count, "건")}` : undefined, formula: "매출 ÷ 주문 건수", href: "/admin/kpi#revenue" },
    {
      no: "05", group: "고객", title: "라방 구매 전환율", value: cv ? rate(cv.rate) : "-",
      sub: cv ? `구매 ${cnt(cv.buyers, "명")} / 시청 ${cnt(cv.viewers, "명")}${cv.estimatedLives ? " · 추정 포함" : ""}` : undefined,
      // 2026-12-06 자체 송출(동시 송출 없음) 방송만 = 정확 기준
      extra: cv ? (cv.selfLives > 0 ? `자체 송출 ${rate(cv.selfRate)} (정확 기준 · ${cnt(cv.selfLives, "회")})` : "자체 송출 방송 없음") : undefined,
      formula: "라방 구매자 수 ÷ 라방 시청자 수", href: "/admin/kpi#conversion",
    },
    { no: "06", group: "고객", title: "재구매율", value: rp ? rate(rp.rate) : "-", sub: rp ? `${cnt(rp.repeaters, "명")} / ${cnt(rp.customers, "명")}` : undefined, formula: "90일 안에 2회 이상 산 고객 ÷ 전체 구매 고객 (크루 포함)", href: "/admin/kpi#repeat" },
    { no: "07", group: "상품·수익", title: "판매 상품 수", value: pr ? cnt(pr.total, "개") : "-", sub: pr ? `상품관리 ${cnt(pr.catalog)} · 몰 전용 ${cnt(pr.mallOnly)} · 셀러 상품 ${cnt(pr.direct + pr.quick)}` : undefined, formula: "K 라이브 박스에서 판매 중인 상품 수 (상품 단위)", href: "/admin/kpi#products" },
    noIzbeauSales
      ? { no: "08", group: "상품·수익", title: "본사 마진율", value: "판매 없음", small: true, sub: "최근 30일 본사 공급 상품 판매 없음", formula: "(매출 − 원가 − 파트너·셀러 마진 − 물류비) ÷ 매출", href: "/admin/kpi/margin", accent: true }
      : {
          no: "08", group: "상품·수익", title: "본사 마진율", value: mg ? rate(mg.rate) : "-", accent: true,
          sub: mg ? `마진 ${won(mg.margin)} · 실질 ${rate(mg.realRate)}` : undefined,
          warn: mg && mg.missingCostProducts > 0 ? `원가 미입력 ${mg.missingCostProducts}개${mg.costZeroed ? " (0원으로 계산)" : ""}` : undefined,
          formula: "(매출 − 원가 − 파트너·셀러 마진 − 물류비) ÷ 매출", href: "/admin/kpi/margin",
        },
  ];
}

export default async function AdminKpiSection() {
  let k: KpiResult | null = null;
  try {
    k = await getAdminKpi();
  } catch (e) {
    console.error("[AdminKpiSection]", e);
  }
  if (!k) {
    return (
      <div className="rounded-xl border border-gray-100 bg-white px-4 py-3 text-[12px] text-gray-500" data-testid="admin-kpi-error">
        핵심 지표를 지금 계산하지 못했어요. 잠시 뒤 다시 열어 주세요. <Link href="/admin/kpi" className="font-semibold text-gray-800 underline">핵심 지표 보기</Link>
      </div>
    );
  }
  return (
    <section data-testid="admin-kpi-section">
      <div className="mb-2 flex items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-gray-900">핵심 지표</h2>
          <p className="mt-0.5 text-[10px] text-gray-400">{kstDateTime(k.computedAt)} 계산 · 1시간마다 갱신</p>
        </div>
        <Link href="/admin/kpi" className="flex-shrink-0 text-[11px] font-semibold text-gray-500 hover:text-gray-900">자세히 보기 →</Link>
      </div>
      {k.errors.length > 0 && (
        <p className="mb-2 text-[11px] text-amber-600">일부 항목을 계산하지 못했어요: {k.errors.map((e) => e.section).join(", ")}</p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {cards(k).map((c) => (
          <Link
            key={c.no}
            href={c.href}
            className={`group flex min-h-[148px] flex-col rounded-xl border bg-white p-3 transition-all hover:shadow-sm sm:p-4 ${c.accent ? "border-pink-100 hover:border-pink-200" : "border-gray-100 hover:border-gray-200"}`}
            data-testid={`admin-kpi-${c.no}`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className={`font-serif text-[15px] italic leading-none ${c.accent ? "text-pink-600" : "text-blue-700"}`}>{c.no}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-medium ${GROUP_TONE[c.group]}`}>{c.group}</span>
            </div>
            <p className="mt-2 text-[11px] font-semibold text-gray-500 sm:text-[12px]">{c.title}</p>
            <p className={`mt-0.5 font-bold leading-tight ${c.accent ? "text-pink-600" : "text-gray-900"} ${c.small ? "text-[15px] sm:text-base" : "text-lg sm:text-xl"}`}>{c.value}</p>
            {c.sub && <p className="mt-1 text-[10px] leading-snug text-gray-400">{c.sub}</p>}
            {c.extra && <p className="mt-0.5 text-[10px] font-medium leading-snug text-blue-600">{c.extra}</p>}
            {c.warn && <p className="mt-0.5 text-[10px] leading-snug text-amber-600">{c.warn}</p>}
            <p className="mt-auto line-clamp-2 border-t border-gray-50 pt-2 text-[9px] leading-snug text-gray-300 sm:text-[10px]">{c.formula}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
