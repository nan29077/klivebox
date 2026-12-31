"use client";
// 캡틴(인플루언서·셀러) 관리자 대시보드 (2026-11-24)
// 요약 · 크루 목록 · 크루 판매 목록 · 상품 순위 · 적립·정산 · 코드·초대 · 내 정보
// 크루 이름은 일부만 보여 주고, 전화번호·주소는 보여 주지 않는다.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CREW_IGA, CREW_LABEL, MALL_NAME, PARTNER_ENABLED } from "@/lib/accountLabels";
import { DateBox } from "@/components/shared/DateRangeBar";
import SellerMallPayout from "@/components/mall/SellerMallPayout";

const ACCENT = "#0050c8";
const ACCENT_SOFT = "#eff5ff";

type Tab = "summary" | "crews" | "sales" | "products" | "settle" | "codes" | "info";
const TABS: { key: Tab; label: string; desc: string }[] = [
  { key: "summary", label: "한눈에 보기", desc: `${CREW_LABEL} 수·판매·내 수익을 한 번에 봐요.` },
  { key: "crews", label: `${CREW_LABEL} 목록`, desc: `내 쿠폰·코드로 들어온 ${CREW_LABEL} 회원과 구매 금액이에요. 이름은 일부만 보여요.` },
  { key: "sales", label: `${CREW_LABEL} 판매 목록`, desc: `${CREW_IGA} 산 주문과 주문마다 생긴 내 수익이에요.` },
  { key: "products", label: "잘 팔린 상품", desc: `${CREW_IGA} 많이 산 상품 순서예요. 라이브·홍보 상품을 고를 때 참고하세요.` },
  { key: "settle", label: "적립금·출금", desc: "출금 가능 적립금 · 출금 신청 · 달별 적립 내역" },
  { key: "codes", label: "쿠폰·코드·초대", desc: `${CREW_LABEL} 모집용 쿠폰·코드를 만들고, 초대 링크를 보내요.` },
  { key: "info", label: "내 정보", desc: "내 소속·적립률·정산 계좌를 확인해요." },
];

type Period = "month" | "prev" | "3m" | "all" | "custom";
const PERIODS: { key: Period; label: string }[] = [
  { key: "month", label: "이번 달" },
  { key: "prev", label: "지난달" },
  { key: "3m", label: "최근 3개월" },
  { key: "all", label: "전체" },
  { key: "custom", label: "직접 선택" },
];

const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const num = (v: number) => v.toLocaleString("ko-KR");
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "2-digit", month: "numeric", day: "numeric" }) : "-");
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const ORDER_STATUS: Record<string, string> = {
  PENDING: "결제 대기", PAID: "결제 완료", PREPARING: "상품 준비", SHIPPING: "배송 중",
  DELIVERED: "배송 완료", CONFIRMED: "구매 확정", CANCELLED: "취소", RETURNED: "반품",
};
const REWARD_STATUS: Record<string, { t: string; c: string }> = {
  PENDING: { t: "적립 예정", c: "bg-amber-50 text-amber-700" },
  CONFIRMED: { t: "확정(정산 대기)", c: "bg-sky-50 text-sky-700" },
  SETTLED: { t: "정산 완료", c: "bg-emerald-50 text-emerald-700" },
  CANCELLED: { t: "취소로 회수", c: "bg-rose-50 text-rose-600" },
  NONE: { t: "수익 없음", c: "bg-gray-50 text-gray-500" },
};

function periodRange(p: Period, custom: { from: string; to: string }) {
  const today = kstToday();
  const [y, m] = today.split("-").map(Number);
  const first = (yy: number, mm: number) => {
    const d = new Date(Date.UTC(yy, mm - 1, 1));
    return d.toISOString().slice(0, 10);
  };
  const last = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
  if (p === "month") return { from: first(y, m), to: today };
  if (p === "prev") return { from: first(y, m - 1), to: last(y, m - 1) };
  if (p === "3m") return { from: first(y, m - 2), to: today };
  if (p === "custom") return custom;
  return { from: "", to: "" };
}

function useApi<T>(view: string, q: string, page = 1, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/seller/mall/dashboard?view=${view}&page=${page}${q}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [view, q, page]);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  return { data, error, loading };
}

function downloadCsv(name: string, head: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const box = "rounded-2xl border border-gray-100 bg-white p-5";
const btnLine = "rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40";

function Stat({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-bold" style={{ color: strong ? ACCENT : "#111827" }}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p>}
    </div>
  );
}
function Msg({ error, loading, empty }: { error?: string; loading?: boolean; empty?: string | false }) {
  if (error) return <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>;
  if (loading) return <p className="mt-4 text-sm text-gray-500">불러오는 중…</p>;
  if (empty) return <p className="mt-4 rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-500">{empty}</p>;
  return null;
}
function Pager({ page, total, take, onPage }: { page: number; total: number; take: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / take));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex justify-center gap-2 text-xs">
      <button type="button" className={btnLine} disabled={page <= 1} onClick={() => onPage(page - 1)}>이전</button>
      <span className="py-1.5 text-gray-500">{page} / {pages}</span>
      <button type="button" className={btnLine} disabled={page >= pages} onClick={() => onPage(page + 1)}>다음</button>
    </div>
  );
}
function DemoNote({ demo }: { demo?: boolean }) {
  return demo ? <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">미리보기 예시 숫자예요. 실제 데이터가 아니에요.</p> : null;
}

/** 왼쪽 메뉴 주소(몰에서 로그인한 셀러) — 관리 화면 레이아웃의 메뉴와 같다 */
const TAB_PATH: Record<Tab, string> = {
  summary: "/seller/mall",
  crews: "/seller/mall/crews",
  sales: "/seller/mall/sales",
  products: "/seller/mall/products",
  settle: "/seller/mall/settle",
  codes: "/seller/mall/codes",
  info: "/seller/mall/info",
};

export default function CaptainDashboard({
  ready,
  codes,
  info,
  members,
  initialTab = "summary",
  sideMenu = false,
}: {
  ready: boolean;
  codes: ReactNode;
  info: ReactNode;
  members: ReactNode;
  initialTab?: Tab;
  /** true = 몰에서 로그인한 셀러: 위 탭 대신 왼쪽 메뉴로 화면을 옮긴다(2026-11-24) */
  sideMenu?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [period, setPeriod] = useState<Period>("month");
  const [custom, setCustom] = useState({ from: kstToday().slice(0, 8) + "01", to: kstToday() });
  useEffect(() => {
    if (sideMenu) return; // 왼쪽 메뉴 모드는 주소가 곧 화면
    const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    // 예전 바로가기(#members 등)도 맞는 탭으로 연다
    const h = ({ "#members": "crews", "#coupon-studio": "codes", "#seller-request": "info" } as Record<string, Tab>)[window.location.hash];
    if (t && TABS.some((x) => x.key === t)) setTab(t);
    else if (h) setTab(h);
  }, []);
  const go = (t: Tab) => {
    if (sideMenu) return router.push(TAB_PATH[t]);
    setTab(t);
    const u = new URL(window.location.href);
    u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u.toString());
  };
  const range = periodRange(period, custom);
  const q = `${range.from ? `&from=${range.from}` : ""}${range.to ? `&to=${range.to}` : ""}`;
  const cur = TABS.find((t) => t.key === tab)!;
  const usesPeriod = tab === "summary" || tab === "crews" || tab === "sales" || tab === "products";

  return (
    <div className="space-y-4">
      {sideMenu ? (
        <h2 className="text-lg font-bold text-gray-900" data-testid="cap-section-title">{cur.label}</h2>
      ) : (
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="셀러 대시보드 메뉴">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => go(t.key)}
            className="shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold"
            style={tab === t.key ? { background: ACCENT, color: "#fff" } : { background: "#fff", color: "#374151", border: "1px solid #e5e7eb" }}
            data-testid={`cap-tab-${t.key}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      )}
      <p className="text-sm text-gray-600">{cur.desc}</p>

      {usesPeriod && (
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={period === p.key ? { background: ACCENT_SOFT, color: ACCENT, border: `1px solid ${ACCENT}` } : { background: "#fff", color: "#4b5563", border: "1px solid #e5e7eb" }}
            >
              {p.label}
            </button>
          ))}
          {period === "custom" && (
            <span className="flex w-full items-center gap-1.5 text-xs sm:w-auto">
              <DateBox value={custom.from} max={custom.to} onChange={(v) => setCustom((c) => ({ ...c, from: v }))} placeholder="시작일" label="시작일" />
              ~
              <DateBox value={custom.to} min={custom.from} onChange={(v) => setCustom((c) => ({ ...c, to: v }))} placeholder="종료일" label="종료일" />
            </span>
          )}
          <span className="text-[11px] text-gray-400">{range.from ? `${range.from} ~ ${range.to}` : "처음부터 지금까지"}</span>
        </div>
      )}

      {tab === "summary" && <SummaryTab ready={ready} q={q} onGo={go} />}
      {tab === "crews" && (
        <>
          <CrewsTab ready={ready} q={q} />
          {members}
        </>
      )}
      {tab === "sales" && <SalesTab ready={ready} q={q} />}
      {tab === "products" && <ProductsTab ready={ready} q={q} />}
      {tab === "settle" && (
        // 적립금 출금 신청(2026-11-25) + 달별 적립 내역
        <div className="space-y-4">
          {ready && <SellerMallPayout />}
          <SettleTab ready={ready} />
        </div>
      )}
      {tab === "codes" && <div className="space-y-4">{codes}</div>}
      {tab === "info" && <div className="space-y-4">{info}</div>}
    </div>
  );
}

type Summary = {
  demo?: boolean; crewTotal: number; crewNew: number; subscribers: number | null; orders: number; sales: number; cancelOrders: number; cancelSales: number;
  reward: { pending: number; confirmed: number; settled: number; cancelled: number };
  months: { month: string; orders: number; sales: number; commission: number }[];
};
function SummaryTab({ ready, q, onGo }: { ready: boolean; q: string; onGo: (t: Tab) => void }) {
  const { data, error, loading } = useApi<Summary>("summary", q, 1, ready);
  if (!ready) return <Msg empty={`${MALL_NAME} 몰 준비가 끝나면 숫자가 보여요.`} />;
  if (!data) return <Msg error={error} loading={loading} />;
  const max = Math.max(1, ...data.months.map((m) => m.sales));
  return (
    <div className="space-y-4">
      <DemoNote demo={data.demo} />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label={`전체 ${CREW_LABEL}`} value={`${num(data.crewTotal)}명`} sub={`이 기간 새로 ${num(data.crewNew)}명`} />
        <Stat label="판매 금액" value={won(data.sales)} sub={`주문 ${num(data.orders)}건 · 할인 후 상품 금액`} />
        <Stat label="내 수익(이 기간)" value={won(data.reward.pending + data.reward.confirmed + data.reward.settled)} sub="적립 예정 + 확정 + 정산 완료" strong />
        <Stat label="취소·반품" value={won(data.cancelSales)} sub={`${num(data.cancelOrders)}건 · 수익에서 빠져요`} />
      </div>
      <section className={box}>
        <h2 className="text-base font-bold text-gray-900">내 수익은 지금 어디쯤?</h2>
        <p className="mt-1 text-xs text-gray-500">{CREW_IGA} 결제하면 ‘적립 예정’, 구매 확정(배송 후 7일)되면 ‘확정’, 정산일에 입금되면 ‘정산 완료’예요.{PARTNER_ENABLED ? " 적립금은 구매 금액에서 카드 결제 수수료를 뺀 금액 기준이에요." : ""}</p>
        <ol className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[
            { t: "적립 예정", v: data.reward.pending, c: "text-amber-700 bg-amber-50" },
            { t: "확정(정산 대기)", v: data.reward.confirmed, c: "text-sky-700 bg-sky-50" },
            { t: "정산 완료", v: data.reward.settled, c: "text-emerald-700 bg-emerald-50" },
          ].map((s, i) => (
            <li key={s.t} className={`rounded-xl px-2 py-3 ${s.c}`}>
              <p className="text-[11px] font-semibold">{i + 1}. {s.t}</p>
              <p className="mt-0.5 text-sm font-bold">{won(s.v)}</p>
            </li>
          ))}
        </ol>
        <button type="button" onClick={() => onGo("settle")} className="mt-3 text-xs font-semibold underline" style={{ color: ACCENT }}>달별 정산 내역 보기</button>
      </section>
      <section className={box}>
        <h2 className="text-base font-bold text-gray-900">최근 6개월 판매</h2>
        <div className="mt-4 flex h-40 items-end gap-2" aria-label="월별 판매 금액 막대 그래프">
          {data.months.map((m) => (
            <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-[10px] text-gray-500">{m.sales ? `${Math.round(m.sales / 10000).toLocaleString("ko-KR")}만` : ""}</span>
              <div className="w-full max-w-[42px] rounded-t-md" style={{ height: `${Math.max(2, (m.sales / max) * 110)}px`, background: ACCENT }} title={`${m.month} · ${won(m.sales)} · 주문 ${m.orders}건 · 수익 ${won(m.commission)}`} />
              <span className="text-[11px] text-gray-600">{Number(m.month.slice(5))}월</span>
            </div>
          ))}
        </div>
        <table className="[&_th]:whitespace-nowrap mt-4 w-full text-xs">
          <thead className="text-gray-500"><tr><th className="py-1 text-left font-medium">월</th><th className="text-right font-medium">주문</th><th className="text-right font-medium">판매 금액</th><th className="text-right font-medium">내 수익</th></tr></thead>
          <tbody className="divide-y divide-gray-50">
            {[...data.months].reverse().map((m) => (
              <tr key={m.month}><td className="py-1.5">{m.month}</td><td className="text-right">{num(m.orders)}건</td><td className="text-right">{won(m.sales)}</td><td className="text-right font-semibold" style={{ color: ACCENT }}>{won(m.commission)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="grid gap-2 md:grid-cols-3">
        {[
          { t: `${CREW_LABEL} 목록 보기`, d: "누가 들어왔고 얼마나 샀는지", k: "crews" as Tab },
          { t: "판매 목록 보기", d: "주문별 수익 · 엑셀(CSV) 받기", k: "sales" as Tab },
          { t: `쿠폰·코드 만들기`, d: `${CREW_LABEL} 더 모으기`, k: "codes" as Tab },
        ].map((x) => (
          <button key={x.k} type="button" onClick={() => onGo(x.k)} className="rounded-xl border border-gray-100 bg-white p-4 text-left hover:border-gray-300">
            <p className="text-sm font-bold text-gray-900">{x.t} →</p>
            <p className="mt-0.5 text-xs text-gray-500">{x.d}</p>
          </button>
        ))}
      </div>
      {data.subscribers != null && <p className="text-[11px] text-gray-400">나를 구독한 회원 {num(data.subscribers)}명 (회원별 구독 여부는 보여 주지 않아요)</p>}
    </div>
  );
}

type Crew = { id: string; name: string; via: string; joinedAt: string; orders: number; sales: number; lastOrderAt: string | null; revoked: boolean };
function CrewsTab({ ready, q }: { ready: boolean; q: string }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"joined" | "sales">("joined");
  useEffect(() => setPage(1), [q]);
  const { data, error, loading } = useApi<{ demo?: boolean; total: number; take: number; crews: Crew[] }>("crews", q, page, ready);
  const rows = useMemo(() => (data ? [...data.crews].sort((a, b) => (sort === "sales" ? b.sales - a.sales : 0)) : []), [data, sort]);
  const csv = async () => {
    const r = await fetch(`/api/seller/mall/dashboard?view=crews&csv=1${q}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) return alert(d.error || "받지 못했어요.");
    downloadCsv(`${CREW_LABEL}_목록_${kstToday()}.csv`, ["번호", "이름", "들어온 경로", "등록일", "주문 수", "구매 금액", "마지막 주문", "회원가"], (d.crews as Crew[]).map((c) => [c.id, c.name, c.via, day(c.joinedAt), c.orders, Math.round(c.sales), day(c.lastOrderAt), c.revoked ? "해제" : "적용"]));
  };
  if (!ready) return null;
  return (
    <section className={box}>
      <DemoNote demo={data?.demo} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-gray-900">{CREW_LABEL} {data ? `${num(data.total)}명` : ""}</h2>
        <div className="flex gap-1.5">
          <select value={sort} onChange={(e) => setSort(e.target.value as "joined" | "sales")} className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs" aria-label="정렬">
            <option value="joined">최근 등록 순</option>
            <option value="sales">구매 금액 순(이 페이지)</option>
          </select>
          <button type="button" className={btnLine} onClick={csv}>엑셀(CSV) 받기</button>
        </div>
      </div>
      <p className="mt-1 text-[11px] text-gray-400">구매 금액·주문 수는 위에서 고른 기간 기준이에요.</p>
      <Msg error={error} loading={loading && !data} empty={data && data.crews.length === 0 ? `아직 등록한 ${CREW_LABEL} 회원이 없어요. ‘쿠폰·코드·초대’에서 코드를 만들어 보세요.` : false} />
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-xs text-gray-500"><tr className="border-b border-gray-100"><th className="py-2 text-left font-medium">이름</th><th className="text-left font-medium">들어온 경로</th><th className="text-left font-medium">등록일</th><th className="text-right font-medium">주문</th><th className="text-right font-medium">구매 금액</th><th className="text-right font-medium">마지막 주문</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 font-semibold text-gray-900">{c.name}{c.revoked && <span className="ml-1 rounded bg-rose-50 px-1 py-0.5 text-[10px] font-bold text-rose-600">회원가 해제</span>}</td>
                  <td className="text-xs text-gray-600">{c.via}</td>
                  <td className="text-xs text-gray-600">{day(c.joinedAt)}</td>
                  <td className="text-right">{num(c.orders)}</td>
                  <td className="text-right font-semibold">{won(c.sales)}</td>
                  <td className="text-right text-xs text-gray-600">{day(c.lastOrderAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={page} total={data.total} take={data.take} onPage={setPage} />}
    </section>
  );
}

type Sale = { orderNumber: string; crew: string; paidAt: string; status: string; products: string; quantity: number; amount: number; commission: number; commissionStatus: string };
function SalesTab({ ready, q }: { ready: boolean; q: string }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [q]);
  const { data, error, loading } = useApi<{ demo?: boolean; total: number; take: number; sales: Sale[] }>("sales", q, page, ready);
  const csv = async () => {
    const r = await fetch(`/api/seller/mall/dashboard?view=sales&csv=1${q}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) return alert(d.error || "받지 못했어요.");
    downloadCsv(`${CREW_LABEL}_판매목록_${kstToday()}.csv`, ["결제일", "주문번호", CREW_LABEL, "상품", "수량", "상품 금액", "주문 상태", "내 수익", "수익 상태"], (d.sales as Sale[]).map((s) => [day(s.paidAt), s.orderNumber, s.crew, s.products, s.quantity, Math.round(s.amount), ORDER_STATUS[s.status] ?? s.status, Math.round(s.commission), REWARD_STATUS[s.commissionStatus]?.t ?? s.commissionStatus]));
  };
  if (!ready) return null;
  return (
    <section className={box}>
      <DemoNote demo={data?.demo} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-gray-900">판매 {data ? `${num(data.total)}건` : ""}</h2>
        <button type="button" className={btnLine} onClick={csv}>엑셀(CSV) 받기</button>
      </div>
      <p className="mt-1 text-[11px] text-gray-400">결제일 기준 · 받는 분 연락처·주소는 보여 주지 않아요.</p>
      <Msg error={error} loading={loading && !data} empty={data && data.sales.length === 0 ? "이 기간에는 판매가 없어요." : false} />
      {data && data.sales.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100">
          {data.sales.map((s) => {
            const rs = REWARD_STATUS[s.commissionStatus] ?? REWARD_STATUS.NONE;
            return (
              <li key={s.orderNumber} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900">{s.products} <span className="font-normal text-gray-500">· {s.quantity}개</span></p>
                  <p className="text-[11px] text-gray-500">{day(s.paidAt)} · {s.crew} · {s.orderNumber} · {ORDER_STATUS[s.status] ?? s.status}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-gray-900">{won(s.amount)}</p>
                  <p className="text-[11px]"><span className={`rounded px-1.5 py-0.5 font-semibold ${rs.c}`}>{rs.t}</span> <b style={{ color: ACCENT }}>{won(s.commission)}</b></p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {data && <Pager page={page} total={data.total} take={data.take} onPage={setPage} />}
    </section>
  );
}

function ProductsTab({ ready, q }: { ready: boolean; q: string }) {
  const { data, error, loading } = useApi<{ demo?: boolean; products: { productId: string; name: string; quantity: number; amount: number; orders: number }[] }>("products", q, 1, ready);
  if (!ready) return null;
  const max = Math.max(1, ...(data?.products ?? []).map((p) => p.amount));
  return (
    <section className={box}>
      <DemoNote demo={data?.demo} />
      <h2 className="text-base font-bold text-gray-900">잘 팔린 상품 TOP {data?.products.length ?? ""}</h2>
      <Msg error={error} loading={loading && !data} empty={data && data.products.length === 0 ? "이 기간에는 팔린 상품이 없어요." : false} />
      {data && data.products.length > 0 && (
        <ol className="mt-3 space-y-2">
          {data.products.map((p, i) => (
            <li key={p.productId} className="rounded-xl border border-gray-50 p-3">
              <div className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-center text-sm font-bold" style={{ color: i < 3 ? ACCENT : "#9ca3af" }}>{i + 1}</span>
                <a href={`/mall/products/${p.productId}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900 hover:underline">{p.name}</a>
                <span className="shrink-0 text-sm font-semibold">{won(p.amount)}</span>
              </div>
              <div className="ml-8 mt-1.5 h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full" style={{ width: `${(p.amount / max) * 100}%`, background: ACCENT }} /></div>
              <p className="ml-8 mt-1 text-[11px] text-gray-500">{num(p.quantity)}개 · 주문 {num(p.orders)}건</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SettleTab({ ready }: { ready: boolean }) {
  const { data, error, loading } = useApi<{ demo?: boolean; months: { month: string; count: number; pending: number; confirmed: number; settled: number; cancelled: number; clawback: number }[] }>("settle", "", 1, ready);
  if (!ready) return null;
  return (
    <section className={box}>
      <DemoNote demo={data?.demo} />
      <h2 className="text-base font-bold text-gray-900">달별 적립·정산</h2>
      <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-gray-500">
        <li>· <b className="text-amber-700">적립 예정</b>: {CREW_IGA} 결제했고 아직 구매 확정 전이에요. 취소되면 빠져요.</li>
        <li>· <b className="text-sky-700">확정</b>: 구매 확정(배송 완료 7일 뒤 자동)돼서 위에서 출금 신청할 수 있어요.</li>
        <li>· <b className="text-emerald-700">정산 완료</b>: 예전 정산 방식으로 내 계좌로 보낸 금액이에요.</li>
        <li>· <b className="text-rose-600">다음 정산 차감</b>: 지급 뒤에 취소·반품된 금액은 출금 가능 금액에서 먼저 빼요.</li>
      </ul>
      <Msg error={error} loading={loading && !data} empty={data && data.months.length === 0 ? "아직 적립된 수익이 없어요." : false} />
      {data && data.months.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-xs text-gray-500"><tr className="border-b border-gray-100"><th className="py-2 text-left font-medium">적립 월</th><th className="text-right font-medium">건수</th><th className="text-right font-medium text-amber-700">적립 예정</th><th className="text-right font-medium text-sky-700">확정</th><th className="text-right font-medium text-emerald-700">정산 완료</th><th className="text-right font-medium text-rose-600">취소·차감</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {data.months.map((m) => (
                <tr key={m.month}>
                  <td className="py-2 font-semibold">{m.month}</td>
                  <td className="text-right">{num(m.count)}</td>
                  <td className="text-right">{won(m.pending)}</td>
                  <td className="text-right">{won(m.confirmed)}</td>
                  <td className="text-right font-semibold">{won(m.settled)}</td>
                  <td className="text-right text-rose-600">{m.cancelled ? `-${won(m.cancelled)}` : "-"}{m.clawback ? <span className="block text-[10px]">다음 정산 차감 {won(m.clawback)}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
