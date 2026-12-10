"use client";
// 폐쇄몰 관리 공용 UI 조각
import { useCallback, useEffect, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";

export async function api<T = any>(resource: string, init?: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> }): Promise<T> {
  const q = init?.query ? "?" + new URLSearchParams(Object.entries(init.query).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString() : "";
  const r = await fetch(`/api/admin/mall/${resource}${q}`, {
    method: init?.method ?? "GET",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = d.error || "요청에 실패했어요.";
    // 라이브 특가 검사에 걸리면 팝업으로 알린다(2026-11-22)
    if (d.livePriceBlocked || /라이브 특가/.test(msg)) notifyLivePriceBlocked(msg);
    throw new Error(msg);
  }
  return d as T;
}

/** 라이브 특가 차단 팝업 띄우기 */
export function notifyLivePriceBlocked(message: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("mall-live-price-blocked", { detail: message }));
}

/** 라이브 특가 차단 팝업(폐쇄몰 관리 화면 맨 위에 한 번 둔다) */
export function LivePriceBlockedDialog() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setMsg(String((e as CustomEvent).detail || ""));
    window.addEventListener("mall-live-price-blocked", on);
    return () => window.removeEventListener("mall-live-price-blocked", on);
  }, []);
  if (!msg) return null;
  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/45 p-4" role="alertdialog" aria-modal="true" aria-labelledby="lp-title">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <p id="lp-title" className="text-base font-bold text-gray-900">저장할 수 없어요 · 라이브 특가 확인</p>
        <p className="mt-1 text-xs text-gray-500">가격 순서는 라이브 특가 &lt; 폐쇄몰가 &lt; 외부 판매가여야 해요.</p>
        <div className="mt-3 max-h-60 space-y-2 overflow-y-auto rounded-xl bg-[#fff0f2] p-3 text-[13px] leading-relaxed text-[#c2185b]">
          {msg.split("\n").filter(Boolean).map((l, i) => <p key={i}>{l}</p>)}
        </div>
        <div className="mt-4 flex justify-end">
          <button onClick={() => setMsg(null)} className="rounded-xl bg-gray-900 px-5 py-2 text-sm font-semibold text-white">확인</button>
        </div>
      </div>
    </div>
  );
}

export function useResource<T = any>(resource: string, query?: Record<string, string | number | undefined>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(query ?? {});
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<T>(resource, { query: JSON.parse(key) }));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [resource, key]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, loading, reload };
}

export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export const dt = (s?: string | Date | null) => (s ? new Date(s).toLocaleString("ko-KR", { year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-");

export function Card({ title, actions, children }: { title?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5">
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h3 className="text-base font-bold text-gray-900">{title}</h3>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Btn({ children, variant = "primary", className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const v = variant === "primary" ? "bg-[#0050c8] text-white" : variant === "danger" ? "border border-[#f3b4bf] text-[#c2185b] bg-white" : "border border-gray-300 bg-white text-gray-800";
  return (
    <button {...rest} className={`inline-flex h-9 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold disabled:opacity-50 ${v} ${className}`}>
      {children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-gray-500">{hint}</span>}
    </label>
  );
}

export const inputCls = "h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-[#0050c8]";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-gray-500" aria-label="닫기"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Badge({ children, tone = "gray" }: { children: React.ReactNode; tone?: "gray" | "blue" | "pink" | "dark" }) {
  const t = tone === "blue" ? "bg-[#eff5ff] text-[#0050c8]" : tone === "pink" ? "bg-[#fff0f2] text-[#c2185b]" : tone === "dark" ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700";
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${t}`}>{children}</span>;
}

export function ImageInput({ value, onChange, label = "이미지" }: { value: string; onChange: (url: string) => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const upload = async (f: File) => {
    setBusy(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("files", f);
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok || !d.urls?.[0]) throw new Error(d.error || "업로드 실패");
      onChange(d.urls[0]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <span className="mb-1 block text-xs font-semibold text-gray-700">{label}</span>
      <div className="flex items-center gap-2">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value && <img src={value} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <input className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} placeholder="이미지 주소 또는 파일 올리기" />
          <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0050c8]">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} 파일 올리기
            <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
          {err && <span className="ml-2 text-xs text-[#c2185b]">{err}</span>}
        </div>
      </div>
    </div>
  );
}

export function Pager({ page, total, take, onPage }: { page: number; total: number; take: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / take));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-center gap-2 text-sm">
      <Btn variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>이전</Btn>
      <span className="text-gray-700">{page} / {pages}</span>
      <Btn variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>다음</Btn>
    </div>
  );
}

export function ErrorNote({ error }: { error: string }) {
  if (!error) return null;
  return <p className="rounded-xl bg-[#fff0f2] px-4 py-3 text-sm font-medium text-[#c2185b]">{error}</p>;
}
