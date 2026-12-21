"use client";
// 셀러 고르기 (2026-11-28, K 라이브 박스) — 구매 회원 가입 단계·메인 셀러 바꾸기에서 같이 쓴다.
//  - 모바일: 맨 위 고정 검색창 + 필터 칩(전체/라이브 중/카테고리), 한 줄 카드, 아래로 내리면 더 불러오기, 맨 아래 고정 버튼
//  - PC: 카드 격자(4~5열) + 오른쪽 '선택한 셀러' 영역
//  - 셀러 1명만 고른다. 미리보기는 아래에서 올라오는 창(PC는 가운데 창)
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Radio, Search, Users, X } from "lucide-react";
import { liveRoomPath } from "@/lib/live/share";
import SafeImage from "@/components/shared/SafeImage";
import { pickSellerAvatar } from "@/lib/defaults";

export type PickSeller = { id: string; slug: string; shopName: string; intro: string | null; category: string | null; image: string | null; isLive: boolean; liveCode: string | null; subscribers: number };
type Resp = { total: number; liveCount: number; categories: string[]; items: PickSeller[]; nextOffset: number | null; selected: PickSeller | null; error?: string };

export default function SellerPicker({
  title,
  subtitle,
  initialRef,
  currentSellerId,
  confirmLabel,
  busy,
  onConfirm,
  notice,
  layout = "standalone",
}: {
  title: string;
  subtitle?: React.ReactNode;
  initialRef?: string | null;
  currentSellerId?: string | null;
  confirmLabel: (s: PickSeller | null) => string;
  busy?: boolean;
  onConfirm: (s: PickSeller) => void;
  notice?: React.ReactNode;
  /** standalone: 머리줄·아래 메뉴 없는 화면(/welcome) · site: K 라이브 박스 머리줄(56px)·모바일 아래 메뉴(56px)가 있는 화면 · mall: 몰 화면(고정하지 않음) */
  layout?: "standalone" | "site" | "mall";
}) {
  const stickyCls = layout === "site" ? "sticky top-14" : layout === "mall" ? "relative" : "sticky top-0";
  const bottomCls = layout === "site" ? "bottom-[calc(56px+env(safe-area-inset-bottom))] z-[61] pb-3" : "bottom-0 z-30 pb-[calc(env(safe-area-inset-bottom)+12px)]";
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("");
  const [liveOnly, setLiveOnly] = useState(false);
  const [items, setItems] = useState<PickSeller[]>([]);
  const [meta, setMeta] = useState<{ total: number; liveCount: number; categories: string[]; nextOffset: number | null }>({ total: 0, liveCount: 0, categories: [], nextOffset: null });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [picked, setPicked] = useState<PickSeller | null>(null);
  const [preview, setPreview] = useState<PickSeller | null>(null);
  const reqId = useRef(0);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const fetchPage = useCallback(
    async (offset: number, replace: boolean) => {
      const id = ++reqId.current;
      setLoading(true);
      try {
        const p = new URLSearchParams({ offset: String(offset), take: "30" });
        if (q.trim()) p.set("q", q.trim());
        if (cat) p.set("category", cat);
        if (liveOnly) p.set("live", "1");
        if (replace && offset === 0 && initialRef && !picked) p.set("ref", initialRef);
        const r = await fetch(`/api/sellers/pickable?${p}`, { cache: "no-store" });
        const j: Resp = await r.json();
        if (id !== reqId.current) return;
        if (!r.ok) throw new Error(j.error || "셀러 목록을 불러오지 못했어요.");
        setItems((prev) => (replace ? j.items : [...prev, ...j.items.filter((x) => !prev.some((y) => y.id === x.id))]));
        setMeta({ total: j.total, liveCount: j.liveCount, categories: j.categories, nextOffset: j.nextOffset });
        if (j.selected && !picked) setPicked(j.selected);
        setErr("");
      } catch (e) {
        if (id === reqId.current) setErr((e as Error).message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, cat, liveOnly, initialRef],
  );

  useEffect(() => {
    const t = setTimeout(() => fetchPage(0, true), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [fetchPage, q]);

  // 아래로 내리면 다음 목록
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((ents) => {
      if (ents.some((e) => e.isIntersecting) && meta.nextOffset != null && !loading) fetchPage(meta.nextOffset, false);
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [meta.nextOffset, loading, fetchPage]);

  const isCurrent = (s: PickSeller | null) => !!s && !!currentSellerId && s.id === currentSellerId;

  return (
    <div className={`mx-auto w-full max-w-6xl ${layout === "site" ? "pb-44" : "pb-28"} lg:pb-10`} data-testid="seller-picker">
      {/* 머리말 + 고정 검색 */}
      <div className={`${stickyCls} z-20 -mx-4 bg-white/95 px-4 pb-3 pt-4 backdrop-blur lg:mx-0 lg:rounded-2xl lg:px-0 lg:pt-6`}>
        <h1 className="text-[20px] font-bold tracking-[-0.02em] text-gray-900 lg:text-2xl">{title}</h1>
        {subtitle && <div className="mt-1 text-[13px] leading-relaxed text-gray-500">{subtitle}</div>}
        {notice}
        <div className="mt-3 flex h-12 items-center gap-2 rounded-2xl border border-gray-200 bg-gray-50 px-3.5 focus-within:border-brand-400 focus-within:bg-white">
          <Search className="h-5 w-5 shrink-0 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="셀러 이름·샵 이름으로 찾기" className="h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-gray-400" data-testid="seller-picker-search" enterKeyHint="search" />
          {q && <button onClick={() => setQ("")} aria-label="지우기" className="rounded-full p-1 text-gray-400"><X className="h-4 w-4" /></button>}
        </div>
        <div className="-mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 pb-0.5 scrollbar-hide lg:mx-0 lg:px-0">
          <Chip on={!liveOnly && !cat} onClick={() => { setLiveOnly(false); setCat(""); }}>전체</Chip>
          <Chip on={liveOnly} onClick={() => setLiveOnly((v) => !v)}>
            <Radio className="h-3.5 w-3.5" /> 라이브 중{meta.liveCount ? ` ${meta.liveCount}` : ""}
          </Chip>
          {meta.categories.map((c) => (
            <Chip key={c} on={cat === c} onClick={() => setCat(cat === c ? "" : c)}>{c}</Chip>
          ))}
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[1fr_280px] lg:gap-6">
        <div>
          {err && <p className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>}
          {!loading && !err && items.length === 0 && (
            <p className="mt-6 rounded-2xl border border-dashed border-gray-200 py-12 text-center text-sm text-gray-400">{q || cat || liveOnly ? "조건에 맞는 셀러가 없어요." : "아직 활동 중인 셀러가 없어요."}</p>
          )}
          {/* 모바일: 한 줄 카드 / PC: 격자 */}
          <ul className="mt-2 divide-y divide-gray-100 lg:mt-3 lg:grid lg:grid-cols-3 lg:gap-3 lg:divide-y-0 xl:grid-cols-4" role="radiogroup" aria-label="셀러 선택">
            {items.map((s) => {
              const on = picked?.id === s.id;
              return (
                <li key={s.id}>
                  <div
                    role="radio"
                    aria-checked={on}
                    tabIndex={0}
                    onClick={() => setPicked(s)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setPicked(s))}
                    className={`flex min-h-[76px] cursor-pointer items-center gap-3 py-3 outline-none transition lg:h-full lg:flex-col lg:items-stretch lg:rounded-2xl lg:border lg:bg-white lg:p-4 lg:text-center ${on ? "lg:border-brand-500 lg:bg-brand-50/60 lg:ring-2 lg:ring-brand-200" : "lg:border-gray-200 lg:hover:border-gray-300"}`}
                    data-testid="seller-picker-item"
                  >
                    <div className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-full bg-gray-100 lg:mx-auto lg:h-20 lg:w-20 ${s.isLive ? "ring-2 ring-rose-500 ring-offset-2" : on ? "ring-2 ring-brand-400 ring-offset-2" : ""}`}>
                      <SafeImage src={s.image} placeholder={pickSellerAvatar(s.id)} alt={s.shopName} width={80} height={80} className="h-full w-full object-cover" fallbackText={s.shopName.charAt(0)} />
                    </div>
                    <div className="min-w-0 flex-1 lg:mt-2">
                      <p className="flex items-center gap-1.5 truncate text-[15px] font-bold text-gray-900 lg:justify-center">
                        <span className="truncate">{s.shopName}</span>
                        {s.isLive && <span className="shrink-0 rounded bg-rose-500 px-1.5 py-[1px] text-[10px] font-bold text-white">LIVE</span>}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-gray-500">{s.intro || s.category || "라이브 셀러"}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-400 lg:justify-center"><Users className="h-3 w-3" /> 구독자 {s.subscribers.toLocaleString("ko-KR")}명{isCurrent(s) ? " · 지금 구독 중" : ""}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5 lg:mt-2 lg:flex-row lg:justify-center">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setPreview(s); }} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-500 ring-1 ring-gray-200 hover:bg-gray-50">미리보기</button>
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full border-2 lg:hidden ${on ? "border-brand-500 bg-brand-500 text-white" : "border-gray-300"}`}>{on && <Check className="h-4 w-4" />}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <div ref={sentinel} />
          {loading && <p className="py-6 text-center text-sm text-gray-400">불러오는 중…</p>}
        </div>

        {/* PC: 선택한 셀러 */}
        <aside className="hidden lg:block">
          <div className="sticky top-40 rounded-2xl border border-gray-200 bg-white p-5">
            <p className="text-xs font-semibold text-gray-500">선택한 셀러</p>
            {picked ? (
              <div className="mt-3 text-center">
                <div className="mx-auto h-20 w-20 overflow-hidden rounded-full bg-gray-100">
                  <SafeImage src={picked.image} placeholder={pickSellerAvatar(picked.id)} alt={picked.shopName} width={80} height={80} className="h-full w-full object-cover" fallbackText={picked.shopName.charAt(0)} />
                </div>
                <p className="mt-2 font-bold text-gray-900">{picked.shopName}</p>
                <p className="text-xs text-gray-500">구독자 {picked.subscribers.toLocaleString("ko-KR")}명</p>
              </div>
            ) : (
              <p className="mt-3 rounded-xl bg-gray-50 py-8 text-center text-sm text-gray-400">왼쪽에서 셀러를 골라 주세요</p>
            )}
            <button disabled={!picked || busy || isCurrent(picked)} onClick={() => picked && onConfirm(picked)} className="mt-4 w-full rounded-xl bg-gray-900 py-3 text-sm font-semibold text-white disabled:opacity-40" data-strong data-testid="seller-picker-confirm-pc">
              {busy ? "처리 중…" : confirmLabel(picked)}
            </button>
          </div>
        </aside>
      </div>

      {/* 모바일: 아래 고정 버튼 */}
      <div className={`fixed inset-x-0 ${bottomCls} border-t border-gray-100 bg-white/95 px-4 pt-3 backdrop-blur lg:hidden`}>
        <button disabled={!picked || busy || isCurrent(picked)} onClick={() => picked && onConfirm(picked)} className="h-[52px] w-full rounded-2xl bg-gray-900 text-[15px] font-bold text-white disabled:bg-gray-300" data-strong data-testid="seller-picker-confirm">
          {busy ? "처리 중…" : confirmLabel(picked)}
        </button>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" onClick={() => setPreview(null)}>
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative w-full rounded-t-3xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] sm:max-w-sm sm:rounded-3xl" onClick={(e) => e.stopPropagation()} data-testid="seller-picker-preview">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-gray-200 sm:hidden" />
            <div className="flex items-center gap-3">
              <div className="h-16 w-16 overflow-hidden rounded-full bg-gray-100">
                <SafeImage src={preview.image} placeholder={pickSellerAvatar(preview.id)} alt={preview.shopName} width={64} height={64} className="h-full w-full object-cover" fallbackText={preview.shopName.charAt(0)} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-lg font-bold text-gray-900">{preview.shopName}</p>
                <p className="text-xs text-gray-500">구독자 {preview.subscribers.toLocaleString("ko-KR")}명{preview.category ? ` · ${preview.category}` : ""}</p>
              </div>
            </div>
            {preview.intro && <p className="mt-3 text-sm leading-relaxed text-gray-600">{preview.intro}</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <a href={preview.isLive && preview.liveCode ? liveRoomPath(preview.id, "channel") : `/shop/${preview.slug}`} target="_blank" rel="noreferrer" className="rounded-xl bg-gray-100 py-3 text-center text-sm font-semibold text-gray-700">{preview.isLive ? "방송 보기" : "샵 둘러보기"}</a>
              <button onClick={() => { setPicked(preview); setPreview(null); }} className="rounded-xl bg-brand-500 py-3 text-sm font-bold text-white" data-strong>이 셀러 선택</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-2 text-[13px] font-semibold transition ${on ? "bg-gray-900 text-white" : "bg-white text-gray-600 ring-1 ring-gray-200"}`}>
      {children}
    </button>
  );
}
