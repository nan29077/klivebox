"use client";
// 숏폼 스튜디오 — 내 숏폼 관리 · 새로 만들기(방송 VOD / 영상 올리기 / AI 추천 구간) · 컬렉션
// scope="admin" 이면 최고관리자의 몰 숏폼(영상 올리기로 만들고, 몰 상품을 연결)
import { useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  AlertTriangle, CheckCircle2, Clapperboard, Copy, Download, Eye, Film, Heart, Loader2, MousePointerClick,
  Pin, Plus, ShoppingBag, Sparkles, Store, Trash2, Upload, Wand2, X,
} from "lucide-react";
import { Switch } from "@/components/ui/Switch";

type Item = {
  id: string; title: string; status: "DRAFT" | "PROCESSING" | "READY" | "FAILED"; sourceType: string; coverUrl: string | null; videoUrl: string | null;
  durationSec: number | null; isPublished: boolean; isPinned: boolean; sortOrder: number; mallStatus: "NONE" | "PENDING" | "APPROVED" | "REJECTED";
  mallRejectReason: string | null; shareCode: string; renderError: string | null; productCount: number;
  stats: { views: number; completes: number; watchSeconds: number; likes: number; clicks: number; orders: number };
};
type Vod = { id: string; title: string; thumbnail: string | null; startedAt: string | null; durationSec: number | null; ready: boolean; peakViewers: number };
type Media = { id: string; title: string; url: string; status: string; durationSec: number | null; createdAt: string };
type Data = {
  demo: boolean;
  capabilities: { worker: "lambda" | "local" | "none"; upload: "s3" | "local" | "none"; transcribe: "aws" | "fake" | "off" };
  items: Item[];
  sources: { vods: Vod[]; media: Media[] };
};
type Candidate = { start: number; end: number; score: number; reasons: string[]; orderCount: number; chatCount: number; quote: string | null };

const STATUS: Record<Item["status"], { label: string; cls: string }> = {
  DRAFT: { label: "편집 중", cls: "bg-gray-100 text-gray-600" },
  PROCESSING: { label: "영상 만드는 중", cls: "bg-amber-50 text-amber-700" },
  READY: { label: "완성", cls: "bg-emerald-50 text-emerald-700" },
  FAILED: { label: "만들기 실패", cls: "bg-rose-50 text-rose-600" },
};
const MALL: Record<Item["mallStatus"], string> = { NONE: "", PENDING: "몰 노출 심사 중", APPROVED: "몰에 노출 중", REJECTED: "몰 노출 반려" };
const tc = (s: number | null) => (s == null ? "-" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const hms = (s: number | null) => {
  if (!s) return "-";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}시간 ${m}분` : `${m}분`;
};
const num = (n: number) => n.toLocaleString("ko-KR");

export default function ShortformStudio({ scope = "seller" }: { scope?: "seller" | "admin" }) {
  const links = useRoomLinks();
  const admin = scope === "admin";
  const q = admin ? "?scope=admin" : "";
  const editPath = (id: string) => admin ? "/admin/shortform/" + id : links.tool("shortform", id);
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"list" | "new" | "collections">("list");
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [highlights, setHighlights] = useState<{ vod: Vod; items: Candidate[] | null; error: string; signals?: { orders: number; chats: number; transcript: string } } | null>(null);
  const [upload, setUpload] = useState<{ name: string; pct: number } | null>(null);
  const [statsFor, setStatsFor] = useState<{ id: string; title: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await roomFetch(`/api/shortform/studio${q}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [q]);
  useEffect(() => {
    load();
  }, [load]);
  // 만드는 중인 숏폼이 있으면 주기적으로 상태 확인
  useEffect(() => {
    if (!data?.items.some((i) => i.status === "PROCESSING")) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [data, load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const totals = useMemo(() => {
    const t = { views: 0, clicks: 0, orders: 0, likes: 0 };
    data?.items.forEach((i) => ((t.views += i.stats.views), (t.clicks += i.stats.clicks), (t.orders += i.stats.orders), (t.likes += i.stats.likes)));
    return t;
  }, [data]);

  const act = async (id: string, action: string, value?: number) => {
    setBusy(id + action);
    try {
      const r = await roomFetch(`/api/shortform/studio/${id}/action${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, value }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "처리하지 못했어요.");
      await load();
      if (action === "mall") setToast("몰 노출을 신청했어요. 최고관리자 승인 후 몰에 보여요.");
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (it: Item) => {
    if (!confirm(`'${it.title}' 숏폼을 삭제할까요? 삭제하면 되돌릴 수 없어요.`)) return;
    setBusy(it.id + "del");
    try {
      const r = await roomFetch(`/api/shortform/studio/${it.id}${q}`, { method: "DELETE" });
      if (!r.ok) throw new Error((await r.json()).error || "삭제하지 못했어요.");
      await load();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const create = async (source: { type: "VOD" | "UPLOAD"; id: string }, segments?: { start: number; end: number }[], title?: string) => {
    setBusy("create" + source.id);
    try {
      const r = await roomFetch(`/api/shortform/studio${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, segments, title }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "만들지 못했어요.");
      router.push(editPath(d.id));
    } catch (e) {
      setToast((e as Error).message);
      setBusy(null);
    }
  };
  const openHighlights = async (vod: Vod) => {
    setHighlights({ vod, items: null, error: "" });
    try {
      const r = await roomFetch(`/api/shortform/studio/highlights${q ? q + "&" : "?"}sourceType=VOD&sourceId=${vod.id}&clip=30`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "추천을 불러오지 못했어요.");
      setHighlights({ vod, items: d.candidates, error: "", signals: d.signals });
    } catch (e) {
      setHighlights({ vod, items: [], error: (e as Error).message });
    }
  };
  const onFile = async (f: File) => {
    if (!f) return;
    setUpload({ name: f.name, pct: 0 });
    try {
      const prep = await roomFetch(`/api/shortform/studio/upload${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileName: f.name, size: f.size, contentType: f.type }) });
      const p = await prep.json();
      if (!prep.ok) throw new Error(p.error || "올리기를 준비하지 못했어요.");
      await new Promise<void>((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open(p.method || "PUT", p.uploadUrl);
        Object.entries(p.headers || {}).forEach(([k, v]) => x.setRequestHeader(k, String(v)));
        x.upload.onprogress = (e) => e.lengthComputable && setUpload({ name: f.name, pct: Math.round((e.loaded / e.total) * 100) });
        x.onload = () => (x.status < 300 ? resolve() : reject(new Error("영상을 올리지 못했어요.")));
        x.onerror = () => reject(new Error("네트워크 문제로 영상을 올리지 못했어요."));
        x.send(f);
      });
      const durationSec = await new Promise<number>((resolve) => {
        const v = document.createElement("video");
        v.preload = "metadata";
        v.onloadedmetadata = () => resolve(v.duration || 0);
        v.onerror = () => resolve(0);
        v.src = URL.createObjectURL(f);
      });
      const done = await roomFetch(`/api/shortform/studio/upload/complete${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mediaId: p.mediaId, durationSec }) });
      if (!done.ok) throw new Error((await done.json()).error || "마무리하지 못했어요.");
      setToast("영상을 올렸어요. '편집하기'로 숏폼을 만들어 보세요.");
      await load();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setUpload(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (error && !data)
    return (
      <div className="rounded-xl border border-rose-100 bg-rose-50 p-5 text-sm text-rose-700">
        {error} <button type="button" onClick={load} className="ml-2 font-bold underline">다시 불러오기</button>
      </div>
    );
  if (!data)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> 숏폼 스튜디오를 여는 중…
      </div>
    );

  const cap = data.capabilities;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900">
            <Clapperboard className="h-6 w-6 text-brand-600" /> {admin ? "몰 숏폼 만들기" : "숏폼 스튜디오"}
          </h1>
          <p className="mt-1 text-[13px] text-gray-500">
            {admin
              ? "영상을 올려 몰 숏폼을 만들고 몰 상품을 연결해요. 공개하면 몰 '숏폼'에 바로 보여요."
              : "지난 방송에서 좋은 장면만 골라 세로 숏폼을 만들고, 상품을 연결해 셀러샵에서 바로 팔아요."}
          </p>
        </div>
        {!admin && (
          <Link href={links.tool("shop")} className="text-[12px] font-semibold text-brand-600 hover:underline">
            셀러샵 숏폼 탭 노출 설정 →
          </Link>
        )}
      </div>

      {data.demo && <Notice tone="amber">미리보기 화면이에요. 숏폼 DB 준비 전이라 예시만 보이고 저장은 되지 않아요.</Notice>}
      {!data.demo && cap.worker === "none" && <Notice tone="amber">영상 작업 공간이 아직 설정되지 않아 &apos;영상 만들기&apos;는 준비 중이에요. 편집 내용은 미리 저장해 둘 수 있어요.</Notice>}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          ["조회", totals.views, Eye],
          ["좋아요", totals.likes, Heart],
          ["상품 클릭", totals.clicks, MousePointerClick],
          ["숏폼 구매", totals.orders, ShoppingBag],
        ].map(([label, v, IconC]: any) => (
          <div key={label} className="rounded-xl border border-gray-100 bg-white p-3.5">
            <p className="flex items-center gap-1 text-[11px] text-gray-500">
              <IconC className="h-3.5 w-3.5" /> {label}
            </p>
            <p className="mt-1 text-lg font-bold text-gray-900">{num(v)}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-1 border-b border-gray-200">
        {(
          [
            ["list", `${admin ? "몰 숏폼" : "내 숏폼"} ${data.items.length}`],
            ["new", "새로 만들기"],
            ["collections", "컬렉션"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={"-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold " + (tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-gray-400 hover:text-gray-600")}>
            {label}
          </button>
        ))}
      </div>

      {tab === "list" &&
        (data.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-10 text-center">
            <Film className="mx-auto h-10 w-10 text-gray-300" />
            <p className="mt-3 text-sm font-semibold text-gray-700">아직 만든 숏폼이 없어요</p>
            <button type="button" onClick={() => setTab("new")} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white">
              <Plus className="h-4 w-4" /> 숏폼 만들기
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((it) => (
              <div key={it.id} className="flex gap-3 rounded-2xl border border-gray-100 bg-white p-3">
                <Link href={editPath(it.id)} className="relative h-36 w-20 shrink-0 overflow-hidden rounded-xl bg-gray-900">
                  {it.coverUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.coverUrl} alt="" className="h-full w-full object-cover" />
                  )}
                  {it.isPinned && (
                    <span className="absolute left-1 top-1 rounded bg-brand-600 p-0.5 text-white">
                      <Pin className="h-3 w-3" />
                    </span>
                  )}
                  <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[10px] text-white">{tc(it.durationSec)}</span>
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={editPath(it.id)} className="line-clamp-2 text-[14px] font-bold text-gray-900 hover:underline">
                      {it.title}
                    </Link>
                    <span className={"shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold " + STATUS[it.status].cls}>
                      {it.status === "PROCESSING" && <Loader2 className="mr-0.5 inline h-3 w-3 animate-spin" />}
                      {STATUS[it.status].label}
                    </span>
                  </div>
                  {it.status === "FAILED" && it.renderError && <p className="mt-1 line-clamp-2 text-[11px] text-rose-600">{it.renderError}</p>}
                  <p className="mt-1 text-[11px] text-gray-500">
                    조회 {num(it.stats.views)} · 클릭 {num(it.stats.clicks)} · 구매 {num(it.stats.orders)} · 상품 {it.productCount}
                  </p>
                  {it.mallStatus !== "NONE" && (
                    <p className={"mt-1 text-[11px] font-semibold " + (it.mallStatus === "REJECTED" ? "text-rose-600" : it.mallStatus === "APPROVED" ? "text-emerald-600" : "text-amber-600")}>
                      {MALL[it.mallStatus]}
                      {it.mallStatus === "REJECTED" && it.mallRejectReason ? ` · ${it.mallRejectReason}` : ""}
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <Switch
                      checked={it.isPublished}
                      onChange={() => act(it.id, it.isPublished ? "unpublish" : "publish")}
                      loading={busy === it.id + (it.isPublished ? "unpublish" : "publish")}
                      disabled={it.status !== "READY" || data.demo}
                      label={`${it.title} 공개`}
                    />
                    <span className="text-[11px] text-gray-500">{it.isPublished ? (admin ? "몰에 공개" : "셀러샵에 공개") : "비공개"}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Btn onClick={() => router.push(editPath(it.id))}>편집</Btn>
                    <Btn onClick={() => setStatsFor({ id: it.id, title: it.title })} disabled={data.demo}>
                      <BarChart3 className="h-3 w-3" /> 성과
                    </Btn>
                    <Btn onClick={() => act(it.id, it.isPinned ? "unpin" : "pin")} disabled={data.demo}>
                      {it.isPinned ? "고정 해제" : "맨 앞 고정"}
                    </Btn>
                    {!admin && it.status === "READY" && it.isPublished && (it.mallStatus === "NONE" || it.mallStatus === "REJECTED") && (
                      <Btn onClick={() => act(it.id, "mall")} disabled={data.demo}>
                        <Store className="h-3 w-3" /> 몰 노출 신청
                      </Btn>
                    )}
                    {it.videoUrl && (
                      <a href={it.videoUrl} download className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50">
                        <Download className="h-3 w-3" /> 다운로드
                      </a>
                    )}
                    <Btn
                      onClick={() => {
                        const url = admin ? `${location.origin}/mall/shorts?watch=${it.shareCode}` : `${location.origin}/s/${it.shareCode}`;
                        navigator.clipboard?.writeText(url).then(() => setToast("공유 링크를 복사했어요"));
                      }}
                    >
                      <Copy className="h-3 w-3" /> 링크
                    </Btn>
                    <Btn onClick={() => remove(it)} disabled={data.demo} danger>
                      <Trash2 className="h-3 w-3" />
                    </Btn>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))}

      {tab === "new" && (
        <div className="space-y-5">
          {!admin && (
            <section className="rounded-2xl border border-gray-100 bg-white p-4">
              <h2 className="text-sm font-bold text-gray-900">지난 방송(자체 송출 VOD)에서 만들기</h2>
              <p className="mt-0.5 text-[12px] text-gray-500">자체 송출 방송은 자동으로 VOD가 남아요. AI 추천으로 반응이 좋았던 구간부터 시작해 보세요.</p>
              {data.sources.vods.length === 0 ? (
                <p className="mt-3 rounded-xl bg-gray-50 p-4 text-[12px] text-gray-500">아직 끝난 자체 송출 방송이 없어요.</p>
              ) : (
                <div className="mt-3 divide-y divide-gray-100">
                  {data.sources.vods.map((v) => (
                    <div key={v.id} className="flex items-center gap-3 py-2.5">
                      <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                        {v.thumbnail && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={v.thumbnail} alt="" className="h-full w-full object-cover" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-gray-900">{v.title}</p>
                        <p className="text-[11px] text-gray-500">
                          {v.startedAt ? new Date(v.startedAt).toLocaleDateString("ko-KR") : ""} · {hms(v.durationSec)} · 최고 {num(v.peakViewers)}명
                        </p>
                      </div>
                      {v.ready ? (
                        <div className="flex shrink-0 gap-1.5">
                          <button type="button" onClick={() => openHighlights(v)} className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1.5 text-[12px] font-bold text-violet-700">
                            <Sparkles className="h-3.5 w-3.5" /> AI 추천
                          </button>
                          <button type="button" onClick={() => create({ type: "VOD", id: v.id })} disabled={!!busy || data.demo} className="rounded-lg bg-brand-600 px-2.5 py-1.5 text-[12px] font-bold text-white disabled:opacity-50">
                            편집하기
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-gray-400">VOD 준비 중</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-gray-100 bg-white p-4">
            <h2 className="text-sm font-bold text-gray-900">영상 올려서 만들기</h2>
            <p className="mt-0.5 text-[12px] text-gray-500">
              {admin
                ? "몰 숏폼으로 쓸 영상(mp4·mov·webm, 1GB까지)을 올려요."
                : "YouTube로 방송했거나 직접 찍은 영상이 있으면 올려서 편집하세요. (mp4·mov·webm, 1GB까지)"}
            </p>
            {!admin && (
              <p className="mt-1 text-[11px] text-gray-400">YouTube 방송 원본은 YouTube 스튜디오 → 콘텐츠 → 영상 옆 메뉴(⋮) → &apos;오프라인 저장(다운로드)&apos;으로 내려받을 수 있어요.</p>
            )}
            <input ref={fileRef} type="file" accept="video/mp4,video/quicktime,video/webm,video/x-m4v" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            <button type="button" disabled={!!upload || data.demo || cap.upload === "none"} onClick={() => fileRef.current?.click()} className="mt-3 inline-flex items-center gap-1.5 rounded-xl border-2 border-dashed border-brand-200 bg-brand-50/50 px-4 py-3 text-sm font-semibold text-brand-700 disabled:opacity-50">
              <Upload className="h-4 w-4" /> 영상 파일 고르기
            </button>
            {cap.upload === "none" && <p className="mt-2 text-[11px] text-amber-600">영상 저장소가 아직 설정되지 않았어요.</p>}
            {upload && (
              <div className="mt-3">
                <p className="text-[12px] text-gray-600">{upload.name} 올리는 중… {upload.pct}%</p>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${upload.pct}%` }} />
                </div>
              </div>
            )}
            {data.sources.media.length > 0 && (
              <div className="mt-3 divide-y divide-gray-100">
                {data.sources.media.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 py-2.5">
                    <Film className="h-5 w-5 shrink-0 text-gray-400" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-gray-900">{m.title}</p>
                      <p className="text-[11px] text-gray-500">
                        {tc(m.durationSec)} · {new Date(m.createdAt).toLocaleDateString("ko-KR")} · {m.status === "READY" ? "편집 가능" : m.status === "FAILED" ? "올리기 실패" : "올리는 중"}
                      </p>
                    </div>
                    {m.status === "READY" && (
                      <button type="button" onClick={() => create({ type: "UPLOAD", id: m.id })} disabled={!!busy} className="rounded-lg bg-brand-600 px-2.5 py-1.5 text-[12px] font-bold text-white disabled:opacity-50">
                        편집하기
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "collections" && <Collections q={q} items={data.items} demo={data.demo} admin={admin} onToast={setToast} />}

      {highlights && (
        <Modal onClose={() => setHighlights(null)} title={`AI 추천 구간 · ${highlights.vod.title}`}>
          {highlights.items === null ? (
            <p className="flex items-center gap-2 py-6 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> 방송 반응을 분석하는 중…
            </p>
          ) : highlights.error ? (
            <p className="py-4 text-sm text-rose-600">{highlights.error}</p>
          ) : (
            <>
              {highlights.signals && (
                <p className="mb-3 rounded-lg bg-violet-50 px-3 py-2 text-[12px] text-violet-800">
                  주문 {num(highlights.signals.orders)}건 · 채팅 {num(highlights.signals.chats)}개
                  {highlights.signals.transcript === "READY" ? " · 음성 분석 포함" : " · 편집 화면에서 음성 자막을 만들면 더 정확해져요"}
                </p>
              )}
              <div className="space-y-2">
                {highlights.items.map((c, i) => (
                  <div key={i} className="rounded-xl border border-gray-100 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-bold text-gray-900">
                        추천 {i + 1} · {tc(c.start)} ~ {tc(c.end)}
                      </p>
                      <button
                        type="button"
                        disabled={!!busy || data.demo}
                        onClick={() => create({ type: "VOD", id: highlights.vod.id }, [{ start: c.start, end: c.end }], `${highlights.vod.title} 하이라이트 ${i + 1}`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1.5 text-[12px] font-bold text-white disabled:opacity-50"
                      >
                        <Wand2 className="h-3.5 w-3.5" /> 이 구간으로 만들기
                      </button>
                    </div>
                    <p className="mt-1 text-[12px] text-gray-600">{c.reasons.join(" · ")}</p>
                    {c.quote && <p className="mt-1 line-clamp-2 text-[11px] text-gray-400">“{c.quote}”</p>}
                  </div>
                ))}
              </div>
            </>
          )}
        </Modal>
      )}

      {statsFor && <StatsModal id={statsFor.id} title={statsFor.title} q={admin ? "?scope=admin" : ""} onClose={() => setStatsFor(null)} />}
      {toast && <div className="fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg">{toast}</div>}
    </div>
  );
}

function Collections({ q, items, demo, admin, onToast }: { q: string; items: Item[]; demo: boolean; admin: boolean; onToast: (s: string) => void }) {
  const [list, setList] = useState<{ id: string; title: string; subtitle: string | null; isActive: boolean; sortOrder: number; shortFormIds: string[] }[] | null>(null);
  const [edit, setEdit] = useState<{ id?: string; title: string; subtitle: string; isActive: boolean; shortFormIds: string[] } | null>(null);
  const load = useCallback(async () => {
    if (demo) return setList([]);
    const r = await roomFetch(`/api/shortform/studio/collections${q}`);
    const d = await r.json().catch(() => ({}));
    setList(Array.isArray(d.items) ? d.items : []);
  }, [q, demo]);
  useEffect(() => {
    load();
  }, [load]);
  const save = async () => {
    if (!edit) return;
    const r = await roomFetch(`/api/shortform/studio/collections${q}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(edit) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return onToast(d.error || "저장하지 못했어요.");
    setEdit(null);
    load();
  };
  const del = async (id: string) => {
    if (!confirm("컬렉션을 삭제할까요?")) return;
    await roomFetch(`/api/shortform/studio/collections${q}${q ? "&" : "?"}id=${id}`, { method: "DELETE" });
    load();
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-gray-500">숏폼을 주제별로 묶어 {admin ? "몰 숏폼 화면" : "셀러샵 숏폼 탭"} 위쪽에 따로 보여 줘요.</p>
        <button type="button" disabled={demo} onClick={() => setEdit({ title: "", subtitle: "", isActive: true, shortFormIds: [] })} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-[12px] font-bold text-white disabled:opacity-50">
          <Plus className="h-3.5 w-3.5" /> 컬렉션 만들기
        </button>
      </div>
      {list === null ? (
        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
      ) : list.length === 0 ? (
        <p className="rounded-xl bg-gray-50 p-6 text-center text-[12px] text-gray-500">아직 만든 컬렉션이 없어요.</p>
      ) : (
        list.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-xl border border-gray-100 bg-white p-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold text-gray-900">
                {c.title} {!c.isActive && <span className="ml-1 text-[11px] font-normal text-gray-400">(숨김)</span>}
              </p>
              <p className="text-[11px] text-gray-500">숏폼 {c.shortFormIds.length}개{c.subtitle ? ` · ${c.subtitle}` : ""}</p>
            </div>
            <Btn onClick={() => setEdit({ id: c.id, title: c.title, subtitle: c.subtitle ?? "", isActive: c.isActive, shortFormIds: c.shortFormIds })}>편집</Btn>
            <Btn danger onClick={() => del(c.id)}>
              <Trash2 className="h-3 w-3" />
            </Btn>
          </div>
        ))
      )}
      {edit && (
        <Modal title={edit.id ? "컬렉션 편집" : "새 컬렉션"} onClose={() => setEdit(null)}>
          <label className="block text-[12px] font-semibold text-gray-700">이름</label>
          <input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={40} className="mt-1 h-10 w-full rounded-lg border border-gray-200 px-3 text-sm" placeholder="예: 가을 신상 숏폼" />
          <label className="mt-3 block text-[12px] font-semibold text-gray-700">설명(선택)</label>
          <input value={edit.subtitle} onChange={(e) => setEdit({ ...edit, subtitle: e.target.value })} maxLength={80} className="mt-1 h-10 w-full rounded-lg border border-gray-200 px-3 text-sm" />
          <p className="mt-3 text-[12px] font-semibold text-gray-700">담을 숏폼 (공개한 숏폼만 보여요)</p>
          <div className="mt-1 max-h-60 space-y-1 overflow-y-auto">
            {items.map((it) => (
              <label key={it.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={edit.shortFormIds.includes(it.id)}
                  onChange={(e) => setEdit({ ...edit, shortFormIds: e.target.checked ? [...edit.shortFormIds, it.id] : edit.shortFormIds.filter((x) => x !== it.id) })}
                />
                <span className="truncate">{it.title}</span>
                {!it.isPublished && <span className="text-[10px] text-gray-400">비공개</span>}
              </label>
            ))}
          </div>
          <label className="mt-3 flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> 보이기
          </label>
          <button type="button" onClick={save} className="mt-4 h-11 w-full rounded-xl bg-brand-600 text-sm font-bold text-white">
            저장
          </button>
        </Modal>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
          <button type="button" onClick={onClose} className="p-1 text-gray-400" aria-label="닫기">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Btn({ children, onClick, disabled, danger }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={"inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold disabled:opacity-40 " + (danger ? "border-rose-100 text-rose-600 hover:bg-rose-50" : "border-gray-200 text-gray-600 hover:bg-gray-50")}>
      {children}
    </button>
  );
}

export function Notice({ tone, children }: { tone: "amber" | "blue" | "rose"; children: React.ReactNode }) {
  const cls = tone === "amber" ? "bg-amber-50 text-amber-800 border-amber-100" : tone === "rose" ? "bg-rose-50 text-rose-700 border-rose-100" : "bg-brand-50 text-brand-800 border-brand-100";
  const I = tone === "amber" ? AlertTriangle : tone === "rose" ? AlertTriangle : CheckCircle2;
  return (
    <div className={"flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-relaxed " + cls}>
      <I className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}



type StatsData = {
  totals: { views: number; completes: number; watchSeconds: number; likes: number; clicks: number; orders: number; completionRate: number; avgWatchSec: number; clickRate: number; revenue: number };
  daily: { date: string; views: number; clicks: number; orders: number }[];
  products: { itemId: string; kind: string; productId: string; clicks: number }[];
};

function StatsModal({ id, title, q, onClose }: { id: string; title: string; q: string; onClose: () => void }) {
  const [d, setD] = useState<StatsData | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    roomFetch(`/api/shortform/studio/${id}/stats${q}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "성과를 불러오지 못했어요.");
        setD(j);
      })
      .catch((e) => setErr(e.message));
  }, [id, q]);
  const max = d ? Math.max(1, ...d.daily.map((x) => x.views)) : 1;
  return (
    <Modal title={`성과 · ${title}`} onClose={onClose}>
      {err && <Notice tone="rose">{err}</Notice>}
      {!d && !err && <p className="py-6 text-center text-sm text-gray-500">불러오는 중…</p>}
      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["조회", d.totals.views.toLocaleString("ko-KR")],
                ["끝까지 본 비율", `${d.totals.completionRate}%`],
                ["평균 시청", `${d.totals.avgWatchSec}초`],
                ["상품 클릭", `${d.totals.clicks.toLocaleString("ko-KR")} (${d.totals.clickRate}%)`],
                ["좋아요", d.totals.likes.toLocaleString("ko-KR")],
                ["구매", `${d.totals.orders.toLocaleString("ko-KR")}건`],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-gray-50 p-2.5">
                <p className="text-[10.5px] text-gray-500">{k}</p>
                <p className="mt-0.5 text-[14px] font-bold text-gray-900">{v}</p>
              </div>
            ))}
          </div>
          <div className="rounded-xl bg-brand-50/60 p-3 text-[12px] text-gray-700">
            숏폼 매출 <b className="text-brand-700">{Math.round(d.totals.revenue).toLocaleString("ko-KR")}원</b>
          </div>
          <div>
            <p className="text-[12px] font-semibold text-gray-700">최근 30일 조회</p>
            {d.daily.length === 0 ? (
              <p className="mt-2 text-[12px] text-gray-400">아직 기록이 없어요.</p>
            ) : (
              <div className="mt-2 flex h-24 items-end gap-[3px]">
                {d.daily.map((x) => (
                  <div key={x.date} title={`${x.date} 조회 ${x.views} · 클릭 ${x.clicks} · 구매 ${x.orders}`} className="flex-1 rounded-t bg-brand-500" style={{ height: `${Math.max(3, (x.views / max) * 100)}%` }} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
