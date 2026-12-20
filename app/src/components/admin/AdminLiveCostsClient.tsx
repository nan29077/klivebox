"use client";

// 자체 송출(IVS) 포인트·비용 (최고관리자).
// - 셀러별 포인트 잔액, 마진, 월 차감 포인트·원가·마진 수익, AWS 확정 비용(Cost Explorer)을 나란히 보여 준다.
// - 셀러 결제를 확인한 뒤 여기서 포인트를 지급하고, 셀러별 마진을 정한다(비우면 기본 마진).
// - 차감은 계량 크론(/api/cron/live-points, 방송 중 1분마다, 그 외 약 5분마다)이 채널 사용량 × 단가 × 환율 × (1+마진)으로 처리한다.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import LivePointChargeHistory from "@/components/admin/LivePointChargeHistory";
import { useAdminTab } from "@/components/admin/useAdminTab";
import Tabs from "@/components/ui/Tabs";
import {
  BarChart3, Wallet, CreditCard, ReceiptText, Cloud, Settings2, ChevronLeft, ChevronRight, ChevronDown,
  ChevronUp, Loader2, RefreshCw, Save, CloudDownload, AlertTriangle, Gauge, Plus, Minus,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { useAppDialog } from "@/components/shared/AppDialog";
import {
  IVS_RATE_DEFAULTS,
  IVS_RATE_LABELS,
  formatHours,
  pointsPerHourGuide,
  type IvsRateKey,
  type IvsRates,
} from "@/lib/ivsRatesShared";

type LiveRow = {
  id: string; title: string; status: string; startedAt: string | null; endedAt: string | null; vodUrl: string | null;
  ivsStreamId: string | null; ivsSignalAt: string | null; peakViewerCount: number;
  points: { points: number; costUsd: number; inputSeconds: number; deliveredSeconds: number } | null;
  usage: { inputSeconds: number; deliveredSeconds: number; recordedSeconds: number; peakConcurrent: number; storageMb: number; totalCostUsd: number; collectedAt: string } | null;
};
type SellerRow = {
  roomNo: number;
  sellerId: string; shopName: string; shopLogo: string | null; userName: string | null; userEmail: string | null;
  selfStreamEnabled: boolean; selfStreamEnabledAt: string | null; hasChannel: boolean; hasKey: boolean;
  balance: number; sellerMarginPct: number | null; marginPct: number; meteredUntil: string | null;
  month: { points: number; costUsd: number; costKrw: number; profitKrw: number; inputSeconds: number; deliveredSeconds: number; outsideLivePoints: number; granted: number; adjusted: number };
  liveCount: number; actualTotalUsd: number; actualByService: Record<string, number>; lives: LiveRow[];
};
type DebtRow = {
  walletId: string; name: string; debt: number; balance: number; since: string | null; live: boolean; contact: string | null;
};
type Payload = {
  debts: DebtRow[];
  unprepared: {hostType:string;hostId:string;name:string}[];
  month: string; configured: boolean; rates: IvsRates; lastSyncedAt: string | null; sellers: SellerRow[];
  health?: { watched: number; lastRunAt: string | null; problems: string[] } | null;
};
type LedgerRow = {
  id: string; type: string; amount: number; balanceAfter: number; periodStart: string | null; periodEnd: string | null;
  liveStreamId: string | null; liveTitle: string | null; inputSeconds: number; deliveredSeconds: number; costUsd: number;
  marginPct: number | null; usdKrw: number | null; memo: string | null; createdAt: string;
};

const COST_TABS = [
  { key: "overview", label: "월간 현황", icon: <BarChart3 size={16} /> },
  { key: "points", label: "포인트 관리", icon: <Wallet size={16} /> },
  { key: "charges", label: <>충전 요청·결제<span className="max-md:sr-only"> 내역</span></>, icon: <CreditCard size={16} /> },
  { key: "debts", label: "미납 관리", icon: <ReceiptText size={16} /> },
  { key: "aws", label: "AWS 비용", icon: <Cloud size={16} /> },
  { key: "rates", label: "단가·계량", icon: <Settings2 size={16} /> },
] as const;

const DETAIL_TABS = [
  { key: "adjust", label: "지급·조정" },
  { key: "ledger", label: "포인트 내역" },
  { key: "lives", label: "방송별 사용량" },
] as const;

type PostAction = (body: Record<string, unknown>, label: string) => Promise<any>;

const RATE_KEYS = Object.keys(IVS_RATE_DEFAULTS) as IvsRateKey[];
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const krw = (n: number) => `₩${Math.round(n).toLocaleString()}`;
const pt = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}P`;
const dt = (s: string | null) => (s ? new Date(s).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
const hm = (s: string | null) => (s ? new Date(s).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "-");
const TYPE_LABEL: Record<string, string> = { GRANT: "지급", ADJUST: "조정", USAGE: "사용", WAIVE: "면제" };

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const thisMonth = () => {
  const d = new Date(Date.now() + 9 * 3600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
export default function AdminLiveCostsClient({ openRequests }: { openRequests: number }) {
  const router = useRouter();
  const toast = useToast();
  const { appAlert, appConfirm } = useAppDialog();
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useAdminTab(COST_TABS);
  const tabs = COST_TABS.map((item) => {
    if (item.key === "charges") return { ...item, alert: openRequests || undefined };
    if (item.key === "debts") return { ...item, alert: data?.debts?.length || undefined };
    return item;
  });
  const [search, setSearch] = useState("");
  const [rateDraft, setRateDraft] = useState<Partial<Record<IvsRateKey, string>>>({});
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  const refreshPayments = () => {
    refresh();
    router.refresh();
  };
  const detailRef = useRef<HTMLDivElement>(null);
  const scrollToDetail = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setLoadError("");
      try {
        const res = await fetch(`/api/admin/live-costs?month=${month}`, { signal: controller.signal });
        const result = await res.json();
        if (!res.ok) throw new Error(result?.error || "조회 실패");
        if (!controller.signal.aborted) setData(result);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "조회 중 오류");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [month, version]);

  const post = useCallback(async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      const r = await fetch("/api/admin/live-costs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "처리 실패");
      if (body.action === "grant" || body.action === "debt_settle") router.refresh();
      return d;
    } catch (e: any) {
      appAlert({ message: e?.message || "처리 중 오류", type: "warning" });
      return null;
    } finally {
      setBusy(null);
    }
  }, [appAlert, router]);

  const saveRates = async () => {
    const d = await post({ action: "rates", rates: rateDraft }, "rates");
    if (d) {
      toast.success("단가·마진이 저장되었습니다. 다음 계량부터 반영됩니다");
      setRateDraft({});
      refresh();
    }
  };
  const meterNow = async () => {
    const d = await post({ action: "meter_now" }, "meter");
    if (d) {
      toast.success(`계량 완료: 셀러 ${d.sellers}명 · 차감 ${pt(d.points)}`);
      if (d.revoked?.length) appAlert({ message: `잔액 부족으로 송출을 끊고 스트림 키를 회수한 셀러 ${d.revoked.length}명`, type: "warning" });
      if (d.errors?.length) appAlert({ message: `계량 실패 ${d.errors.length}건\n${d.errors.map((e: any) => e.error).join("\n")}`, type: "warning" });
      refresh();
    }
  };
  const syncAws = async () => {
    const d = await post({ action: "sync_aws" }, "sync");
    if (d) {
      toast.success(`AWS 비용 ${d.rows}건 반영 (${d.from}~${d.to})`);
      refresh();
    }
  };

  const totals = useMemo(() => {
    const t = { sellers: 0, balance: 0, inputSeconds: 0, deliveredSeconds: 0, points: 0, costKrw: 0, profitKrw: 0, actUsd: 0 };
    for (const s of data?.sellers ?? []) {
      t.sellers += 1; t.balance += s.balance;
      t.inputSeconds += s.month.inputSeconds; t.deliveredSeconds += s.month.deliveredSeconds;
      t.points += s.month.points; t.costKrw += s.month.costKrw; t.profitKrw += s.month.profitKrw; t.actUsd += s.actualTotalUsd;
    }
    return t;
  }, [data]);

  const rates = data?.rates ?? IVS_RATE_DEFAULTS;

  const query = search.trim().toLowerCase();
  const sellers = data?.sellers.filter((s) =>
    [s.shopName, s.userName, s.userEmail].some((value) => value?.toLowerCase().includes(query)),
  ) ?? [];
  const hosts = tab === "points" && data
    ? data.unprepared.filter((h) => h.name.toLowerCase().includes(query))
    : [];

  const prepareWallet = async (host: Payload["unprepared"][number]) => {
    const ok = await appConfirm({
      title: "채널 방송실과 지갑을 준비할까요?",
      message: host.name + "의 허용된 방송실을 만들고 포인트 지급 화면을 엽니다.",
      confirmText: "준비하기",
    });
    if (!ok) return;
    const result = await post({ ...host, action: "prepare_wallet" }, "prepare_wallet");
    if (result?.sellerId) {
      setTab("points");
      setSearch("");
      scrollToDetail.current = true;
      setOpen(result.sellerId);
      refresh();
    }
  };

  const showDetail = tab === "points" && !!open && sellers.some((s) => s.sellerId === open);
  useEffect(() => {
    if (scrollToDetail.current && showDetail && !loading) {
      detailRef.current?.scrollIntoView({ block: "nearest" });
      scrollToDetail.current = false;
    }
  }, [showDetail, open, loading]);

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">자체 송출 포인트·비용</h1>
        {tab !== "rates" && tab !== "debts" && (
          <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white max-sm:w-full">
            <button onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-xl p-3 hover:bg-gray-50" aria-label="이전 달"><ChevronLeft size={16} /></button>
            <span className="w-24 text-center text-sm font-bold text-gray-800" aria-live="polite">{month}</span>
            <button onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-xl p-3 hover:bg-gray-50" aria-label="다음 달"><ChevronRight size={16} /></button>
          </div>
        )}
      </div>

      <Tabs
        ariaLabel="자체 송출 포인트·비용"
        items={tabs}
        value={tab}
        onChange={setTab}
        mobileGrid
        className="max-md:[&_[role=tablist]]:grid-cols-3 md:[&_button]:px-2 xl:[&_button]:px-4"
      />

      {data && !data.configured && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-800 flex items-start gap-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <span>서버에 AWS 자격증명이 없어 채널 생성·계량·비용 동기화가 동작하지 않습니다. 단가 설정과 포인트 지급은 가능합니다.</span>
        </div>
      )}

      {data?.health && data.health.problems.length > 0 && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">포인트 계량이 정상적으로 돌지 않고 있습니다 — 차감과 잔액 부족 송출 차단도 멈춘 상태입니다.</p>
            {data.health.problems.map((p) => <p key={p}>· {p}</p>)}
            <p className="text-red-600">마지막 계량 실행: {dt(data.health.lastRunAt)} · 서버 크론(live-points)과 logs/live-points.log 를 확인하세요.</p>
          </div>
        </div>
      )}

      {tab === "charges" && <LivePointChargeHistory month={month} onChanged={refreshPayments} />}

      {loading && tab !== "charges" && <div className="p-8 text-center text-gray-500"><Loader2 size={18} className="inline animate-spin" aria-label="월별 기록 조회 중" /></div>}
      {loadError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-white p-4 text-sm text-red-600">
          {loadError}
          <button className="ml-3 underline" onClick={refresh}>다시 조회</button>
        </div>
      )}

      {data && (
        <div hidden={tab === "charges" || loading || !!loadError || data.month !== month} className="space-y-4">
          {tab === "debts" && <DebtList debts={data.debts ?? []} busy={busy} post={post} onChanged={refresh} />}

          {tab === "overview" && (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-4">
              {[
                { label: "현재 잔액 합계", value: pt(totals.balance), sub: `송출 계정 ${totals.sellers}개` },
                { label: "차감 포인트", value: pt(totals.points) },
                { label: "추정 원가", value: krw(totals.costKrw), sub: `마진 수익 ${krw(totals.profitKrw)}` },
                { label: "송출 시간", value: formatHours(totals.inputSeconds) },
                { label: "시청자 시간", value: formatHours(totals.deliveredSeconds) },
                { label: "AWS 확정 비용", value: data.lastSyncedAt ? usd(totals.actUsd) : "미집계", sub: data.lastSyncedAt ? krw(totals.actUsd * rates.usdKrw) : undefined },
              ].map((c) => (
                <div key={c.label} className="rounded-xl border border-gray-100 bg-white p-3 md:p-5">
                  <p className="text-xs text-gray-500 md:text-sm">{c.label}</p>
                  <p className="mt-1 text-lg font-bold text-gray-900 md:text-2xl">{c.value}</p>
                  {c.sub && <p className="mt-1 text-xs text-gray-500">{c.sub}</p>}
                </div>
              ))}
            </div>
          )}

          {tab === "aws" && (
            <div className="space-y-4 rounded-xl border border-gray-100 bg-white p-4 md:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-gray-900">AWS 비용 비교</h2>
                  <p className="mt-1 text-xs text-gray-500">
                    선택 월 마지막 동기화 · {data.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString("ko-KR") : "기록 없음"}
                  </p>
                </div>
                  <button onClick={syncAws} disabled={busy !== null || !data?.configured} className="flex items-center gap-1 text-xs px-3 py-2.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40">
                    {busy === "sync" ? <Loader2 size={12} className="animate-spin" /> : <CloudDownload size={12} />} AWS 비용 동기화 (이번 달)
                  </button>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-4">
                <div>
                  <p className="text-xs text-gray-600">추정 원가</p>
                  <p className="mt-1 text-lg font-bold">{krw(totals.costKrw)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-600">AWS 확정 비용</p>
                  <p className="mt-1 text-lg font-bold">{data.lastSyncedAt ? krw(totals.actUsd * rates.usdKrw) : "미집계"}</p>
                  {data.lastSyncedAt && <p className="text-xs text-gray-500">{usd(totals.actUsd)} · 환율 {krw(rates.usdKrw)}</p>}
                </div>
              </div>
              <p className="text-xs leading-relaxed text-gray-500">
                AWS 확정 비용은 Cost Explorer에서 sellerId 비용 할당 태그를 활성화한 이후의 청구액입니다. 보통 하루 뒤에 반영됩니다.
                화질과 지역에 따라 시청 단가가 달라지므로 월말에 추정 원가와 비교해 주세요.
              </p>
            </div>
          )}

          {tab === "rates" && (
            <div className="space-y-5 rounded-xl border border-gray-100 bg-white p-4 md:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-gray-900">단가·마진 설정</h2>
                <button onClick={meterNow} disabled={busy !== null || !data?.configured} className="flex items-center gap-1 text-xs px-3 py-2.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
                  {busy === "meter" ? <Loader2 size={12} className="animate-spin" /> : <Gauge size={12} />} 지금 계량
                </button>
              </div>
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
                {RATE_KEYS.map((k) => (
                  <label key={k} className="block">
                    <span className="text-sm font-bold text-gray-600">{IVS_RATE_LABELS[k].label}</span>
                    <span className="ml-1 inline-block text-xs text-gray-500">{IVS_RATE_LABELS[k].unit}</span>
                    <input
                      type="number" step="any" disabled={busy === "rates"} value={rateDraft[k] ?? rates[k]}
                      onChange={(e) => setRateDraft({ ...rateDraft, [k]: e.target.value })}
                      className="mt-1 w-full text-sm border border-gray-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-brand-300"
                    />
                    <span className="block text-xs text-gray-500 mt-0.5 leading-snug">{IVS_RATE_LABELS[k].hint}</span>
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="max-w-2xl text-xs leading-relaxed text-gray-500">
                  차감 포인트 = (송출 시간 × 송출 단가 + 시청자 시간 × 시청 단가) × 환율 × (1 + 마진/100) · 1포인트 = 1원 · 방송 중에는 1분마다, 그 외에는 약 5분마다 계량합니다. 지표 지연으로 최근 10분은 다음 계량에 반영합니다.
                  <br />CloudWatch의 채널 사용량을 기준으로 라이브 전후와 방송 외 송출 시간도 차감합니다. 공개 방송 중에는 잔액이 부족해도 송출을 유지하며 부족분은 미납으로 기록합니다.
                </p>
                <button onClick={saveRates} disabled={busy !== null || !Object.keys(rateDraft).length || Object.values(rateDraft).includes("")} className="flex items-center gap-1 text-xs px-3 py-2.5 rounded-lg bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40">
                  {busy === "rates" ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 저장
                </button>
              </div>
            </div>
          )}

          <div hidden={tab !== "overview" && tab !== "points" && tab !== "aws"} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-gray-800">
                {tab === "overview" ? "계정별 사용량" : tab === "points" ? "송출 포인트 지급 · 내역" : "계정별 비용"}
              </h2>
              <input
                className="input-field min-w-0 text-sm sm:max-w-xs"
                type="search"
                placeholder="셀러, 파트너, 에이전시 이름 검색"
                aria-label="송출 계정 검색"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {tab === "points" && (
              <p className="text-xs text-gray-600">계정을 선택하면 포인트를 지급하거나 내역을 볼 수 있습니다. 파트너와 에이전시는 모든 방송실이 방송실 1의 지갑을 함께 씁니다.</p>
            )}
            {hosts.map((host) => (
              <div key={host.hostType + host.hostId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-4 py-3 text-sm">
                <span>[{host.hostType === "PARTNER" ? "파트너" : "에이전시"}] {host.name}</span>
                <button className="py-2 font-bold text-brand-700" disabled={!!busy} onClick={() => prepareWallet(host)}>방송실 · 지갑 준비</button>
              </div>
            ))}
            <div className="divide-y divide-gray-100 rounded-xl border border-gray-100 bg-white">
              {!sellers.length && !hosts.length && (
                <p className="p-8 text-center text-sm text-gray-500">{query ? "검색 결과가 없습니다." : "송출 계정이 없습니다."}</p>
              )}
              {sellers.map((s) => {
                const isOpen = open === s.sellerId;
                const expanded = tab === "points" && isOpen;
                return (
                  <div key={s.sellerId} className="rounded-xl">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => {
                        setTab("points");
                        scrollToDetail.current = !expanded;
                        setOpen(expanded ? null : s.sellerId);
                      }}
                      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl p-4 text-left transition-colors md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] ${expanded ? "bg-brand-50" : "hover:bg-gray-50"}`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-gray-900">{s.shopName}</span>
                        <span className="mt-0.5 block text-xs text-gray-500">{s.userEmail}</span>
                        {tab === "points" && (
                          <span className="mt-1 block text-xs text-gray-500">
                            {s.hasChannel ? <span className="text-green-700">송출 채널 있음</span> : "아직 송출 안 함"}
                            {s.hasChannel && !s.hasKey && <span className="ml-2 text-red-600">스트림 키 없음</span>}
                          </span>
                        )}
                      </span>
                      <span className="col-span-2 grid grid-cols-2 gap-2 md:col-span-1 md:grid-cols-4">
                        {tab === "overview" && (
                          <>
                            <Metric label="송출 / 시청" value={`${formatHours(s.month.inputSeconds)} / ${formatHours(s.month.deliveredSeconds)}`} />
                            <Metric label="차감 포인트" value={pt(s.month.points)} />
                            <Metric label="추정 원가" value={krw(s.month.costKrw)} />
                            <Metric label="마진 수익" value={krw(s.month.profitKrw)} />
                          </>
                        )}
                        {tab === "points" && (
                          <>
                            <Metric
                              label="현재 잔액"
                              value={s.roomNo > 1 ? "공유 지갑" : pt(s.balance)}
                              color={s.roomNo > 1 ? "text-brand-700" : s.balance <= 0 ? "text-red-600" : s.balance < rates.minStartPoints ? "text-amber-700" : undefined}
                            />
                            <Metric label="마진" value={`${s.marginPct}%${s.sellerMarginPct == null ? " 기본" : ""}`} />
                            <Metric label="월 지급" value={pt(s.month.granted)} />
                            <Metric label="월 차감" value={pt(s.month.points)} />
                          </>
                        )}
                        {tab === "aws" && (
                          <>
                            <Metric label="추정 원가" value={krw(s.month.costKrw)} />
                            <Metric label="AWS 확정" value={Object.keys(s.actualByService).length ? usd(s.actualTotalUsd) : "미집계"} />
                            <span className="col-span-2">
                              <Metric label="서비스별 확정 비용" value={Object.entries(s.actualByService).map(([service, cost]) => `${service} ${usd(cost)}`).join(" · ") || "—"} />
                            </span>
                          </>
                        )}
                      </span>
                      <span className="col-start-2 row-start-1 text-gray-500 md:col-start-3">
                        {tab !== "points" ? <ChevronRight size={16} /> : expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </span>
                    </button>
                    {isOpen && (
                      <div ref={detailRef} hidden={!expanded} className="scroll-mt-24">
                        <SellerDetail
                          seller={s} month={data.month} rates={rates} configured={data.configured}
                          busy={busy} post={post} onChanged={refresh}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, color = "text-gray-900" }: { label: string; value: string; color?: string }) {
  return (
    <span className="min-w-0">
      <span className="block text-xs text-gray-500">{label}</span>
      <span className={`mt-1 block text-[13px] font-semibold tabular-nums ${color}`}>{value}</span>
    </span>
  );
}

function SellerDetail({ seller: s, month, rates, configured, busy, post, onChanged }: {
  seller: SellerRow; month: string; rates: IvsRates; configured: boolean; busy: string | null;
  post: PostAction; onChanged: () => void;
}) {
  const toast = useToast();
  const { appConfirm } = useAppDialog();
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [detail, setDetail] = useState<(typeof DETAIL_TABS)[number]["key"]>("adjust");
  const [marginDraft, setMarginDraft] = useState<string | null>(null);
  const margin = marginDraft ?? (s.sellerMarginPct == null ? "" : String(s.sellerMarginPct));
  const guide = pointsPerHourGuide(rates, s.marginPct);

  const grant = async (sign: 1 | -1) => {
    const n = parseFloat(amount);
    if (!Number.isFinite(n) || n <= 0) { toast.error("포인트를 입력해 주세요"); return; }
    if (!memo.trim()) { toast.error("사유를 입력해 주세요 (예: 11/12 입금 10만원)"); return; }
    const ok = await appConfirm({
      title: sign > 0 ? "포인트를 지급할까요?" : "포인트를 차감할까요?",
      message: `${s.shopName} · ${sign > 0 ? "+" : "-"}${n.toLocaleString()}P\n잔액 ${pt(s.balance)} → ${pt(s.balance + sign * n)}\n사유: ${memo.trim()}`,
      type: sign > 0 ? "confirm" : "warning",
      confirmText: sign > 0 ? "지급" : "차감",
    });
    if (!ok) return;
    const d = await post({ action: "grant", sellerId: s.sellerId, amount: sign * n, memo: memo.trim() }, `grant:${s.sellerId}`);
    if (d) {
      toast.success(`잔액 ${pt(d.balance)}`);
      setAmount("");
      setMemo("");
      onChanged();
    }
  };
  const saveMargin = async (value: string) => {
    const d = await post({ action: "seller_margin", sellerId: s.sellerId, marginPct: value.trim() === "" ? null : value }, `margin:${s.sellerId}`);
    if (d) {
      setMarginDraft(null);
      toast.success(d.marginPct == null ? `기본 마진(${rates.marginPct}%)을 적용합니다` : `마진 ${d.marginPct}% 저장`);
      onChanged();
    }
  };
  const recollect = async (liveId: string) => {
    const d = await post({ action: "recollect", liveId }, `live:${liveId}`);
    if (d) { toast.success("재집계 완료"); onChanged(); }
  };

  return (
    <div className="space-y-3 bg-gray-50/60 px-2 pb-4 md:px-4">
      <Tabs
        ariaLabel={`${s.shopName} 포인트 상세`}
        items={DETAIL_TABS}
        value={detail}
        onChange={setDetail}
        className="[&_button]:justify-center max-md:[&_button]:flex-1 max-md:[&_button]:px-1 max-md:[&_button]:text-xs"
      />
      {detail === "adjust" && (
        <div className="grid gap-3 md:grid-cols-2">
          {s.roomNo > 1 ? (
            <p className="p-4 text-xs text-brand-700">이 채널의 방송실 1에서 잔액 확인과 포인트 지급을 할 수 있어요.</p>
          ) : (
            <div className="bg-white rounded-lg border border-gray-100 p-3 space-y-2">
              <p className="text-sm font-bold text-gray-800">포인트 지급 · 조정 <span className="text-xs font-normal text-gray-500">현재 {pt(s.balance)}</span></p>
              <div className="flex flex-col gap-2 xl:flex-row">
                <input aria-label="조정 포인트" type="number" disabled={!!busy} min="0" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="포인트 (1P = 1원)"
                  className="w-full xl:w-36 text-sm border border-gray-200 rounded-lg px-2.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-brand-300" />
                <input aria-label="지급·조정 사유" type="text" disabled={!!busy} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="사유 (예: 11/12 입금 10만원)" maxLength={200}
                  className="min-w-0 xl:flex-1 text-sm border border-gray-200 rounded-lg px-2.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-brand-300" />
              </div>
              <div className="flex gap-2">
                <button onClick={() => grant(1)} disabled={busy !== null} className="flex flex-1 justify-center items-center gap-1 text-xs px-3 py-2.5 rounded-lg bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40">
                  {busy === `grant:${s.sellerId}` ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} 지급
                </button>
                <button onClick={() => grant(-1)} disabled={busy !== null} className="flex flex-1 justify-center items-center gap-1 text-xs px-3 py-2.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
                  <Minus size={12} /> 차감 조정
                </button>
              </div>
              <p className="text-xs text-gray-500 leading-relaxed">
                {month} 지급 {pt(s.month.granted)} · 조정 {pt(s.month.adjusted)} · 라이브 밖 송출 차감 {pt(s.month.outsideLivePoints)}
                {s.meteredUntil && <> · {dt(s.meteredUntil)}까지 계량</>}
              </p>
            </div>
          )}
          {/* 셀러별 마진 */}
          <div className="bg-white rounded-lg border border-gray-100 p-3 space-y-2">
            <p className="text-sm font-bold text-gray-800">셀러별 마진 <span className="text-xs font-normal text-gray-500">비우면 기본 마진 {rates.marginPct}%</span></p>
            <div className="flex flex-wrap gap-2 items-center">
              <input aria-label="셀러별 마진" type="number" disabled={!!busy} step="any" min="0" value={margin} onChange={(e) => setMarginDraft(e.target.value)} placeholder={`기본 ${rates.marginPct}`}
                className="w-28 text-sm border border-gray-200 rounded-lg px-2.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-brand-300" />
              <span className="text-xs text-gray-500">%</span>
              <button onClick={() => saveMargin(margin)} disabled={busy !== null} className="flex items-center gap-1 text-xs px-3 py-2.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40">
                {busy === `margin:${s.sellerId}` ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 저장
              </button>
              {s.sellerMarginPct != null && (
                <button onClick={() => saveMargin("")} disabled={busy !== null} className="text-xs text-gray-500 underline">기본값 사용</button>
              )}
            </div>
            <p className="text-xs leading-relaxed text-gray-500">
              현재 마진 기준 송출 1시간 약 {pt(guide.inputPerHour)}, 시청자 1명·1시간 약 {pt(guide.perViewerHour)}입니다.
              변경한 마진은 다음 계량 구간부터 적용됩니다.
            </p>
          </div>
        </div>
      )}

      {detail === "ledger" && <PointLedger key={month} seller={s} month={month} rates={rates} />}

      {detail === "lives" && (
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-gray-600">{month} 자체 송출 라이브</p>
          {s.lives.length === 0 && <p className="text-xs text-gray-400 py-1">이 달에 만든 자체 송출 라이브가 없습니다.</p>}
          {s.lives.map((l) => (
            <div key={l.id} className="bg-white rounded-lg border border-gray-100 p-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 w-full xl:flex-1">
                <p className="text-xs font-bold text-gray-800">{l.title} <span className={`ml-1 text-xs font-medium ${l.status === "LIVE" ? "text-red-500" : "text-gray-400"}`}>{l.status}</span></p>
                <p className="mt-1 text-xs text-gray-500">
                  {l.startedAt && <>{dt(l.startedAt)} ~ {dt(l.endedAt)} · </>}
                  최고 동시 {l.usage?.peakConcurrent ?? l.peakViewerCount}명{l.vodUrl?.startsWith("http") ? " · 녹화 있음" : ""}
                </p>
              </div>
              {l.points ? (
                <div className="text-xs text-gray-600 flex flex-wrap gap-x-3">
                  <span>송출 {formatHours(l.points.inputSeconds)}</span>
                  <span>시청 {formatHours(l.points.deliveredSeconds)}</span>
                  <span>원가 {krw(l.points.costUsd * rates.usdKrw)}</span>
                  <span className="font-bold text-gray-900">차감 {pt(l.points.points)}</span>
                </div>
              ) : (
                <span className="text-xs text-gray-400">{l.startedAt ? "계량 대기" : "시작 전"}</span>
              )}
              {l.startedAt && (
                <button onClick={() => recollect(l.id)} disabled={busy !== null || !configured} title="라이브 구간(시작~종료) 참고 사용량 다시 읽기 — 포인트에는 영향 없음"
                  className="flex items-center gap-1 text-xs px-3 py-2 rounded-md border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
                  {busy === `live:${l.id}` ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} 참고 재집계
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PointLedger({ seller, month, rates }: { seller: SellerRow; month: string; rates: IvsRates }) {
  const [ledger, setLedger] = useState<LedgerRow[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadLedger() {
      setError(false);
      setLedger(null);
      try {
        const response = await fetch(`/api/admin/live-costs?ledger=${encodeURIComponent(seller.sellerId)}&month=${month}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setLedger(data.rows);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    loadLedger();
    return () => controller.abort();
  }, [seller, month, retry]);

  return (
    <div className="overflow-hidden rounded-lg border border-gray-100 bg-white">
      <p className="px-3 py-3 text-xs font-bold text-gray-600">포인트 내역 ({month})</p>
      {error ? (
        <p role="alert" className="px-3 pb-3 text-xs text-red-600">
          포인트 내역을 불러오지 못했습니다.
          <button onClick={() => setRetry((v) => v + 1)} className="ml-2 underline">다시 조회</button>
        </p>
      ) : ledger === null ? (
        <div className="p-4 text-center"><Loader2 size={14} className="inline animate-spin text-gray-400" /></div>
      ) : ledger.length === 0 ? (
        <p className="px-3 pb-3 text-xs text-gray-500">내역이 없습니다.</p>
      ) : (
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">일시</th>
                <th className="px-2 text-left font-medium">구분</th>
                <th className="px-2 text-left font-medium">내용</th>
                <th className="px-2 text-right font-medium">포인트</th>
                <th className="px-3 text-right font-medium">잔액</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((r) => (
                <tr key={r.id} className="border-t border-gray-100">
                  <td className="whitespace-nowrap px-3 py-2 text-gray-500">{dt(r.type === "USAGE" ? r.periodStart : r.createdAt)}</td>
                  <td className="px-2">
                    <span className={`whitespace-nowrap rounded px-1.5 py-0.5 font-medium ${r.type === "GRANT" ? "bg-green-50 text-green-700" : r.type === "WAIVE" ? "bg-red-50 text-red-600" : r.type === "ADJUST" ? "bg-brand-50 text-brand-700" : "bg-gray-100 text-gray-600"}`}>
                      {TYPE_LABEL[r.type] || r.type}
                    </span>
                  </td>
                  <td className="px-2 text-gray-600">
                    {r.type === "USAGE"
                      ? <>{hm(r.periodStart)}~{hm(r.periodEnd)} · 송출 {formatHours(r.inputSeconds)} · 시청 {formatHours(r.deliveredSeconds)} · 원가 {krw(r.costUsd * (r.usdKrw ?? rates.usdKrw))} · 마진 {r.marginPct}%{r.liveTitle ? ` · ${r.liveTitle}` : " · 라이브 밖"}</>
                      : r.memo}
                  </td>
                  <td className={`px-2 text-right font-bold ${r.amount > 0 ? "text-green-600" : "text-gray-800"}`}>{r.amount > 0 ? "+" : ""}{pt(r.amount)}</td>
                  <td className="px-3 text-right text-gray-500">{pt(r.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DebtList({ debts, busy, post, onChanged }: {
  debts: DebtRow[];
  busy: string | null;
  post: PostAction;
  onChanged: () => void;
}) {
  const toast = useToast();
  const { appPrompt, appAlert } = useAppDialog();

  async function remind(d: DebtRow) {
    const result = await post({ action: "debt_remind", sellerId: d.walletId }, "debt");
    if (result) toast.success(result.message || "결제 안내를 보냈어요.");
  }

  async function settle(d: DebtRow) {
    const input = await appPrompt({
      title: "입금 확인한 금액만큼 미납을 줄일까요?",
      message: `${d.name} 미납 ${pt(d.debt)}\n확인한 입금 금액(P)을 숫자로 입력하세요.`,
      placeholder: String(d.debt),
      required: true,
      confirmText: "차감",
    });
    if (input == null) return;
    const amount = Number(input.replaceAll(",", "").trim());
    if (!Number.isFinite(amount) || amount <= 0 || amount > d.debt) {
      appAlert({ message: `0보다 크고 ${pt(d.debt)} 이하인 금액을 입력해 주세요.`, type: "warning" });
      return;
    }
    const result = await post({ action: "debt_settle", sellerId: d.walletId, amount, memo: "관리자 입금 확인" }, "debt");
    if (result) {
      toast.success("미납을 줄였어요.");
      onChanged();
    }
  }

  async function waive(d: DebtRow) {
    const memo = await appPrompt({
      title: "미납을 면제할까요?",
      message: `${d.name} 미납 ${pt(d.debt)}을 회사 손실로 처리합니다. 사유를 남겨 주세요.`,
      placeholder: "면제 사유",
      required: true,
      confirmText: "면제",
    });
    if (!memo) return;
    const result = await post({ action: "debt_waive", sellerId: d.walletId, memo }, "debt");
    if (result) {
      toast.success("미납을 면제했어요.");
      onChanged();
    }
  }

  return (
    <div className="rounded-xl border border-gray-100 bg-white" data-testid="debt-list">
      <div className="p-4">
        <h2 className="font-bold text-gray-800">자체 송출 미납 목록 <span className="text-red-600">{debts.length}건</span></h2>
        <p className="mt-1 text-xs text-gray-500">충전하면 미납분이 먼저 차감됩니다. 미납이 남아 있으면 새 자체 송출을 시작할 수 없습니다.</p>
      </div>
      {!debts.length && <p className="p-6 text-center text-sm text-gray-500">미납이 없습니다.</p>}
      {debts.map((d) => (
        <div key={d.walletId} className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 p-4">
          <div className="min-w-0 flex-1 basis-52">
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
              {d.name}
              {d.live && <span className="rounded bg-red-50 px-2 py-1 text-xs text-red-600">방송 중</span>}
            </div>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
              <span>발생일 {dt(d.since)}</span>
              <span>연락처 {d.contact || "-"}</span>
            </p>
          </div>
          <p className="text-sm font-bold text-red-600">미납 {pt(d.debt)}</p>
          <div className="flex flex-wrap gap-2 text-xs font-semibold max-md:w-full [&_button]:rounded-lg [&_button]:border [&_button]:px-2 [&_button]:py-2.5 max-md:[&_button]:flex-1">
            <button disabled={!!busy} onClick={() => remind(d)}>독촉 알림</button>
            <button disabled={!!busy} onClick={() => settle(d)}>수동 차감</button>
            <button disabled={!!busy} onClick={() => waive(d)} className="border-red-200 text-red-600">면제</button>
          </div>
        </div>
      ))}
    </div>
  );
}
