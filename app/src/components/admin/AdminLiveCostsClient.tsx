"use client";

// 자체 송출(IVS) 포인트·비용 (최고관리자).
// - 셀러별 포인트 잔액, 마진, 월 차감 포인트·원가·마진 수익, AWS 확정 비용(Cost Explorer)을 나란히 보여 준다.
// - 셀러 결제를 확인한 뒤 여기서 포인트를 지급하고, 셀러별 마진을 정한다(비우면 기본 마진).
// - 차감은 계량 크론(/api/cron/live-points, 1분마다 — 방송 중이 아닌 셀러는 약 5분마다)이 채널 사용량 × 단가 × 환율 × (1+마진)으로 처리한다.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Loader2, RefreshCw, Save, CloudDownload, AlertTriangle, Gauge, Plus, Minus } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { useAppDialog } from "@/components/shared/AppDialog";
import {
  IVS_RATE_DEFAULTS,
  IVS_RATE_LABELS,
  formatHours,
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
type Payload = {
  unprepared: {hostType:string;hostId:string;name:string}[];
  month: string; configured: boolean; rates: IvsRates; lastSyncedAt: string | null; sellers: SellerRow[];
  health?: { watched: number; lastRunAt: string | null; problems: string[] } | null;
  debts?: DebtRow[];
};
// 2026-12-19 자체 송출 미납(잔액 마이너스) 지갑
type DebtRow = { walletId: string; name: string; debt: number; balance: number; since: string | null; live: boolean; contact: string | null };
type LedgerRow = {
  id: string; type: string; amount: number; balanceAfter: number; periodStart: string | null; periodEnd: string | null;
  liveStreamId: string | null; liveTitle: string | null; inputSeconds: number; deliveredSeconds: number; costUsd: number;
  marginPct: number | null; usdKrw: number | null; memo: string | null; createdAt: string;
};

const RATE_KEYS = Object.keys(IVS_RATE_DEFAULTS) as IvsRateKey[];
const usd = (n: number) => `$${n.toFixed(n >= 100 ? 0 : 2)}`;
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
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const emptyRateForm = () => Object.fromEntries(RATE_KEYS.map((k) => [k, ""])) as Record<IvsRateKey, string>;

export default function AdminLiveCostsClient() {
  const toast = useToast();
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [search,setSearch] = useState("");
  const [rateForm, setRateForm] = useState<Record<IvsRateKey, string>>(emptyRateForm);

  const load = useCallback(async (m: string) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/live-costs?month=${m}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || "조회 실패");
      setData(d);
      setRateForm(Object.fromEntries(RATE_KEYS.map((k) => [k, String(d.rates[k])])) as Record<IvsRateKey, string>);
    } catch (e: any) {
      appAlert({ message: e?.message || "조회 중 오류", type: "warning" });
    } finally {
      setLoading(false);
    }
  }, [appAlert]);

  useEffect(() => { load(month); }, [month, load]);

  const post = useCallback(async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      const r = await fetch("/api/admin/live-costs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "처리 실패");
      return d;
    } catch (e: any) {
      appAlert({ message: e?.message || "처리 중 오류", type: "warning" });
      return null;
    } finally {
      setBusy(null);
    }
  }, [appAlert]);

  const saveRates = async () => {
    const d = await post({ action: "rates", rates: rateForm }, "rates");
    if (d) { toast.success("단가·마진이 저장되었습니다. 다음 계량부터 반영됩니다"); load(month); }
  };
  const meterNow = async () => {
    const d = await post({ action: "meter_now" }, "meter");
    if (d) {
      toast.success(`계량 완료: 셀러 ${d.sellers}명 · 차감 ${pt(d.points)}`);
      if (d.revoked?.length) appAlert({ message: `잔액 부족으로 송출을 끊고 스트림 키를 회수한 셀러 ${d.revoked.length}명`, type: "warning" });
      if (d.errors?.length) appAlert({ message: `계량 실패 ${d.errors.length}건\n${d.errors.map((e: any) => e.error).join("\n")}`, type: "warning" });
      load(month);
    }
  };
  const syncAws = async () => {
    const d = await post({ action: "sync_aws" }, "sync");
    if (d) {
      toast.success(`AWS 비용 ${d.rows}건 반영 (${d.from}~${d.to})`);
      load(month);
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

  return (
    <div className="space-y-5">
      {/* 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">자체 송출 포인트·비용</h1>
          <p className="text-xs text-gray-500 mt-0.5">셀러·파트너·에이전시 포인트 잔액과 차감 내역과 Amazon IVS 원가, AWS 실제 청구액</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setMonth(shiftMonth(month, -1))} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="이전 달"><ChevronLeft size={16} /></button>
          <span className="text-sm font-bold text-gray-800 w-20 text-center">{month}</span>
          <button onClick={() => setMonth(shiftMonth(month, 1))} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" aria-label="다음 달"><ChevronRight size={16} /></button>
        </div>
      </div>

      {data && !data.configured && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-800 flex items-start gap-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <span>서버에 AWS 자격증명이 없어 채널 생성·계량·비용 동기화가 동작하지 않습니다. 단가 설정과 포인트 지급은 가능합니다.</span>
        </div>
      )}

      {data?.health && data.health.problems.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">포인트 계량이 정상적으로 돌지 않고 있습니다 — 차감과 잔액 부족 송출 차단도 멈춘 상태입니다.</p>
            {data.health.problems.map((p) => <p key={p}>· {p}</p>)}
            <p className="text-red-600">마지막 계량 실행: {dt(data.health.lastRunAt)} · 서버 크론(live-points)과 logs/live-points.log 를 확인하세요.</p>
          </div>
        </div>
      )}

      {/* 요약 */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          { label: "자체 송출 셀러", value: `${totals.sellers}명`, sub: `잔액 합 ${pt(totals.balance)}` },
          { label: "송출 시간", value: formatHours(totals.inputSeconds) },
          { label: "시청자 시간", value: formatHours(totals.deliveredSeconds) },
          { label: "차감 포인트", value: pt(totals.points) },
          { label: "원가 (추정)", value: krw(totals.costKrw), sub: `마진 수익 ${krw(totals.profitKrw)}` },
          { label: "AWS 확정", value: usd(totals.actUsd), sub: totals.actUsd > 0 ? krw(totals.actUsd * rates.usdKrw) : undefined },
        ].map((c) => (
          <div key={c.label} className="bg-white rounded-xl border border-gray-100 p-3">
            <p className="text-[11px] text-gray-400">{c.label}</p>
            <p className="text-base font-bold text-gray-900 mt-0.5">{c.value}</p>
            {c.sub && <p className="text-[10px] text-gray-400">{c.sub}</p>}
          </div>
        ))}
      </div>

      {/* 단가·마진 + 계량/동기화 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-gray-800">단가·마진 설정</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={meterNow} disabled={busy !== null || !data?.configured} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
              {busy === "meter" ? <Loader2 size={12} className="animate-spin" /> : <Gauge size={12} />} 지금 계량
            </button>
            <button onClick={syncAws} disabled={busy !== null || !data?.configured} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40">
              {busy === "sync" ? <Loader2 size={12} className="animate-spin" /> : <CloudDownload size={12} />} AWS 비용 동기화 (이번 달)
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {RATE_KEYS.map((k) => (
            <label key={k} className="block">
              <span className="text-[11px] font-bold text-gray-600">{IVS_RATE_LABELS[k].label}</span>
              <span className="text-[10px] text-gray-400 ml-1">{IVS_RATE_LABELS[k].unit}</span>
              <input
                type="number" step="any" value={rateForm[k]}
                onChange={(e) => setRateForm({ ...rateForm, [k]: e.target.value })}
                className="mt-1 w-full text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-brand-300"
              />
              <span className="block text-[10px] text-gray-400 mt-0.5 leading-snug">{IVS_RATE_LABELS[k].hint}</span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] text-gray-400">
            차감 포인트 = (송출 시간 × 송출 단가 + 시청자 시간 × 시청 단가) × 환율 × (1 + 마진/100) · 1포인트 = 1원 · 계량 크론 1분마다(방송 중), 공개 방송 중에는 잔액이 모자라도 끊지 않고 미납으로 남김, 최근 10분은 지표 지연 때문에 다음 계량으로 넘김
            <br />AWS 확정 비용 마지막 동기화: {data?.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString("ko-KR") : "없음"}
          </p>
          <button onClick={saveRates} disabled={busy !== null} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40">
            {busy === "rates" ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 저장
          </button>
        </div>
      </div>

      {/* 2026-12-19 미납 목록 — 공개 방송 중에는 끊지 않고(무제한 유예) 모자란 만큼 미납으로 남는다 */}
      <div className="bg-white rounded-xl border border-red-100 p-4 space-y-2" data-testid="debt-list">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-gray-800">자체 송출 미납 목록 <span className="text-red-600">{data?.debts?.length ?? 0}건</span></p>
          <p className="text-[11px] text-gray-500">충전(지급)하면 미납분이 먼저 빠져요. 미납이 있으면 새 자체 송출을 시작할 수 없어요.</p>
        </div>
        {!data?.debts?.length ? (
          <p className="text-xs text-gray-400 py-2">미납이 없습니다.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[640px]">
              <thead><tr className="text-left text-gray-400 border-b"><th className="py-1.5 font-medium">계정</th><th className="font-medium text-right">미납 금액</th><th className="font-medium pl-3">발생일</th><th className="font-medium">연락처</th><th className="font-medium text-right">처리</th></tr></thead>
              <tbody>
                {data.debts.map((d) => (
                  <tr key={d.walletId} className="border-b last:border-0">
                    <td className="py-2">{d.name}{d.live && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">방송 중</span>}</td>
                    <td className="text-right font-bold text-red-600">{pt(d.debt)}</td>
                    <td className="pl-3 text-gray-600">{dt(d.since)}</td>
                    <td className="text-gray-600">{d.contact || "-"}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button className="px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40" disabled={busy !== null} onClick={async () => {
                        const r = await post({ action: "debt_remind", sellerId: d.walletId }, "debt");
                        if (r) toast.success(r.message || "결제 안내를 보냈어요.");
                      }}>독촉 알림</button>
                      <button className="px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-40" disabled={busy !== null} onClick={async () => {
                        const amt = await appPrompt({ title: "입금 확인한 금액만큼 미납을 줄일까요?", message: `${d.name} 미납 ${pt(d.debt)}\n확인한 입금 금액(P)을 숫자로 입력하세요.`, placeholder: String(d.debt), required: true, confirmText: "차감" });
                        if (amt == null) return;
                        const n = parseFloat(amt.replace(/[^0-9.]/g, ""));
                        if (!Number.isFinite(n) || n <= 0 || n > d.debt) { appAlert({ message: `1~${d.debt.toLocaleString()} 사이 숫자로 입력해 주세요.`, type: "warning" }); return; }
                        const r = await post({ action: "debt_settle", sellerId: d.walletId, amount: n, memo: "관리자 입금 확인" }, "debt");
                        if (r) { toast.success("미납을 줄였어요."); load(month); }
                      }}>수동 차감</button>
                      <button className="px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-40" disabled={busy !== null} onClick={async () => {
                        const memo = await appPrompt({ title: "미납을 면제할까요?", message: `${d.name} 미납 ${pt(d.debt)}을 회사 손실로 처리합니다. 사유를 남겨 주세요.`, placeholder: "면제 사유", required: true, confirmText: "면제" });
                        if (!memo) return;
                        const r = await post({ action: "debt_waive", sellerId: d.walletId, memo }, "debt");
                        if (r) { toast.success("미납을 면제했어요."); load(month); }
                      }}>면제</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-bold">송출 포인트 지급 · 내역</h2>
        <p className="text-xs text-gray-600">계정을 눌러 포인트를 지급하세요. 파트너와 에이전시는 방송실 1의 잔액을 모든 방송실이 함께 사용해요.</p>
        <input className="input-field text-sm" type="search" placeholder="셀러, 파트너, 에이전시 이름 검색" aria-label="송출 계정 검색" value={search} onChange={e=>setSearch(e.target.value)} />
        {data?.unprepared.filter(h=>h.name.includes(search.trim())).map(h=><div key={h.hostType+h.hostId} className="flex justify-between items-center rounded-lg border bg-white p-3 text-xs">
          <span>[{h.hostType==="PARTNER"?"파트너":"에이전시"}] {h.name}</span>
          <button className="text-brand-700 font-bold" disabled={!!busy} onClick={async()=>{
            if(!await appConfirm({title:"채널 방송실과 지갑을 준비할까요?", message:h.name+"의 허용된 방송실을 만들고 포인트 지급 화면을 엽니다.",confirmText:"준비하기"}))return;
            const d=await post({...h,action:"prepare_wallet"},"prepare_wallet");
            if(d?.sellerId){setSearch("");setOpen(d.sellerId);await load(month);}
          }}>방송실 · 지갑 준비</button>
        </div>)}
      </div>
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="hidden md:grid grid-cols-[minmax(0,2fr)_1fr_0.6fr_1fr_0.9fr_1fr_0.8fr_0.4fr] gap-2 px-4 py-2 bg-gray-50 text-[11px] font-bold text-gray-500">
          <span>송출 계정</span><span>잔액</span><span>마진</span><span>송출 / 시청</span><span>원가</span><span>차감 포인트</span><span>AWS 확정</span><span></span>
        </div>
        {loading && <div className="p-8 text-center text-sm text-gray-400"><Loader2 size={18} className="animate-spin inline" /></div>}
        {!loading && data && data.sellers.length === 0 && (
          <div className="p-8 text-center text-sm text-gray-400">라이브 셀러가 없습니다.</div>
        )}
        {!loading && data?.sellers.filter(s=>[s.shopName,s.userName,s.userEmail].some(v=>v?.toLowerCase().includes(search.trim().toLowerCase()))).map((s) => {
          const isOpen = open === s.sellerId;
          return (
            <div key={s.sellerId} className="border-t border-gray-100">
              <button onClick={() => setOpen(isOpen ? null : s.sellerId)} className="w-full text-left px-4 py-3 grid grid-cols-2 md:grid-cols-[minmax(0,2fr)_1fr_0.6fr_1fr_0.9fr_1fr_0.8fr_0.4fr] gap-2 items-center hover:bg-gray-50">
                <div className="min-w-0 col-span-2 md:col-span-1">
                  <p className="text-sm font-bold text-gray-900 truncate">{s.shopName}</p>
                  <p className="text-[10px] text-gray-400 truncate">
                    {s.userEmail} · {s.hasChannel ? <span className="text-green-600 font-medium">송출 채널 있음</span> : <span className="text-gray-400">아직 송출 안 함</span>}
                    {s.hasChannel && !s.hasKey && <span className="text-red-500 ml-1">(스트림 키 없음)</span>}
                  </p>
                </div>
                <span className={`text-xs font-bold ${s.balance <= 0 ? "text-red-600" : s.balance < rates.minStartPoints ? "text-amber-600" : "text-gray-900"}`}>{s.roomNo > 1 ? "공유 지갑" : pt(s.balance)}</span>
                <span className="text-xs text-gray-700">{s.marginPct}%{s.sellerMarginPct == null && <span className="text-[10px] text-gray-400"> 기본</span>}</span>
                <span className="text-xs text-gray-700">{formatHours(s.month.inputSeconds)} / {formatHours(s.month.deliveredSeconds)}</span>
                <span className="text-xs text-gray-700">{krw(s.month.costKrw)}</span>
                <span className="text-xs font-bold text-gray-900">{pt(s.month.points)} <span className="text-[10px] font-normal text-green-600">+{krw(s.month.profitKrw)}</span></span>
                <span className="text-xs text-gray-700">{s.actualTotalUsd > 0 ? usd(s.actualTotalUsd) : <span className="text-gray-300">-</span>}</span>
                <span className="text-gray-400 justify-self-end">{isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
              </button>
              {isOpen && (
                <SellerDetail
                  seller={s} month={month} rates={rates} configured={Boolean(data?.configured)}
                  busy={busy} post={post} onChanged={() => load(month)}
                />
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[10px] text-gray-400 leading-relaxed">
        원가·차감 포인트는 CloudWatch(AWS/IVS) 채널 지표 × 위 단가로 계산합니다. 라이브 시작 전·종료 후 송출과 라이브 없이 송출한 시간도 셀러 채널 사용량으로 모두 차감됩니다.
        AWS 확정은 Cost Explorer 에서 sellerId 태그로 나눈 실제 청구액으로, 보통 하루 뒤 반영되고 sellerId 를 비용 할당 태그로 활성화한 이후 발생분만 나뉩니다.
        시청 단가는 화질·지역별로 달라 확정 비용과 차이가 날 수 있으니 월말에 비교해 단가를 보정해 주세요.
      </p>
    </div>
  );
}

function SellerDetail({ seller: s, month, rates, configured, busy, post, onChanged }: {
  seller: SellerRow; month: string; rates: IvsRates; configured: boolean; busy: string | null;
  post: (body: Record<string, unknown>, label: string) => Promise<any>; onChanged: () => void;
}) {
  const toast = useToast();
  const { appConfirm } = useAppDialog();
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [margin, setMargin] = useState(s.sellerMarginPct == null ? "" : String(s.sellerMarginPct));
  const [ledger, setLedger] = useState<LedgerRow[] | null>(null);

  const loadLedger = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/live-costs?ledger=${encodeURIComponent(s.sellerId)}&month=${month}`);
      const d = await r.json();
      setLedger(r.ok ? d.rows : []);
    } catch { setLedger([]); }
  }, [s.sellerId, month]);
  useEffect(() => { loadLedger(); }, [loadLedger]);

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
    if (d) { toast.success(`잔액 ${pt(d.balance)}`); setAmount(""); setMemo(""); onChanged(); }
  };
  const saveMargin = async (value: string) => {
    const d = await post({ action: "seller_margin", sellerId: s.sellerId, marginPct: value.trim() === "" ? null : value }, `margin:${s.sellerId}`);
    if (d) { toast.success(d.marginPct == null ? `기본 마진(${rates.marginPct}%)을 적용합니다` : `마진 ${d.marginPct}% 저장`); onChanged(); }
  };
  const recollect = async (liveId: string) => {
    const d = await post({ action: "recollect", liveId }, `live:${liveId}`);
    if (d) { toast.success("재집계 완료"); onChanged(); }
  };

  return (
    <div className="px-4 pb-4 space-y-3 bg-gray-50/60">
      <div className="grid md:grid-cols-2 gap-3">
        {s.roomNo > 1 ? <p className="py-4 text-xs text-brand-700">이 채널의 방송실 1에서 잔액 확인과 포인트 지급을 할 수 있어요.</p> : (
        <div className="bg-white rounded-lg border border-gray-100 p-3 space-y-2">
          <p className="text-xs font-bold text-gray-800">포인트 지급 · 조정 <span className="font-normal text-gray-400">현재 {pt(s.balance)}</span></p>
          <div className="flex gap-2">
            <input type="number" min="0" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="포인트 (1P = 1원)"
              className="w-32 text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-brand-300" />
            <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="사유 (예: 11/12 입금 10만원)" maxLength={200}
              className="flex-1 min-w-0 text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-brand-300" />
          </div>
          <div className="flex gap-2">
            <button onClick={() => grant(1)} disabled={busy !== null} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40">
              {busy === `grant:${s.sellerId}` ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} 지급
            </button>
            <button onClick={() => grant(-1)} disabled={busy !== null} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
              <Minus size={12} /> 차감 조정
            </button>
          </div>
          <p className="text-[10px] text-gray-400">
            이 달 지급 {pt(s.month.granted)} · 조정 {pt(s.month.adjusted)} · 라이브 밖 송출 차감 {pt(s.month.outsideLivePoints)}
            {s.meteredUntil && <> · {dt(s.meteredUntil)}까지 계량</>}
          </p>
        </div>

        )}
        {/* 셀러별 마진 */}
        <div className="bg-white rounded-lg border border-gray-100 p-3 space-y-2">
          <p className="text-xs font-bold text-gray-800">셀러별 마진 <span className="font-normal text-gray-400">비우면 기본 마진 {rates.marginPct}%</span></p>
          <div className="flex gap-2 items-center">
            <input type="number" step="any" min="0" value={margin} onChange={(e) => setMargin(e.target.value)} placeholder={`기본 ${rates.marginPct}`}
              className="w-28 text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-brand-300" />
            <span className="text-xs text-gray-500">%</span>
            <button onClick={() => saveMargin(margin)} disabled={busy !== null} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40">
              {busy === `margin:${s.sellerId}` ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 저장
            </button>
            {s.sellerMarginPct != null && (
              <button onClick={() => { setMargin(""); saveMargin(""); }} disabled={busy !== null} className="text-[11px] text-gray-500 underline">기본값 사용</button>
            )}
          </div>
          <p className="text-[10px] text-gray-400 leading-relaxed">
            지금 마진 기준 송출 1시간 ≈ {pt(Math.round(rates.inputPerHour * rates.usdKrw * (1 + s.marginPct / 100)))},
            시청자 1명·1시간 ≈ {pt(Math.round(rates.outputPerViewerHour * rates.usdKrw * (1 + s.marginPct / 100)))}. 바꾼 마진은 다음 계량 구간부터 적용됩니다.
          </p>
          {Object.keys(s.actualByService).length > 0 && (
            <p className="text-[10px] text-gray-500">AWS 확정 내역: {Object.entries(s.actualByService).map(([svc, v]) => `${svc} ${usd(v)}`).join(" · ")}</p>
          )}
        </div>
      </div>

      {/* 라이브별 */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-bold text-gray-600">이 달 자체 송출 라이브</p>
        {s.lives.length === 0 && <p className="text-xs text-gray-400 py-1">이 달에 만든 자체 송출 라이브가 없습니다.</p>}
        {s.lives.map((l) => (
          <div key={l.id} className="bg-white rounded-lg border border-gray-100 p-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-gray-800 truncate">{l.title} <span className={`ml-1 text-[10px] font-medium ${l.status === "LIVE" ? "text-red-500" : "text-gray-400"}`}>{l.status}</span></p>
              <p className="text-[10px] text-gray-400">{dt(l.startedAt)} ~ {dt(l.endedAt)} · 최고 동시 {l.usage?.peakConcurrent ?? l.peakViewerCount}명{l.vodUrl?.startsWith("http") ? " · 녹화 있음" : ""}</p>
            </div>
            {l.points ? (
              <div className="text-[11px] text-gray-600 flex flex-wrap gap-x-3">
                <span>송출 {formatHours(l.points.inputSeconds)}</span>
                <span>시청 {formatHours(l.points.deliveredSeconds)}</span>
                <span>원가 {krw(l.points.costUsd * rates.usdKrw)}</span>
                <span className="font-bold text-gray-900">차감 {pt(l.points.points)}</span>
              </div>
            ) : (
              <span className="text-[11px] text-gray-400">{l.startedAt ? "계량 대기" : "시작 전"}</span>
            )}
            {l.startedAt && (
              <button onClick={() => recollect(l.id)} disabled={busy !== null || !configured} title="라이브 구간(시작~종료) 참고 사용량 다시 읽기 — 포인트에는 영향 없음"
                className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-gray-200 hover:bg-gray-50 disabled:opacity-40">
                {busy === `live:${l.id}` ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} 참고 재집계
              </button>
            )}
          </div>
        ))}
      </div>

      {/* 원장 */}
      <div className="bg-white rounded-lg border border-gray-100 overflow-hidden">
        <p className="text-[11px] font-bold text-gray-600 px-3 pt-2.5 pb-1.5">포인트 내역 ({month})</p>
        {ledger === null && <div className="p-4 text-center"><Loader2 size={14} className="animate-spin inline text-gray-400" /></div>}
        {ledger?.length === 0 && <p className="text-xs text-gray-400 px-3 pb-3">내역이 없습니다.</p>}
        {ledger && ledger.length > 0 && (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-[11px]">
              <thead className="bg-gray-50 text-gray-500 sticky top-0">
                <tr><th className="text-left px-3 py-1.5 font-medium">일시</th><th className="text-left px-2 font-medium">구분</th><th className="text-left px-2 font-medium">내용</th><th className="text-right px-2 font-medium">포인트</th><th className="text-right px-3 font-medium">잔액</th></tr>
              </thead>
              <tbody>
                {ledger.map((r) => (
                  <tr key={r.id} className="border-t border-gray-50">
                    <td className="px-3 py-1.5 text-gray-500 whitespace-nowrap">{dt(r.type === "USAGE" ? r.periodStart : r.createdAt)}</td>
                    <td className="px-2"><span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${r.type === "GRANT" ? "bg-green-50 text-green-700" : r.type === "WAIVE" ? "bg-red-50 text-red-600" : r.type === "ADJUST" ? "bg-brand-50 text-brand-700" : "bg-gray-100 text-gray-600"}`}>{TYPE_LABEL[r.type] || r.type}</span></td>
                    <td className="px-2 text-gray-600">
                      {r.type === "USAGE"
                        ? <>{hm(r.periodStart)}~{hm(r.periodEnd)} · 송출 {formatHours(r.inputSeconds)} · 시청 {formatHours(r.deliveredSeconds)} · 원가 {krw(r.costUsd * (r.usdKrw ?? rates.usdKrw))} · 마진 {r.marginPct}%{r.liveTitle ? ` · ${r.liveTitle}` : " · 라이브 밖"}</>
                        : r.memo}
                    </td>
                    <td className={`px-2 text-right font-bold whitespace-nowrap ${r.amount > 0 ? "text-green-600" : "text-gray-800"}`}>{r.amount > 0 ? "+" : ""}{pt(r.amount)}</td>
                    <td className="px-3 text-right text-gray-500 whitespace-nowrap">{pt(r.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
