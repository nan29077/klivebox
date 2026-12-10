"use client";
// 셀러 몰 적립금 출금 (2026-11-25) — 셀러 대시보드 '적립·정산'
// 크루가 산 금액의 적립금 중 구매 확정된 금액을 출금 신청한다 → 최고관리자 승인 → 지급.
import { useCallback, useEffect, useState } from "react";
import { MALL_NAME } from "@/lib/accountLabels";
import { calcPayoutBreakdown } from "@/lib/payout";

type Balance = { pending: number; earned: number; legacyPaid: number; reserved: number; paid: number; raw: number; withdrawable: number; deficit: number };
type Req = {
  id: string; amount: number; actualPayoutAmount: number; commissionAmount: number; withholdingTaxAmount: number;
  status: "REQUESTED" | "APPROVED" | "PAID" | "REJECTED"; bankName: string | null; accountNumber: string | null; note: string | null; requestedAt: string; processedAt: string | null;
};
type Data = { ready: boolean; demo?: boolean; isBusiness: boolean; feeRate: number; balance: Balance; requests: Req[] };

const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const day = (s: string) => new Date(s).toLocaleDateString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const STATUS: Record<Req["status"], { label: string; cls: string }> = {
  REQUESTED: { label: "신청됨", cls: "bg-amber-50 text-amber-700" },
  APPROVED: { label: "승인됨", cls: "bg-sky-50 text-sky-700" },
  PAID: { label: "지급 완료", cls: "bg-emerald-50 text-emerald-700" },
  REJECTED: { label: "반려", cls: "bg-rose-50 text-rose-700" },
};
const input = "h-10 w-full rounded-lg border border-gray-200 px-3 text-sm outline-none focus:border-gray-400";

export default function SellerMallPayout({ title = MALL_NAME }: { title?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ amount: "", bankName: "", accountNumber: "", accountHolder: "", bizNumber: "", companyName: "", residentNo: "", agreed: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seller/mall/payouts", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-rose-600">{error}</p>;
  if (!data) return <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-gray-500">불러오는 중…</p>;
  const b = data.balance;
  const amount = Math.floor(Number(f.amount.replace(/[^0-9]/g, "")) || 0);
  const br = amount > 0 ? calcPayoutBreakdown(amount, data.feeRate, data.isBusiness) : null;
  const submit = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/seller/mall/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount, bankName: f.bankName, accountNumber: f.accountNumber, accountHolder: f.accountHolder, bizNumber: f.bizNumber, companyName: f.companyName, residentNo: data.isBusiness ? undefined : f.residentNo, agreedDisclaimer: f.agreed }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "신청하지 못했어요.");
      setOpen(false);
      setF({ ...f, amount: "", residentNo: "", agreed: false });
      setMsg("출금 신청을 보냈어요. 최고관리자 승인 후 계좌로 지급돼요.");
      load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5" data-testid="seller-mall-payout">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">{title} 적립금 출금</h2>
          <p className="mt-0.5 text-xs text-gray-600">내 쿠폰·코드로 들어온 회원이 산 금액의 적립금이에요. 구매 확정된 금액부터 출금할 수 있어요.</p>
        </div>
        <button
          type="button"
          disabled={!data.ready || b.withdrawable <= 0}
          onClick={() => { setOpen((v) => !v); setMsg(""); setF((x) => ({ ...x, amount: String(b.withdrawable) })); }}
          className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-4 text-sm font-bold text-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="mall-payout-open"
        >
          출금 신청
        </button>
      </div>
      {data.demo && <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">미리보기 예시 숫자예요.</p>}
      {!data.ready && !data.demo && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">출금 기능을 준비 중이에요. 적립 금액은 그대로 쌓이고 있어요.</p>}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["출금 가능", b.withdrawable, "text-gray-900"],
          ["적립 예정", b.pending, "text-gray-700"],
          ["출금 진행 중", b.reserved, "text-gray-700"],
          ["지급 완료", b.paid + b.legacyPaid, "text-gray-700"],
        ].map(([label, v, cls]) => (
          <div key={label as string} className="rounded-xl bg-gray-50 px-3 py-3">
            <p className="text-[11px] text-gray-500">{label}</p>
            <p className={`mt-0.5 text-base font-extrabold ${cls}`}>{won(v as number)}</p>
          </div>
        ))}
      </div>
      {b.deficit > 0 && (
        <p className="mt-2 text-xs text-rose-600">지급 뒤 반품·취소된 적립금 {won(b.deficit)}은 다음 적립에서 먼저 차감돼요.</p>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
        적립 예정은 구매 확정(배송 완료 7일 뒤 자동) 후 출금 가능으로 바뀌어요. 출금 시 수수료 {data.feeRate}%{data.isBusiness ? "" : "와 개인 원천징수 3.3%"}를 빼고 지급돼요.
      </p>
      {open && (
        <div className="mt-4 space-y-3 rounded-xl border border-gray-200 p-4">
          <label className="block text-xs font-semibold text-gray-700">
            출금 금액 (최대 {won(b.withdrawable)})
            <input className={input + " mt-1"} inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^0-9]/g, "") })} data-testid="mall-payout-amount" />
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            <input className={input} placeholder="은행" value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} />
            <input className={input} placeholder="계좌번호" inputMode="numeric" value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value })} />
            <input className={input} placeholder="예금주" value={f.accountHolder} onChange={(e) => setF({ ...f, accountHolder: e.target.value })} />
          </div>
          {data.isBusiness ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={input} placeholder="사업자등록번호" value={f.bizNumber} onChange={(e) => setF({ ...f, bizNumber: e.target.value })} />
              <input className={input} placeholder="상호" value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} />
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-gray-700">
                주민등록번호 (원천징수 신고용)
                <input
                  className={input + " mt-1"}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="000000-0000000"
                  value={f.residentNo}
                  onChange={(e) => {
                    const d = e.target.value.replace(/[^0-9]/g, "").slice(0, 13);
                    setF({ ...f, residentNo: d.length > 6 ? d.slice(0, 6) + "-" + d.slice(6) : d });
                  }}
                  data-testid="mall-payout-resident"
                />
                <span className="mt-1 block text-[11px] font-normal text-gray-500">암호화해 보관하고, 본사 화면에는 뒷자리를 가린 번호만 보여요.</span>
              </label>
              <label className="flex items-start gap-2 text-xs text-gray-700">
                <input type="checkbox" className="mt-0.5" checked={f.agreed} onChange={(e) => setF({ ...f, agreed: e.target.checked })} />
                개인 셀러는 사업소득 원천징수 3.3%를 빼고 지급되는 것에 동의해요.
              </label>
            </div>
          )}
          {br && (
            <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">
              신청 {won(amount)} − 수수료 {won(br.commissionAmount)}{br.withholdingTaxAmount ? ` − 원천징수 ${won(br.withholdingTaxAmount)}` : ""} = <b>실지급 {won(br.actualPayoutAmount)}</b>
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={submit} disabled={busy || amount < 1 || amount > b.withdrawable || (!data.isBusiness && f.residentNo.replace(/[^0-9]/g, "").length !== 13)} className="h-10 flex-1 rounded-xl bg-gray-900 text-sm font-bold text-white disabled:opacity-50" data-testid="mall-payout-submit">
              {busy ? "신청 중…" : "출금 신청하기"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-xl border border-gray-200 px-4 text-sm text-gray-700">닫기</button>
          </div>
        </div>
      )}
      {msg && <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-800" role="status">{msg}</p>}
      {data.requests.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-xs text-gray-500"><tr className="border-b border-gray-100"><th className="py-2 text-left font-medium">신청일</th><th className="text-right font-medium">신청</th><th className="text-right font-medium">실지급</th><th className="text-left font-medium pl-3">계좌</th><th className="text-left font-medium">상태</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {data.requests.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 text-gray-700">{day(r.requestedAt)}</td>
                  <td className="text-right">{won(r.amount)}</td>
                  <td className="text-right font-semibold">{won(r.actualPayoutAmount)}</td>
                  <td className="pl-3 text-xs text-gray-600">{r.bankName} {r.accountNumber}</td>
                  <td>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[r.status]?.cls ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span>
                    {r.status === "REJECTED" && r.note && <span className="block text-[11px] text-rose-600">사유: {r.note}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
