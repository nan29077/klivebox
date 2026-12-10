"use client";
// 최고관리자 숏폼 관리 — 몰 노출 승인 · 몰 숏폼 만들기 · 무료 배경음악 · 전체 현황/YouTube 쿼터
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, Check, Loader2, Music2, Pause, Play, Plus, Trash2, Upload } from "lucide-react";
import ShortformStudio, { Modal, Notice } from "./ShortformStudio";
import { Switch } from "@/components/ui/Switch";

type Tab = "review" | "create" | "music" | "overview";
type ReviewItem = {
  id: string; title: string; description: string | null; videoUrl: string | null; coverUrl: string | null; durationSec: number | null; status: string; isPublished: boolean;
  mallStatus: "PENDING" | "APPROVED" | "REJECTED"; mallRequestedAt: string | null; mallReviewedAt: string | null; mallRejectReason: string | null;
  seller: { id: string; shopName: string; slug: string } | null; mallProducts: { name: string; price: number; available: boolean }[]; otherProducts: number;
  stats: { views: number; clicks: number; orders: number; likes: number };
};
type Quota = { date: string; limit: number; used: number; ratio: number; chatIntervalSec: number | null; platformKey: boolean; days: { date: string; units: number; calls: number }[] } | null;
type Overview = { total: number; published: number; adminShorts: number; views: number; clicks: number; orders: number; likes: number; watchSeconds: number; completes: number } | null;
type Music = { id: string; title: string; artist: string | null; mood: string | null; url: string; durationSec: number | null; isActive: boolean; sortOrder: number };

const n = (v: number) => v.toLocaleString("ko-KR");
const date = (s: string | null) => (s ? new Date(s).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");

export default function AdminShortform() {
  const sp = useSearchParams();
  const router = useRouter();
  const initial = (sp?.get("tab") as Tab) || "review";
  const [tab, setTabState] = useState<Tab>(["review", "create", "music", "overview"].includes(initial) ? initial : "review");
  const setTab = (t: Tab) => {
    setTabState(t);
    router.replace(`/admin/shortform?tab=${t}`, { scroll: false });
  };
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">숏폼 관리</h1>
        <p className="mt-1 text-[13px] text-gray-500">셀러의 몰 노출 신청을 승인하고, 몰 숏폼과 무료 배경음악을 관리해요.</p>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {(
          [
            ["review", "몰 노출 승인"],
            ["create", "몰 숏폼 만들기"],
            ["music", "무료 배경음악"],
            ["overview", "현황 · YouTube 쿼터"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={"-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13px] font-semibold " + (tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-gray-400")}>
            {l}
          </button>
        ))}
      </div>
      {tab === "review" && <ReviewPanel />}
      {tab === "create" && <ShortformStudio scope="admin" />}
      {tab === "music" && <MusicPanel />}
      {tab === "overview" && <OverviewPanel />}
    </div>
  );
}

function useToast() {
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  const node = toast ? <div className="fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg">{toast}</div> : null;
  return { setToast, node };
}

function ReviewPanel() {
  const [status, setStatus] = useState<"PENDING" | "APPROVED" | "REJECTED">("PENDING");
  const [data, setData] = useState<{ demo: boolean; items: ReviewItem[]; counts?: Record<string, number> } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReviewItem | null>(null);
  const [reject, setReject] = useState<{ item: ReviewItem; mode: "reject" | "unapprove"; reason: string } | null>(null);
  const { setToast, node } = useToast();
  const load = useCallback(async () => {
    setError("");
    try {
      const r = await fetch(`/api/admin/shortform?status=${status}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [status]);
  useEffect(() => {
    load();
  }, [load]);
  const post = async (body: object, key: string, ok: string) => {
    setBusy(key);
    try {
      const r = await fetch("/api/admin/shortform", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "처리하지 못했어요.");
      setToast(ok);
      await load();
      return true;
    } catch (e) {
      setToast((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };
  const move = async (i: number, d: -1 | 1) => {
    if (!data) return;
    const items = [...data.items];
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    setData({ ...data, items });
    await post({ action: "sort", ids: items.map((x) => x.id) }, "sort", "진열 순서를 바꿨어요");
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["PENDING", "승인 대기"],
            ["APPROVED", "몰 노출 중"],
            ["REJECTED", "반려·중단"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setStatus(k)} className={"rounded-full px-3 py-1.5 text-[12px] font-semibold " + (status === k ? "bg-brand-600 text-white tone-on" : "bg-gray-100 text-gray-600")}>
            {l}
            {data?.counts?.[k] ? ` ${data.counts[k]}` : ""}
          </button>
        ))}
      </div>
      {data?.demo && <Notice tone="amber">미리보기 화면이에요. 숏폼 DB가 준비되면 셀러 신청이 여기에 보여요.</Notice>}
      {error && <Notice tone="rose">{error}</Notice>}
      {!data && !error && <p className="text-sm text-gray-500">불러오는 중…</p>}
      {data && data.items.length === 0 && !data.demo && <p className="rounded-xl bg-gray-50 p-8 text-center text-[13px] text-gray-500">{status === "PENDING" ? "승인을 기다리는 숏폼이 없어요." : "해당하는 숏폼이 없어요."}</p>}
      {status === "APPROVED" && data && data.items.length > 1 && <p className="text-[12px] text-gray-500">위에 있을수록 몰 숏폼 화면 앞쪽에 보여요.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.items.map((it, i) => (
          <div key={it.id} className="flex gap-3 rounded-2xl border border-gray-100 bg-white p-3">
            <button type="button" onClick={() => setPreview(it)} className="relative h-40 w-[90px] shrink-0 overflow-hidden rounded-xl bg-gray-900" aria-label="영상 보기">
              {it.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.coverUrl} alt="" className="h-full w-full object-cover" />
              )}
              <span className="absolute inset-0 grid place-items-center">
                <Play className="h-7 w-7 text-white drop-shadow" />
              </span>
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="line-clamp-2 text-[14px] font-bold text-gray-900">{it.title}</p>
              <p className="text-[11px] text-gray-500">
                {it.seller?.shopName ?? "셀러"} · 신청 {date(it.mallRequestedAt)}
              </p>
              <p className="text-[11px] text-gray-500">
                조회 {n(it.stats.views)} · 클릭 {n(it.stats.clicks)} · 구매 {n(it.stats.orders)}
              </p>
              <div className="text-[11px]">
                {it.mallProducts.length ? (
                  <p className="text-gray-700">몰 상품: {it.mallProducts.map((p) => p.name + (p.available ? "" : "(판매중지)")).join(", ")}</p>
                ) : (
                  <p className="font-semibold text-amber-600">몰 상품이 연결되지 않았어요 — 몰에서는 영상만 보이고 구매 버튼이 없어요.</p>
                )}
              </div>
              {!it.isPublished && <p className="text-[11px] font-semibold text-rose-600">셀러가 비공개로 바꿨어요(몰에도 보이지 않아요).</p>}
              {it.mallRejectReason && it.mallStatus === "REJECTED" && <p className="text-[11px] text-rose-600">사유: {it.mallRejectReason}</p>}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {it.mallStatus !== "APPROVED" && (
                  <button type="button" disabled={busy === it.id} onClick={() => post({ action: "approve", id: it.id }, it.id, "몰 노출을 승인했어요")} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-50">
                    <Check className="h-3.5 w-3.5" /> 승인
                  </button>
                )}
                {it.mallStatus === "PENDING" && (
                  <button type="button" onClick={() => setReject({ item: it, mode: "reject", reason: "" })} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[12px] font-bold text-rose-600">
                    반려
                  </button>
                )}
                {it.mallStatus === "APPROVED" && (
                  <>
                    <button type="button" onClick={() => setReject({ item: it, mode: "unapprove", reason: "" })} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[12px] font-bold text-rose-600">
                      노출 중단
                    </button>
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || !!busy} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 disabled:opacity-30" aria-label="앞으로">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === data.items.length - 1 || !!busy} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 disabled:opacity-30" aria-label="뒤로">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      {preview && (
        <Modal title={preview.title} onClose={() => setPreview(null)}>
          {preview.videoUrl ? <video src={preview.videoUrl} poster={preview.coverUrl ?? undefined} controls autoPlay playsInline className="mx-auto max-h-[70vh] rounded-xl bg-black" /> : <p className="text-sm text-gray-500">영상이 없어요.</p>}
          {preview.description && <p className="mt-3 whitespace-pre-wrap text-[13px] text-gray-700">{preview.description}</p>}
        </Modal>
      )}
      {reject && (
        <Modal title={reject.mode === "reject" ? "몰 노출 반려" : "몰 노출 중단"} onClose={() => setReject(null)}>
          <p className="text-[13px] text-gray-600">셀러에게 보여 줄 사유를 적어 주세요.</p>
          <textarea value={reject.reason} onChange={(e) => setReject({ ...reject, reason: e.target.value })} maxLength={200} rows={3} className="mt-2 w-full rounded-xl border border-gray-200 p-3 text-sm" placeholder="예) 상품과 관련 없는 장면이 길어요" />
          <button
            type="button"
            disabled={(reject.mode === "reject" && !reject.reason.trim()) || busy === reject.item.id}
            onClick={async () => {
              if (await post({ action: reject.mode, id: reject.item.id, reason: reject.reason.trim() || undefined }, reject.item.id, reject.mode === "reject" ? "반려했어요" : "몰 노출을 중단했어요")) setReject(null);
            }}
            className="mt-3 h-11 w-full rounded-xl bg-rose-600 text-sm font-bold text-white disabled:opacity-40"
          >
            {reject.mode === "reject" ? "반려하기" : "노출 중단하기"}
          </button>
        </Modal>
      )}
      {node}
    </div>
  );
}

function MusicPanel() {
  const [list, setList] = useState<Music[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ title: "", artist: "", mood: "", url: "", durationSec: 0 });
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const { setToast, node } = useToast();
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/shortform/music", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setList(d.music);
      setDemo(!!d.demo);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
    return () => audio.current?.pause();
  }, [load]);
  const listen = (id: string, url: string) => {
    audio.current?.pause();
    if (playing === id) return setPlaying(null);
    audio.current = new Audio(url);
    audio.current.play().catch(() => {});
    audio.current.onended = () => setPlaying(null);
    setPlaying(id);
  };
  const upload = async (file: File) => {
    if (!/^audio\//.test(file.type) && !/\.(mp3|m4a|aac|wav|ogg)$/i.test(file.name)) return setToast("mp3·m4a·wav 같은 음악 파일만 올릴 수 있어요.");
    if (file.size > 20 * 1024 * 1024) return setToast("음악 파일은 20MB 이하로 올려 주세요.");
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const d = await r.json();
      const url = d.urls?.[0] ?? d.url;
      if (!r.ok || !url) throw new Error(d.error || "올리지 못했어요.");
      const dur = await new Promise<number>((res) => {
        const a = new Audio();
        a.preload = "metadata";
        a.onloadedmetadata = () => res(Number.isFinite(a.duration) ? Math.round(a.duration) : 0);
        a.onerror = () => res(0);
        a.src = URL.createObjectURL(file);
      });
      setForm((f) => ({ ...f, url, durationSec: dur, title: f.title || file.name.replace(/\.[^.]+$/, "").slice(0, 80) }));
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  const create = async () => {
    setSaving(true);
    try {
      const r = await fetch("/api/admin/shortform/music", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.title, artist: form.artist || null, mood: form.mood || null, url: form.url, durationSec: form.durationSec || null, sortOrder: list?.length ?? 0 }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "등록하지 못했어요.");
      setForm({ title: "", artist: "", mood: "", url: "", durationSec: 0 });
      setToast("음악을 등록했어요");
      load();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const patch = async (id: string, body: object) => {
    const r = await fetch("/api/admin/shortform/music", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...body }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setToast(d.error || "바꾸지 못했어요.");
    load();
  };
  const remove = async (m: Music) => {
    if (!confirm(`'${m.title}'을 삭제할까요?\n이미 만든 숏폼 영상에는 영향이 없어요.`)) return;
    const r = await fetch(`/api/admin/shortform/music?id=${encodeURIComponent(m.id)}`, { method: "DELETE" });
    if (!r.ok) setToast("삭제하지 못했어요.");
    load();
  };
  const swap = async (i: number, d: -1 | 1) => {
    if (!list) return;
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    await Promise.all([patch(list[i].id, { sortOrder: j }), patch(list[j].id, { sortOrder: i })]);
  };
  return (
    <div className="space-y-4">
      <Notice tone="blue">셀러는 여기 등록된 &lsquo;사용 중&rsquo; 음악만 숏폼 배경음악으로 고를 수 있어요. 저작권 걱정 없는(상업적 이용 가능한 무료) 음악만 등록해 주세요.</Notice>
      {demo && <Notice tone="amber">미리보기에서는 저장되지 않아요.</Notice>}
      {error && <Notice tone="rose">{error}</Notice>}
      <div className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-gray-900">
          <Plus className="h-4 w-4" /> 음악 등록
        </p>
        <label className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-200 text-[13px] text-gray-500 hover:border-brand-300">
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {form.url ? "다른 파일로 바꾸기" : "음악 파일 올리기 (mp3·m4a·wav, 20MB 이하)"}
          <input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} disabled={uploading} />
        </label>
        <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value.trim() })} placeholder="또는 음악 파일 주소(https://…)" className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm" />
        <div className="grid gap-2 md:grid-cols-3">
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} placeholder="제목 (필수)" className="h-10 rounded-lg border border-gray-200 px-3 text-sm" />
          <input value={form.artist} onChange={(e) => setForm({ ...form, artist: e.target.value })} maxLength={80} placeholder="만든 사람 / 출처" className="h-10 rounded-lg border border-gray-200 px-3 text-sm" />
          <input value={form.mood} onChange={(e) => setForm({ ...form, mood: e.target.value })} maxLength={40} placeholder="분위기 (예: 경쾌한)" className="h-10 rounded-lg border border-gray-200 px-3 text-sm" />
        </div>
        <button type="button" onClick={create} disabled={saving || !form.title.trim() || !form.url} className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-bold text-white disabled:opacity-40">
          {saving ? "등록 중…" : "등록"}
        </button>
      </div>
      <div className="space-y-2">
        {list?.length === 0 && <p className="rounded-xl bg-gray-50 p-6 text-center text-[13px] text-gray-500">등록된 음악이 없어요.</p>}
        {list?.map((m, i) => (
          <div key={m.id} className="flex items-center gap-3 rounded-xl border border-gray-100 bg-white p-3">
            <button type="button" onClick={() => listen(m.id, m.url)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700" aria-label="미리 듣기">
              {playing === m.id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 truncate text-[13px] font-semibold">
                <Music2 className="h-3.5 w-3.5 text-gray-400" /> {m.title}
              </p>
              <p className="text-[11px] text-gray-500">{[m.artist, m.mood, m.durationSec ? `${Math.floor(m.durationSec / 60)}:${String(Math.round(m.durationSec % 60)).padStart(2, "0")}` : null].filter(Boolean).join(" · ") || "-"}</p>
            </div>
            <Switch checked={m.isActive} onChange={() => patch(m.id, { isActive: !m.isActive })} label={`${m.title} 사용`} size="sm" />
            <span className="w-12 text-[11px] text-gray-500">{m.isActive ? "사용 중" : "숨김"}</span>
            <button type="button" onClick={() => swap(i, -1)} disabled={i === 0} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 disabled:opacity-30" aria-label="위로">
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => swap(i, 1)} disabled={i === list.length - 1} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 disabled:opacity-30" aria-label="아래로">
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => remove(m)} className="grid h-8 w-8 place-items-center rounded-lg border border-rose-100 text-rose-500" aria-label="삭제">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      {node}
    </div>
  );
}

function OverviewPanel() {
  const [d, setD] = useState<{ demo: boolean; overview: Overview; quota: Quota } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/admin/shortform?status=APPROVED", { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
        setD(j);
      })
      .catch((e) => setError(e.message));
  }, []);
  if (error) return <Notice tone="rose">{error}</Notice>;
  if (!d) return <p className="text-sm text-gray-500">불러오는 중…</p>;
  const o = d.overview;
  const q = d.quota;
  const maxDay = q ? Math.max(1, ...q.days.map((x) => x.units)) : 1;
  return (
    <div className="space-y-5">
      {o ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {(
            [
              ["전체 숏폼", n(o.total)],
              ["공개 중", n(o.published)],
              ["몰 숏폼(관리자)", n(o.adminShorts)],
              ["누적 조회", n(o.views)],
              ["끝까지 본 비율", o.views ? `${Math.round((o.completes / o.views) * 1000) / 10}%` : "-"],
              ["평균 시청", o.views ? `${Math.round((o.watchSeconds / o.views) * 10) / 10}초` : "-"],
              ["상품 클릭", `${n(o.clicks)}${o.views ? ` (${Math.round((o.clicks / o.views) * 1000) / 10}%)` : ""}`],
              ["숏폼 구매", `${n(o.orders)}건`],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-xl border border-gray-100 bg-white p-3">
              <p className="text-[11px] text-gray-500">{k}</p>
              <p className="mt-0.5 text-[16px] font-bold text-gray-900">{v}</p>
            </div>
          ))}
        </div>
      ) : (
        <Notice tone="amber">숏폼 DB가 준비되면 현황이 보여요.</Notice>
      )}
      <div className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4">
        <p className="text-[13px] font-bold text-gray-900">YouTube API 쿼터 (서비스 공용)</p>
        {!q ? (
          <p className="text-[12px] text-gray-500">사용량을 불러오지 못했어요.</p>
        ) : (
          <>
            {!q.platformKey && <Notice tone="rose">서비스 공용 YouTube API 키(YOUTUBE_API_KEY)가 설정되지 않아 YouTube 채팅 연동이 동작하지 않아요.</Notice>}
            <div>
              <div className="flex items-end justify-between text-[12px]">
                <span className="text-gray-600">오늘({q.date}, 미국 태평양 시간 기준) 사용량</span>
                <b className={q.ratio >= 90 ? "text-rose-600" : q.ratio >= 70 ? "text-amber-600" : "text-gray-900"}>
                  {n(q.used)} / {n(q.limit)} ({q.ratio}%)
                </b>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-gray-100">
                <div className={"h-full rounded-full " + (q.ratio >= 90 ? "bg-rose-500" : q.ratio >= 70 ? "bg-amber-500" : "bg-brand-500")} style={{ width: `${Math.min(100, q.ratio)}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] text-gray-500">
                지금 채팅 읽기 간격: {q.chatIntervalSec == null ? "쿼터 보호로 잠시 멈춤" : `${q.chatIntervalSec}초`} · 쿼터가 많이 쓰일수록 간격이 자동으로 늘어나요. 70% 이상이면 봇의 YouTube 채팅 쓰기, 80% 이상이면 사이트 채팅의 YouTube 전달을 잠시 멈춰요.
              </p>
            </div>
            {q.days.length > 0 && (
              <div>
                <p className="text-[12px] font-semibold text-gray-700">최근 14일</p>
                <div className="mt-2 flex h-24 items-end gap-1">
                  {[...q.days].reverse().map((x) => (
                    <div key={x.date} title={`${x.date} · ${n(x.units)}단위 · ${n(x.calls)}회`} className="flex-1 rounded-t bg-brand-400" style={{ height: `${Math.max(3, (x.units / maxDay) * 100)}%` }} />
                  ))}
                </div>
              </div>
            )}
            <p className="text-[11px] text-gray-400">하루 한도는 서버 설정 YOUTUBE_DAILY_QUOTA 값이에요(기본 10,000). Google에서 쿼터 증설이 승인되면 이 값을 함께 올려 주세요.</p>
          </>
        )}
      </div>
    </div>
  );
}
