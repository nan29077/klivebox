"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { Card } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import {
  DEVICE_LABELS,
  IN_APP_LABELS,
  PAGE_TYPE_LABELS,
  SOURCE_LABELS,
  addDays,
  kstDay,
} from "@/lib/analytics/classify";

// ─── 응답 타입 (api/admin/stats) ───
interface DimRow { key: string; visitors: number; sessions: number; pageViews: number; extra: number; bounces: number }
interface StatsResponse {
  ready: boolean;
  from: string;
  to: string;
  firstDay?: string | null;
  totals?: { visitors: number; uniqueVisitors: number | null; sessions: number; pageViews: number; newVisitors: number; bounces: number };
  series?: { day: string; visitors: number; sessions: number; pageViews: number; newVisitors: number }[];
  dims?: Record<string, DimRow[]>;
  shopNames?: Record<string, string>;
  settings: { ga4Id: string; gscCode: string };
}

type TabKey = "overview" | "source" | "shop" | "page" | "device" | "connect";
type PresetKey = "today" | "yesterday" | "7d" | "30d" | "90d" | "custom";

const PRESETS: { key: Exclude<PresetKey, "custom">; label: string }[] = [
  { key: "today", label: "오늘" },
  { key: "yesterday", label: "어제" },
  { key: "7d", label: "7일" },
  { key: "30d", label: "30일" },
  { key: "90d", label: "90일" },
];

function presetRange(p: Exclude<PresetKey, "custom">): { from: string; to: string } {
  const t = kstDay();
  switch (p) {
    case "today": return { from: t, to: t };
    case "yesterday": return { from: addDays(t, -1), to: addDays(t, -1) };
    case "7d": return { from: addDays(t, -6), to: t };
    case "30d": return { from: addDays(t, -29), to: t };
    case "90d": return { from: addDays(t, -89), to: t };
  }
}

const fmt = (v: number) => v.toLocaleString("ko-KR");
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 1000) / 10}%` : "-");

const sourceLabel = (k: string) => (SOURCE_LABELS as Record<string, string>)[k] ?? k;
const pageTypeLabel = (k: string) => (PAGE_TYPE_LABELS as Record<string, string>)[k] ?? k;

// 유입 경로 색 (같은 경로는 어느 표에서나 같은 색)
const SOURCE_COLORS: Record<string, string> = {
  NAVER_SEARCH: "#03c75a", NAVER_BLOG: "#2db400", NAVER_CAFE: "#58a63a", NAVER_ETC: "#8fcf6b",
  GOOGLE: "#4285f4", DAUM: "#ff5a4a", BING: "#00809d", KAKAOTALK: "#f2c200", INSTAGRAM: "#d6297a",
  YOUTUBE: "#e62117", FACEBOOK: "#1877f2", THREADS: "#555555", SMS: "#8b5cf6", CAMPAIGN: "#1f66d6",
  OTHER_SITE: "#94a3b8", DIRECT: "#cbd5e1",
};

// ─── 작은 화면 부품 ───
function StatCard({ label, value, sub, className = "" }: { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className={`bg-white rounded-xl border border-gray-100 p-3.5 sm:p-4 min-w-0 ${className}`}>
      <p className="text-[11px] sm:text-xs font-medium text-gray-500 truncate">{label}</p>
      <p className="text-lg sm:text-2xl font-bold text-gray-900 mt-1 tabular-nums truncate">{value}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-1 leading-snug">{sub}</p>}
    </div>
  );
}

function Bar({ ratio, color = "#1f66d6" }: { ratio: number; color?: string }) {
  return (
    <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, background: color }} />
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />;
}

const th = "px-3 py-2 text-left text-[11px] font-semibold text-gray-500 whitespace-nowrap";
const thR = "px-3 py-2 text-right text-[11px] font-semibold text-gray-500 whitespace-nowrap";
const td = "px-3 py-2 text-sm text-gray-800";
const tdR = "px-3 py-2 text-sm text-gray-800 text-right tabular-nums whitespace-nowrap";

/** PC 표 (모바일에서는 숨기고 MobileList 카드로 보여준다) */
function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="hidden sm:block overflow-x-auto">
      <table className="w-full min-w-[520px]">{children}</table>
    </div>
  );
}

interface MobileItem {
  key: string;
  title: React.ReactNode;
  /** 제목 오른쪽 작은 값 (예: 비율) */
  badge?: React.ReactNode;
  sub?: React.ReactNode;
  stats?: { label: string; value: string }[];
  extra?: React.ReactNode;
}

/** 모바일 카드 목록 — 한 줄에 제목, 아래에 숫자 칸 */
function MobileList({ items, empty = "기록이 없습니다." }: { items: MobileItem[]; empty?: string }) {
  if (!items.length) return <p className="sm:hidden text-sm text-gray-400 py-4 text-center">{empty}</p>;
  return (
    <ul className="sm:hidden space-y-2">
      {items.map((it) => (
        <li key={it.key} className="rounded-xl border border-gray-100 bg-gray-50/60 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 text-sm font-medium text-gray-900 break-all">{it.title}</div>
            {it.badge != null && <div className="shrink-0 text-xs font-semibold text-gray-500 tabular-nums">{it.badge}</div>}
          </div>
          {it.sub && <div className="mt-0.5 text-[11px] text-gray-400 break-all">{it.sub}</div>}
          {it.stats && it.stats.length > 0 && (
            <dl className={`mt-2 grid gap-1.5 ${it.stats.length >= 4 ? "grid-cols-4" : it.stats.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
              {it.stats.map((st) => (
                <div key={st.label} className="rounded-lg bg-white border border-gray-100 px-2 py-1.5 min-w-0">
                  <dt className="text-[10px] text-gray-400 truncate">{st.label}</dt>
                  <dd className="text-sm font-semibold text-gray-900 tabular-nums truncate">{st.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {it.extra && <div className="mt-2">{it.extra}</div>}
        </li>
      ))}
    </ul>
  );
}

/** 막대를 눌렀을 때(모바일) 또는 올렸을 때(PC) 보이는 값 줄 */
function ChartReadout({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-center text-xs text-gray-600 tabular-nums min-h-[1rem]">{children}</p>;
}

/** 일별 방문자 막대 그래프 */
function DailyChart({ series }: { series: NonNullable<StatsResponse["series"]> }) {
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(1, ...series.map((s) => s.visitors));
  const showEvery = series.length > 45 ? 14 : series.length > 20 ? 7 : series.length > 10 ? 2 : 1;
  if (series.length === 1) {
    const s = series[0];
    return <p className="text-sm text-gray-500 py-6 text-center">{s.day} 하루: 방문자 {fmt(s.visitors)}명 · 방문 {fmt(s.sessions)}회 · 페이지뷰 {fmt(s.pageViews)}</p>;
  }
  return (
    <div>
      <div className="flex items-end gap-[2px] h-40" role="img" aria-label="일별 방문자 수 그래프">
        {series.map((s, i) => (
          <button
            type="button" key={s.day} onClick={() => setSel(i)} onMouseEnter={() => setSel(i)}
            aria-label={`${s.day} 방문자 ${s.visitors}명`}
            className="flex-1 h-full flex flex-col justify-end group relative min-w-0"
          >
            <div
              className={`w-full rounded-t transition-colors ${sel === i ? "bg-brand-600" : "bg-brand-500/80 group-hover:bg-brand-600"}`}
              style={{ height: `${(s.visitors / max) * 100}%`, minHeight: s.visitors > 0 ? 2 : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {series.map((s, i) => (
          <div key={s.day} className="flex-1 min-w-0 text-[10px] text-gray-400 text-center overflow-visible whitespace-nowrap">
            {i % showEvery === 0 ? s.day.slice(5).replace("-", "/") : ""}
          </div>
        ))}
      </div>
      {(() => {
        const s = series[sel ?? series.length - 1];
        return (
          <ChartReadout>
            <b className="text-gray-900">{s.day.slice(5).replace("-", "/")}</b> · 방문자 {fmt(s.visitors)} · 방문 {fmt(s.sessions)} · 페이지뷰 {fmt(s.pageViews)}
            {sel == null && <span className="text-gray-400"> (막대를 누르면 그날)</span>}
          </ChartReadout>
        );
      })()}
    </div>
  );
}

/** 시간대별 방문 막대 (누르거나 올리면 그 시간 숫자) */
function HourChart({ values }: { values: number[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const peak = values.indexOf(Math.max(...values));
  const h = sel ?? peak;
  return (
    <div>
      <div className="flex items-end gap-[3px] sm:gap-1 h-36" role="img" aria-label="시간대별 방문 수 그래프">
        {values.map((v, i) => (
          <button
            type="button" key={i} onClick={() => setSel(i)} onMouseEnter={() => setSel(i)} aria-label={`${i}시 ${v}회`}
            className="flex-1 h-full flex flex-col justify-end group min-w-0"
          >
            <div
              className={`w-full rounded-t ${h === i ? "bg-brand-600" : "bg-brand-500/80 group-hover:bg-brand-600"}`}
              style={{ height: `${(v / max) * 100}%`, minHeight: v ? 2 : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-[3px] sm:gap-1 mt-1">
        {values.map((_, i) => <div key={i} className="flex-1 min-w-0 text-[10px] text-gray-400 text-center">{i % 3 === 0 ? i : ""}</div>)}
      </div>
      <ChartReadout>
        <b className="text-gray-900">{h}시</b> · {fmt(values[h] ?? 0)}회
        {sel == null && <span className="text-gray-400"> (가장 많은 시간)</span>}
      </ChartReadout>
    </div>
  );
}

/** 이름-비율 막대 목록 */
function RankList({ rows, label, color, total, metric = (r) => r.sessions, unit = "회" }: {
  rows: DimRow[]; label: (k: string) => string; color?: (k: string) => string; total: number;
  metric?: (r: DimRow) => number; unit?: string;
}) {
  if (!rows.length) return <p className="text-sm text-gray-400 py-4 text-center">기록이 없습니다.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const v = metric(r);
        const c = color?.(r.key) ?? "#1f66d6";
        return (
          <li key={r.key}>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2 min-w-0"><Dot color={c} /><span className="truncate text-gray-800">{label(r.key)}</span></span>
              <span className="tabular-nums text-gray-700 shrink-0">{fmt(v)}{unit} <span className="text-gray-400 text-xs">{pct(v, total)}</span></span>
            </div>
            <div className="mt-1"><Bar ratio={total ? v / total : 0} color={c} /></div>
          </li>
        );
      })}
    </ul>
  );
}

export default function AdminStatsClient() {
  const [tab, setTab] = useState<TabKey>("overview");
  const [preset, setPreset] = useState<PresetKey>("7d");
  const [range, setRange] = useState(() => presetRange("7d"));
  const [data, setData] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (from: string, to: string) => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/admin/stats?from=${from}&to=${to}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "통계를 불러오지 못했습니다.");
      setData(j);
    } catch (e: any) {
      setError(e?.message || "통계를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(range.from, range.to); }, [load, range.from, range.to]);

  const choosePreset = (p: Exclude<PresetKey, "custom">) => { setPreset(p); setRange(presetRange(p)); };
  const today = kstDay();

  const tabs = [
    { key: "overview" as const, label: "개요" },
    { key: "source" as const, label: "유입 경로" },
    { key: "shop" as const, label: "셀러샵" },
    { key: "page" as const, label: "페이지" },
    { key: "device" as const, label: "기기·시간" },
    { key: "connect" as const, label: "검색어·외부 연동" },
  ];

  return (
    <>
      <PageHeader
        title="방문 통계"
        description="공개 페이지 방문 기준 · 운영자·셀러 본인·검색 로봇 제외 · 한국 시간"
      />

      {/* 기간 선택 — 모바일: 버튼 5칸 + 날짜 한 줄 / PC: 한 줄 */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 mb-4">
        <div className="grid grid-cols-5 gap-1.5 sm:flex sm:gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => choosePreset(p.key)}
              className={`px-2 sm:px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-full border transition-colors ${
                preset === p.key ? "bg-brand-600 text-white border-brand-600 tone-on" : "bg-white text-gray-600 border-gray-200 hover:border-brand-300"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          <input
            type="date" value={range.from} max={range.to}
            onChange={(e) => { if (e.target.value) { setPreset("custom"); setRange((r) => ({ ...r, from: e.target.value })); } }}
            className="flex-1 sm:flex-none min-w-0 border border-gray-200 rounded-lg px-2 py-2 sm:py-1 text-xs bg-white" aria-label="시작일"
          />
          <span className="shrink-0">~</span>
          <input
            type="date" value={range.to} min={range.from} max={today}
            onChange={(e) => { if (e.target.value) { setPreset("custom"); setRange((r) => ({ ...r, to: e.target.value })); } }}
            className="flex-1 sm:flex-none min-w-0 border border-gray-200 rounded-lg px-2 py-2 sm:py-1 text-xs bg-white" aria-label="종료일"
          />
        </div>
      </div>

      <Tabs items={tabs} value={tab} onChange={(k) => setTab(k)} className="mb-4" ariaLabel="통계 구분" />

      {tab === "connect" ? (
        <ConnectTab settings={data?.settings ?? { ga4Id: "", gscCode: "" }} onSaved={(s) => setData((d) => (d ? { ...d, settings: s } : d))} />
      ) : loading && !data ? (
        <LoadingState label="통계를 불러오는 중…" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => load(range.from, range.to)} />
      ) : !data ? null : !data.ready ? (
        <EmptyState
          title="통계 테이블이 아직 준비되지 않았습니다"
          description="운영 DB 에 prisma/manual/2026-11-09_site_analytics.sql 을 실행하면 그때부터 방문 기록이 쌓입니다."
        />
      ) : (
        <div className={loading ? "opacity-60 transition-opacity" : ""}>
          <StatsBody tab={tab} data={data} />
        </div>
      )}
    </>
  );
}

function StatsBody({ tab, data }: { tab: TabKey; data: StatsResponse }) {
  const t = data.totals!;
  const dims = data.dims ?? {};
  const get = (k: string) => dims[k] ?? [];
  const shopName = (slug: string) => data.shopNames?.[slug] ?? slug;

  if (t.sessions === 0) {
    return (
      <EmptyState
        title="이 기간에는 방문 기록이 없습니다"
        description={data.firstDay ? `기록은 ${data.firstDay}부터 있습니다.` : "통계는 이 기능을 배포한 날부터 쌓입니다. 공개 페이지에 방문이 생기면 여기에 표시됩니다."}
      />
    );
  }

  if (tab === "overview") {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <StatCard
            label="방문자"
            value={`${fmt(t.uniqueVisitors ?? t.visitors)}명`}
            sub={t.uniqueVisitors != null ? `일별 합계 ${fmt(t.visitors)}명` : "일별 방문자의 합계"}
          />
          <StatCard label="방문 수" value={`${fmt(t.sessions)}회`} sub="30분 안에 이어 본 것은 1회" />
          <StatCard label="페이지뷰" value={fmt(t.pageViews)} sub={`방문당 ${t.sessions ? (t.pageViews / t.sessions).toFixed(1) : "-"}쪽`} />
          <StatCard label="처음 온 방문자" value={`${fmt(t.newVisitors)}명`} sub={`일별 방문자의 ${pct(t.newVisitors, t.visitors)}`} />
          <StatCard label="한 페이지만 보고 나감" value={pct(t.bounces, t.sessions)} sub={`${fmt(t.bounces)}회`} className="col-span-2 lg:col-span-1" />
        </div>
        <Card title="일별 방문자">
          <DailyChart series={data.series ?? []} />
        </Card>
        <div className="grid lg:grid-cols-2 gap-4">
          <Card title="어디서 왔나" description="방문 수 기준">
            <RankList rows={get("source").slice(0, 8)} label={sourceLabel} color={(k) => SOURCE_COLORS[k] ?? "#94a3b8"} total={t.sessions} />
          </Card>
          <Card title="어디로 들어왔나" description="처음 연 페이지 종류 · 방문 수 기준">
            <RankList rows={get("landing")} label={pageTypeLabel} total={t.sessions} />
          </Card>
        </div>
      </div>
    );
  }

  if (tab === "source") {
    const sources = get("source");
    const landingKeys = get("landing").map((r) => r.key);
    const cross = new Map(get("cross").map((r) => [r.key, r.sessions]));
    return (
      <div className="space-y-4">
        <Card title="유입 경로별" description="방문 수 기준 · 검색어는 브라우저가 넘기지 않아 여기서는 알 수 없습니다 (검색어·외부 연동 탭 참고)">
          <MobileList items={sources.map((r) => ({
            key: r.key,
            title: <span className="flex items-center gap-2"><Dot color={SOURCE_COLORS[r.key] ?? "#94a3b8"} />{sourceLabel(r.key)}</span>,
            badge: pct(r.sessions, t.sessions),
            stats: [
              { label: "방문자", value: fmt(r.visitors) },
              { label: "방문", value: fmt(r.sessions) },
              { label: "페이지뷰", value: fmt(r.pageViews) },
              { label: "바로 나감", value: pct(r.bounces, r.sessions) },
            ],
          }))} />
          <TableWrap>
            <thead className="border-b border-gray-100"><tr>
              <th className={th}>유입 경로</th><th className={thR}>방문자</th><th className={thR}>방문</th>
              <th className={thR}>비율</th><th className={thR}>페이지뷰</th><th className={thR}>한 페이지만 보고 나감</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {sources.map((r) => (
                <tr key={r.key}>
                  <td className={td}><span className="flex items-center gap-2"><Dot color={SOURCE_COLORS[r.key] ?? "#94a3b8"} />{sourceLabel(r.key)}</span></td>
                  <td className={tdR}>{fmt(r.visitors)}</td><td className={tdR}>{fmt(r.sessions)}</td>
                  <td className={tdR}>{pct(r.sessions, t.sessions)}</td><td className={tdR}>{fmt(r.pageViews)}</td>
                  <td className={tdR}>{pct(r.bounces, r.sessions)}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <p className="text-[11px] text-gray-400 mt-3">
            카카오톡·인스타그램 앱에서 연 링크는 직전 주소가 비어 오는 경우가 많아, 앱 안 브라우저 여부로 함께 판단합니다.
            그래도 확인되지 않으면 “직접 방문”으로 잡힙니다.
          </p>
        </Card>

        <Card title="유입 경로 × 처음 들어온 페이지" description="방문 수 · 예: 네이버 검색으로 셀러샵에 바로 들어온 방문">
          <MobileList items={sources.map((s) => ({
            key: s.key,
            title: <span className="flex items-center gap-2"><Dot color={SOURCE_COLORS[s.key] ?? "#94a3b8"} />{sourceLabel(s.key)}</span>,
            badge: `${fmt(s.sessions)}회`,
            extra: (
              <div className="flex flex-wrap gap-1.5">
                {landingKeys
                  .map((k) => ({ k, v: cross.get(`${s.key}|${k}`) ?? 0 }))
                  .filter((x) => x.v > 0)
                  .sort((a, b) => b.v - a.v)
                  .map((x) => (
                    <span key={x.k} className="inline-flex items-center gap-1 rounded-full bg-white border border-gray-100 px-2 py-0.5 text-[11px] text-gray-700">
                      {pageTypeLabel(x.k)} <b className="tabular-nums text-gray-900">{fmt(x.v)}</b>
                    </span>
                  ))}
              </div>
            ),
          }))} />
          <TableWrap>
            <thead className="border-b border-gray-100"><tr>
              <th className={th}>유입 경로</th>
              {landingKeys.map((k) => <th key={k} className={thR}>{pageTypeLabel(k)}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {sources.map((s) => (
                <tr key={s.key}>
                  <td className={td}>{sourceLabel(s.key)}</td>
                  {landingKeys.map((k) => {
                    const v = cross.get(`${s.key}|${k}`) ?? 0;
                    return <td key={k} className={`${tdR} ${v ? "" : "text-gray-300"}`}>{v ? fmt(v) : "·"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>

        <div className="grid lg:grid-cols-2 gap-4">
          <Card title="기타 사이트" description="위 분류에 없는 사이트에서 넘어온 방문">
            <RankList rows={get("refhost").slice(0, 20)} label={(k) => k} total={get("refhost").reduce((a, r) => a + r.sessions, 0)} color={() => "#94a3b8"} />
          </Card>
          <Card title="표시 붙은 링크" description="링크 끝에 ?from= 또는 ?utm_source= 가 붙은 방문 (예: 주문서 문자 링크 = from=sms)">
            {get("utm").length ? (
              <>
              <MobileList items={get("utm").slice(0, 30).map((r) => {
                const [src, med, camp] = r.key.split("|");
                return {
                  key: r.key,
                  title: src,
                  badge: `${fmt(r.sessions)}회`,
                  sub: [med && `매체 ${med}`, camp && `캠페인 ${camp}`].filter(Boolean).join(" · ") || undefined,
                };
              })} />
              <TableWrap>
                <thead className="border-b border-gray-100"><tr>
                  <th className={th}>출처</th><th className={th}>매체</th><th className={th}>캠페인</th><th className={thR}>방문</th>
                </tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {get("utm").slice(0, 30).map((r) => {
                    const [src, med, camp] = r.key.split("|");
                    return (
                      <tr key={r.key}>
                        <td className={td}>{src}</td><td className={td}>{med || "-"}</td><td className={td}>{camp || "-"}</td>
                        <td className={tdR}>{fmt(r.sessions)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
              </>
            ) : <p className="text-sm text-gray-400 py-4 text-center">기록이 없습니다.</p>}
          </Card>
        </div>
      </div>
    );
  }

  if (tab === "shop") {
    const shops = get("shop");
    // 샵별: 그 샵으로 처음 들어온 방문 수 + 주요 유입 경로
    const landed = new Map<string, { total: number; bySource: { source: string; n: number }[] }>();
    for (const r of get("shopsrc")) {
      const i = r.key.lastIndexOf("|");
      const slug = r.key.slice(0, i);
      const src = r.key.slice(i + 1);
      const cur = landed.get(slug) ?? { total: 0, bySource: [] };
      cur.total += r.sessions;
      cur.bySource.push({ source: src, n: r.sessions });
      landed.set(slug, cur);
    }
    if (!shops.length) return <EmptyState title="이 기간에 셀러샵 방문 기록이 없습니다" />;
    return (
      <Card title="셀러샵별 방문" description="방문자 많은 순 · ‘샵으로 들어온 방문’은 셀러샵(주문서 포함)을 처음 페이지로 연 방문">
        <MobileList items={shops.slice(0, 200).map((r) => {
          const l = landed.get(r.key);
          const top = [...(l?.bySource ?? [])].sort((a, b) => b.n - a.n).slice(0, 3);
          return {
            key: r.key,
            title: <a href={`/shop/${encodeURIComponent(r.key)}`} target="_blank" rel="noreferrer" className="hover:underline">{shopName(r.key)}</a>,
            sub: shopName(r.key) !== r.key ? r.key : undefined,
            stats: [
              { label: "방문자", value: fmt(r.visitors) },
              { label: "페이지뷰", value: fmt(r.pageViews) },
              { label: "샵으로 들어옴", value: fmt(l?.total ?? 0) },
            ],
            extra: top.length ? (
              <div className="flex flex-wrap gap-1">
                {top.map((s) => (
                  <span key={s.source} className="inline-flex items-center gap-1 rounded-full bg-white border border-gray-100 px-2 py-0.5 text-[11px] text-gray-700">
                    <Dot color={SOURCE_COLORS[s.source] ?? "#94a3b8"} />{sourceLabel(s.source)} {fmt(s.n)}
                  </span>
                ))}
              </div>
            ) : <span className="text-[11px] text-gray-400">다른 페이지에서 이동해 온 방문만 있음</span>,
          };
        })} />
        <TableWrap>
          <thead className="border-b border-gray-100"><tr>
            <th className={th}>셀러샵</th><th className={thR}>방문자</th><th className={thR}>페이지뷰</th>
            <th className={thR}>샵으로 들어온 방문</th><th className={th}>주요 유입 경로</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {shops.slice(0, 200).map((r) => {
              const l = landed.get(r.key);
              const top = (l?.bySource ?? []).sort((a, b) => b.n - a.n).slice(0, 3);
              return (
                <tr key={r.key}>
                  <td className={td}>
                    <a href={`/shop/${encodeURIComponent(r.key)}`} target="_blank" rel="noreferrer" className="font-medium text-gray-900 hover:underline">{shopName(r.key)}</a>
                    {shopName(r.key) !== r.key && <span className="block text-[11px] text-gray-400">{r.key}</span>}
                  </td>
                  <td className={tdR}>{fmt(r.visitors)}</td>
                  <td className={tdR}>{fmt(r.pageViews)}</td>
                  <td className={tdR}>{fmt(l?.total ?? 0)}</td>
                  <td className={td}>
                    <span className="flex flex-wrap gap-1">
                      {top.length ? top.map((s) => (
                        <span key={s.source} className="inline-flex items-center gap-1 rounded-full bg-gray-50 border border-gray-100 px-2 py-0.5 text-[11px] text-gray-700">
                          <Dot color={SOURCE_COLORS[s.source] ?? "#94a3b8"} />{sourceLabel(s.source)} {fmt(s.n)}
                        </span>
                      )) : <span className="text-xs text-gray-300">다른 페이지에서 이동</span>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      </Card>
    );
  }

  if (tab === "page") {
    const pages = get("page").slice(0, 50);
    const entries = get("entry").slice(0, 50);
    return (
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="많이 본 페이지" description="페이지뷰 순 · 주소의 ? 뒤는 빼고 묶음">
          <MobileList items={pages.map((r, i) => ({
            key: r.key,
            title: <span className="font-mono text-[13px]"><span className="text-gray-400 mr-1.5">{i + 1}</span>{r.key}</span>,
            stats: [{ label: "페이지뷰", value: fmt(r.pageViews) }, { label: "방문자", value: fmt(r.visitors) }],
          }))} />
          <TableWrap>
            <thead className="border-b border-gray-100"><tr><th className={th}>페이지</th><th className={thR}>페이지뷰</th><th className={thR}>방문자</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {pages.map((r) => (
                <tr key={r.key}><td className={`${td} break-all`}>{r.key}</td><td className={tdR}>{fmt(r.pageViews)}</td><td className={tdR}>{fmt(r.visitors)}</td></tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
        <Card title="처음 들어온 페이지" description="방문 수 순 · 이 페이지로 사이트에 들어온 방문">
          <MobileList items={entries.map((r, i) => ({
            key: r.key,
            title: <span className="font-mono text-[13px]"><span className="text-gray-400 mr-1.5">{i + 1}</span>{r.key}</span>,
            stats: [{ label: "방문", value: fmt(r.sessions) }, { label: "바로 나감", value: pct(r.bounces, r.sessions) }],
          }))} />
          <TableWrap>
            <thead className="border-b border-gray-100"><tr><th className={th}>페이지</th><th className={thR}>방문</th><th className={thR}>한 페이지만 보고 나감</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {entries.map((r) => (
                <tr key={r.key}><td className={`${td} break-all`}>{r.key}</td><td className={tdR}>{fmt(r.sessions)}</td><td className={tdR}>{pct(r.bounces, r.sessions)}</td></tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      </div>
    );
  }

  if (tab === "device") {
    const hours = new Map(get("hour").map((r) => [r.key, r.sessions]));
    const hourVals = Array.from({ length: 24 }, (_, h) => hours.get(String(h).padStart(2, "0")) ?? 0);
    return (
      <div className="space-y-4">
        <div className="grid lg:grid-cols-2 gap-4">
          <Card title="기기" description="방문 수 기준">
            <RankList rows={get("device")} label={(k) => (DEVICE_LABELS as Record<string, string>)[k] ?? k} total={t.sessions} />
          </Card>
          <Card title="앱 안 브라우저" description="카카오톡·인스타그램 등 앱에서 링크를 연 방문">
            <RankList rows={get("inapp")} label={(k) => IN_APP_LABELS[k] ?? k} total={t.sessions}
              color={(k) => (k === "KAKAOTALK" ? "#f2c200" : k === "INSTAGRAM" ? "#d6297a" : k === "NAVER" ? "#03c75a" : k === "NONE" ? "#cbd5e1" : "#94a3b8")} />
          </Card>
        </div>
        <Card title="시간대별 방문" description="방문을 시작한 시각 (한국 시간) · 라이브 편성 시간 참고용">
          <HourChart values={hourVals} />
        </Card>
      </div>
    );
  }

  return null;
}

/** 검색어·외부 연동 — 나중에 붙일 구글 서치콘솔·GA4 자리 */
function ConnectTab({ settings, onSaved }: { settings: { ga4Id: string; gscCode: string }; onSaved: (s: { ga4Id: string; gscCode: string }) => void }) {
  const [ga4Id, setGa4Id] = useState(settings.ga4Id);
  const [gscCode, setGscCode] = useState(settings.gscCode);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { setGa4Id(settings.ga4Id); setGscCode(settings.gscCode); }, [settings.ga4Id, settings.gscCode]);
  const dirty = useMemo(() => ga4Id.trim() !== settings.ga4Id || gscCode.trim() !== settings.gscCode, [ga4Id, gscCode, settings]);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/stats/settings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ga4Id, gscCode }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "저장하지 못했습니다.");
      onSaved({ ga4Id: j.ga4Id, gscCode: j.gscCode });
      setMsg({ ok: true, text: "저장했습니다. 사이트에는 바로 반영됩니다." });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || "저장하지 못했습니다." });
    } finally {
      setSaving(false);
    }
  };

  const status = (on: boolean) => (
    <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500"}`}>
      {on ? "입력됨" : "연결 전"}
    </span>
  );
  const input = "w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-brand-400";

  return (
    <div className="space-y-4 max-w-3xl">
      <Card title="검색어 확인 방법" description="네이버·구글은 방문자가 어떤 검색어로 들어왔는지 사이트에 넘겨주지 않습니다. 검색어는 각 회사 도구에서 확인합니다.">
        <ul className="text-sm text-gray-700 space-y-2">
          <li className="flex gap-2"><Dot color="#03c75a" /><span><b>네이버</b> — 서치어드바이저에 사이트 인증이 되어 있습니다. 서치어드바이저 › 리포트 › 검색 유입에서 검색어를 볼 수 있습니다.</span></li>
          <li className="flex gap-2"><Dot color="#4285f4" /><span><b>구글</b> — 아래에 구글 서치콘솔 인증 코드를 넣으면 사이트에 인증 태그가 붙습니다. 인증 후 서치콘솔 › 실적에서 검색어를 볼 수 있습니다.</span></li>
        </ul>
        <p className="text-[11px] text-gray-400 mt-3">검색어를 이 화면 안으로 가져오는 기능은 서치콘솔 인증 후 다음 단계에서 붙일 예정입니다.</p>
      </Card>

      <Card title={<span>구글 서치콘솔 인증 코드{status(Boolean(settings.gscCode))}</span>} description="서치콘솔 › 속성 추가 › URL 접두어 › HTML 태그 방식에서 받은 코드. 메타태그를 통째로 붙여넣어도 됩니다.">
        <input className={input} value={gscCode} onChange={(e) => setGscCode(e.target.value)} placeholder='예: <meta name="google-site-verification" content="..." />' />
      </Card>

      <Card title={<span>구글 애널리틱스(GA4) 측정 ID{status(Boolean(settings.ga4Id))}</span>} description="선택 사항입니다. 넣으면 공개 페이지에 GA4 가 함께 켜집니다. 비워 두면 아무것도 불러오지 않습니다.">
        <input className={input} value={ga4Id} onChange={(e) => setGa4Id(e.target.value)} placeholder="예: G-AB12CD34EF" />
      </Card>

      <div className="flex items-center gap-3">
        <button
          onClick={save} disabled={saving || !dirty}
          className="px-4 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white disabled:opacity-40"
        >
          {saving ? "저장 중…" : "저장"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-500"}`}>{msg.text}</span>}
      </div>
      <p className="text-[11px] text-gray-400">GA4 를 켜면 개인정보처리방침의 “쿠키·접속 기록” 항목에 구글 애널리틱스 이용 사실을 함께 적어 두는 것이 좋습니다.</p>
    </div>
  );
}
