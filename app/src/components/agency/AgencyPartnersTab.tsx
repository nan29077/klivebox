"use client";
// 에이전시 › 파트너 지정 (2026-12-08, K 라이브 박스)
//  - 에이전시 1곳이 여러 파트너에 소속될 수 있다. 파트너에게 받은 '파트너 코드'를 넣으면 그 파트너가 승인한 뒤 소속이 돼요.
//  - 파트너마다 '그 파트너 소속 셀러 가입 코드'가 따로 나온다 → 그 코드로 가입한 셀러는 우리 + 그 파트너 소속.
//  - 기본 코드(에이전시 코드)는 독립 활동용 — 그 코드로 가입한 셀러 판매분은 본사 에이전시 수수료.
import { useCallback, useEffect, useState } from "react";
import { Copy, Link2 } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";

type Row = {
  linkId: string;
  middleAdminId: string;
  partnerName: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "PAUSED";
  rate: number;
  joinCode: string | null;
  isHome: boolean;
  requestedAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
};
type Data = { ready: boolean; defaultCode: string; partners: Row[] };

const card = "rounded-xl border border-gray-100 bg-white";
const input = "h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-[15px] outline-none focus:border-[#0050c8] sm:h-10 sm:text-sm";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50";
const SOFT = "bg-[#e8f1ff] text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff]";
const PRIMARY = "bg-[#0050c8] text-white hover:bg-[#0046b0]";
const STATUS: Record<Row["status"], { t: string; c: string }> = {
  PENDING: { t: "파트너 승인 대기", c: "bg-amber-50 text-amber-700" },
  APPROVED: { t: "소속 중", c: "bg-emerald-50 text-emerald-700" },
  PAUSED: { t: "파트너가 쉬게 함", c: "bg-gray-100 text-gray-500" },
  REJECTED: { t: "반려", c: "bg-rose-50 text-rose-700" },
};

async function call(method: string, body?: unknown) {
  const r = await fetch("/api/agency/partners", body ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "처리하지 못했어요.");
  return j;
}

export default function AgencyPartnersTab({ reload }: { reload: () => void }) {
  const { appAlert, appConfirm } = useAppDialog();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setD(await call("GET"));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      await appAlert("복사했어요.");
    } catch {
      await appAlert(text);
    }
  };
  if (err) return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!d) return <p className="text-sm text-gray-500">불러오는 중…</p>;
  const hasHome = d.partners.some((p) => p.isHome && p.status === "APPROVED");
  return (
    <section className="space-y-4" data-testid="agency-partners">
      <div>
        <h1 className="text-lg font-bold text-gray-900 sm:text-xl">파트너 지정</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-600">
          파트너에게 받은 파트너 코드를 넣으면 그 파트너에 소속을 요청해요. 파트너가 승인하면 소속이 되고, <b>그 파트너 소속 셀러 가입 코드</b>가 따로 나와요. 여러 파트너에 소속될 수 있어요.
        </p>
        <ul className="mt-2 space-y-1 text-[12px] text-gray-500">
          <li>· 파트너 소속 셀러 가입 코드로 가입한 셀러 = 우리 + 그 파트너 소속. 그 셀러 판매분 수수료는 파트너가 정한 %로 소속 파트너 정산 몫에서 받아요.</li>
          <li>· 기본 코드 <b className="font-mono text-gray-700">{d.defaultCode}</b> 로 가입한 셀러 = {hasHome ? "우리를 직접 등록해 준 파트너 소속" : "독립 활동(파트너 없음)"} — {hasHome ? "그 파트너의 소속 파트너 정산 몫에서" : "본사 에이전시 수수료(기본 2%)를"} 받아요.</li>
          <li>· 파트너 소속 셀러 판매분에는 본사 에이전시 수수료(2%)가 붙지 않아요(두 번 받지 않게).</li>
        </ul>
      </div>

      {!d.ready && <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800">아직 준비 중이에요(서버 DB 작업 전). 준비되면 바로 쓸 수 있어요.</p>}

      <form
        className={`${card} flex flex-col gap-2 p-4 sm:flex-row sm:items-end`}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !code.trim()) return;
          setBusy(true);
          try {
            const j = await call("POST", { partnerCode: code });
            setD((cur) => (cur ? { ...cur, partners: j.partners } : cur));
            setCode("");
            await appAlert(`${j.partnerName} 파트너에 소속을 요청했어요. 파트너가 승인하면 소속 셀러 가입 코드가 나와요.`);
            reload();
          } catch (x) {
            await appAlert((x as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="flex-1 text-sm font-semibold text-gray-700">
          파트너 코드
          <input className={`${input} mt-1 font-mono uppercase`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="파트너에게 받은 코드" data-testid="agency-partner-code" />
        </label>
        <button className={`${btn} ${PRIMARY}`} data-strong="" disabled={busy || !d.ready || !code.trim()} data-testid="agency-partner-request">
          <Link2 className="h-4 w-4" /> 소속 요청
        </button>
      </form>

      <div className={`${card} p-4`}>
        <p className="text-sm font-bold text-gray-900">소속 파트너 {d.partners.filter((p) => p.status === "APPROVED" || p.status === "PAUSED").length}곳</p>
        {d.partners.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-500">아직 소속된 파트너가 없어요. 지금은 독립 활동 중이에요.</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-100">
            {d.partners.map((p) => {
              const link = p.joinCode ? `${origin}/auth/register?for=business&role=SELLER&agency=${p.joinCode}` : "";
              return (
                <li key={p.linkId} className="py-3" data-testid="agency-partner-row">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">
                        {p.partnerName} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS[p.status].c}`}>{STATUS[p.status].t}</span>
                        {p.isHome && <span className="ml-1 rounded-full bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-500 ring-1 ring-inset ring-gray-200">우리를 등록한 파트너</span>}
                      </p>
                      {p.status === "APPROVED" || p.status === "PAUSED" ? (
                        <p className="mt-0.5 text-[12px] text-gray-500">
                          소속 셀러 가입 코드 <b className="font-mono text-gray-800">{p.joinCode ?? "-"}</b> · 수수료 판매가의 <b className="text-[#0050c8]">{p.rate}%</b>(소속 파트너 정산 몫에서)
                        </p>
                      ) : p.status === "REJECTED" ? (
                        <p className="mt-0.5 text-[12px] text-rose-600">반려 사유: {p.rejectReason ?? "-"}</p>
                      ) : (
                        <p className="mt-0.5 text-[12px] text-gray-500">요청일 {new Date(p.requestedAt).toLocaleDateString("ko-KR")} · 파트너가 수수료를 정해 승인해요.</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {p.joinCode && p.status === "APPROVED" && (
                        <>
                          <button className={`${btn} ${SOFT} py-1.5`} onClick={() => copy(p.joinCode!)}><Copy className="h-3.5 w-3.5" /> 코드</button>
                          <button className={`${btn} ${SOFT} py-1.5`} onClick={() => copy(link)}><Copy className="h-3.5 w-3.5" /> 가입 링크</button>
                        </>
                      )}
                      {(p.status === "PENDING" || p.status === "REJECTED") && (
                        <button
                          className={`${btn} border border-gray-300 py-1.5 text-gray-600`}
                          disabled={busy}
                          onClick={async () => {
                            if (!(await appConfirm({ title: "요청 취소", message: `${p.partnerName} 파트너 소속 요청을 취소할까요?`, confirmText: "취소하기" }))) return;
                            setBusy(true);
                            try {
                              const j = await call("DELETE", { linkId: p.linkId });
                              setD((cur) => (cur ? { ...cur, partners: j.partners } : cur));
                            } catch (x) {
                              await appAlert((x as Error).message);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          요청 취소
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
