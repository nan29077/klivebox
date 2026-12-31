"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Plus, Share2 } from "lucide-react";
import SellerCouponStudio from "./SellerCouponStudio";

type Code = {
  id: string;
  code: string;
  name: string;
  isCoupon: boolean;
  discountRate: number;
  maxUses: number | null;
  usedCount: number;
  startAt: string | null;
  endAt: string | null;
  isActive: boolean;
};
type Data = {
  rates: { min: number; max: number; captainCommissionRate: number; discountRate?: number; selfDiscountRate?: number };
  codes: Code[];
  crewCount: number;
  summary: {
    pending: number;
    payable: number;
    clawback: number;
    net: number;
    settledTotal: number;
  };
  recent: {
    id: string;
    orderNumber: string;
    orderStatus: string;
    createdAt: string;
    baseAmount: number;
    rate: number;
    amount: number;
    status: string;
    settledAt: string | null;
  }[];
};
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const RS: Record<string, string> = {
  PENDING: "확정 대기",
  CONFIRMED: "확정",
  CANCELLED: "취소",
};

export default function SellerMallCodes({ ready }: { ready: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<{
    name: string;
    code: string;
    discountRate: string;
    isCoupon: boolean;
    maxUses: string;
    startAt: string;
    endAt: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/seller/mall/codes");
    const d = await r.json();
    r.ok ? setData(d) : setError(d.error || "불러오지 못했어요.");
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    if (!form) return;
    setBusy(true);
    setError("");
    const r = await fetch("/api/seller/mall/codes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        discountRate: Number(form.discountRate),
      }),
    });
    const d = await r.json();
    setBusy(false);
    if (!r.ok) return setError(d.error || "만들지 못했어요.");
    setForm(null);
    load();
  };
  const toggle = async (c: Code) => {
    const r = await fetch("/api/seller/mall/codes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, isActive: !c.isActive }),
    }).catch(() => null);
    if (!r?.ok) setError("바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    load();
  };
  const link = (code: string) => `${window.location.origin}/mall/j/${code}`;
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(link(code));
      setCopied(code);
      setTimeout(() => setCopied(""), 1600);
    } catch {}
  };
  const share = async (c: Code) => {
    const text = `${c.name} — K 브랜드몰에서 ${c.discountRate}% 할인받는 코드 ${c.code}`;
    if (navigator.share)
      await navigator
        .share({ title: "K 브랜드몰", text, url: link(c.code) })
        .catch(() => {});
    else copy(c.code);
  };

  if (!ready)
    return (
      <p className="rounded-xl bg-[#fff0f2] px-4 py-3 text-sm text-gray-800">
        폐쇄몰 준비 중이에요. 오픈하면 여기서 내 코드와 쿠폰을 만들 수 있어요.
      </p>
    );
  if (!data)
    return (
      <p className="py-10 text-center text-sm text-gray-500">
        {error || "불러오는 중…"}
      </p>
    );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="내 크루" value={`${data.crewCount}명`} />
        <Stat label="확정 대기 수익" value={won(data.summary.pending)} />
        <Stat label="정산 예정 수익" value={won(data.summary.net)} strong />
        <Stat label="누적 정산" value={won(data.summary.settledTotal)} />
      </div>
      <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">내 쿠폰·코드</h2>
          <button
            onClick={() =>
              setForm({
                name: "",
                code: "",
                discountRate: String(data.rates.max),
                isCoupon: false,
                maxUses: "",
                startAt: "",
                endAt: "",
              })
            }
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#0050c8] px-3 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            만들기
          </button>
        </div>
        <p className="mb-3 text-xs text-gray-600">
          내 코드로 들어오거나 나를 구독한 고객은 내 크루가 되고, 크루가 산 상품금액의{" "}
          <b>{data.rates.captainCommissionRate}%</b>가 내 수익이에요. 크루 할인율은{" "}
          <b>{data.rates.discountRate ?? data.rates.max}%</b>로 본사가 정하고 부담해요.
          선착순 인원을 비워 두면 무제한이에요.
        </p>
        {error && (
          <p className="mb-3 text-sm font-semibold text-[#c2185b]">{error}</p>
        )}
        {data.codes.length === 0 && (
          <p className="py-8 text-center text-sm text-gray-500">
            아직 만든 코드가 없어요.
          </p>
        )}
        <ul className="divide-y divide-gray-100">
          {data.codes.map((c) => (
            <li
              key={c.id}
              className={`flex flex-wrap items-center justify-between gap-3 py-3 ${c.isActive ? "" : "opacity-50"}`}
            >
              <div className="min-w-0">
                <p className="font-mono text-lg font-bold tracking-wider text-[#0050c8]">
                  {c.code}
                </p>
                <p className="text-xs text-gray-600">
                  {c.name} · {c.isCoupon ? "쿠폰" : "상시 코드"} ·{" "}
                  <b className="text-[#c2185b]">{c.discountRate}% 할인</b> ·
                  가입 {c.usedCount}
                  {c.maxUses ? `/${c.maxUses}명` : "명 (무제한)"}
                  {c.endAt
                    ? ` · ~${new Date(c.endAt).toLocaleDateString("ko-KR")}`
                    : ""}
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() => copy(c.code)}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-800"
                >
                  <Copy className="h-4 w-4" />
                  {copied === c.code ? "복사됨" : "링크"}
                </button>
                <button
                  onClick={() => share(c)}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-800"
                >
                  <Share2 className="h-4 w-4" />
                  공유
                </button>
                <button
                  onClick={() => toggle(c)}
                  className="h-9 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-800"
                >
                  {c.isActive ? "중지" : "재개"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5">
        <h2 className="mb-3 text-base font-bold text-gray-900">
          최근 크루 구매 수익
        </h2>
        {data.recent.length === 0 && (
          <p className="py-6 text-center text-sm text-gray-500">
            아직 수익이 없어요.
          </p>
        )}
        <ul className="divide-y divide-gray-100 text-sm">
          {data.recent.map((r) => (
            <li key={r.id} className="flex items-center justify-between py-2.5">
              <div>
                <p className="text-gray-900">{r.orderNumber}</p>
                <p className="text-xs text-gray-500">
                  {new Date(r.createdAt).toLocaleDateString("ko-KR")} · 상품금액{" "}
                  {won(r.baseAmount)} × {r.rate}%
                </p>
              </div>
              <div className="text-right">
                <p
                  className={`font-bold ${r.status === "CANCELLED" ? "text-gray-400 line-through" : "text-gray-900"}`}
                >
                  {won(r.amount)}
                </p>
                <p className="text-xs text-gray-500">
                  {r.settledAt ? "정산 완료" : RS[r.status]}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <SellerCouponStudio codes={data.codes} discountRate={data.rates.discountRate ?? data.rates.max} />

      {form && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 sm:rounded-2xl">
            <h3 className="text-base font-bold text-gray-900">
              쿠폰·코드 만들기
            </h3>
            <div className="mt-4 flex gap-2">
              {[false, true].map((v) => (
                <button
                  key={String(v)}
                  onClick={() => setForm({ ...form, isCoupon: v })}
                  className={`flex-1 rounded-xl border px-3 py-2.5 text-sm ${form.isCoupon === v ? "border-[#0050c8] bg-[#eff5ff] font-bold text-[#0050c8]" : "border-gray-200 text-gray-700"}`}
                >
                  {v ? "기간·수량 쿠폰" : "상시 코드"}
                </button>
              ))}
            </div>
            <div className="mt-3 space-y-3">
              <L label="이름">
                <input
                  className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="예: 11월 구독자 쿠폰"
                />
              </L>
              <L label="코드 (비우면 자동)">
                <input
                  className="h-10 w-full rounded-lg border border-gray-300 px-3 font-mono text-sm uppercase"
                  value={form.code}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      code: e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9_-]/g, ""),
                    })
                  }
                  placeholder="예: MYSHOP10"
                  maxLength={20}
                />
              </L>
              <div className="rounded-lg bg-[#eff5ff] px-3 py-2.5 text-xs text-gray-700">
                이 코드로 가입한 고객 할인 <b className="text-[#0050c8]">{data.rates.discountRate ?? data.rates.max}%</b> · 내 적립{" "}
                <b className="text-[#0050c8]">{data.rates.captainCommissionRate}%</b>
                <span className="block text-gray-500">할인율·적립률은 본사(최고관리자)가 정해요.</span>
              </div>
              <L label="선착순 인원">
                <input
                  className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm"
                  inputMode="numeric"
                  value={form.maxUses}
                  placeholder="비워 두면 무제한"
                  onChange={(e) =>
                    setForm({
                      ...form,
                      maxUses: e.target.value.replace(/[^0-9]/g, ""),
                    })
                  }
                />
                <span className="mt-1 block text-[11px] text-gray-500">
                  비워 두면 인원 제한 없이 무제한으로 가입할 수 있어요.
                </span>
              </L>
              {form.isCoupon && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <L label="시작">
                      <input
                        type="date"
                        className="h-10 w-full rounded-lg border border-gray-300 px-2 text-sm"
                        value={form.startAt}
                        onChange={(e) =>
                          setForm({ ...form, startAt: e.target.value })
                        }
                      />
                    </L>
                    <L label="종료">
                      <input
                        type="date"
                        className="h-10 w-full rounded-lg border border-gray-300 px-2 text-sm"
                        value={form.endAt}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            endAt: e.target.value
                              ? `${e.target.value}T23:59:59`
                              : "",
                          })
                        }
                      />
                    </L>
                  </div>
                </>
              )}
            </div>
            <p className="mt-3 text-xs text-gray-500">
              이 코드로 가입한 고객은 내 크루가 돼요. 할인율·적립률이 바뀌면
              다음 주문부터 새 비율이 적용돼요.
            </p>
            {error && (
              <p className="mt-2 text-sm font-semibold text-[#c2185b]">
                {error}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                onClick={() => setForm(null)}
                className="h-11 rounded-xl border border-gray-300 text-sm font-semibold text-gray-800"
              >
                닫기
              </button>
              <button
                onClick={create}
                disabled={busy}
                className="h-11 rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:opacity-50"
              >
                만들기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-600">{label}</p>
      <p
        className={`mt-1 text-lg font-bold ${strong ? "text-[#0050c8]" : "text-gray-900"}`}
      >
        {value}
      </p>
    </div>
  );
}
function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-gray-700">
        {label}
      </span>
      {children}
    </label>
  );
}
