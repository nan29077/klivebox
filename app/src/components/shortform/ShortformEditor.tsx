"use client";
// 숏폼 편집기 — 구간 자르기·이어 붙이기, 9:16 화면, 자막(음성 자동), 텍스트, 배경음악, 표지, 상품 연결, 영상 만들기·다운로드
import { useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowLeft, ArrowUp, Captions, Clock, Download, Film, ImageIcon, Loader2, Music2, Package, Pause, Play,
  Plus, Save, Scissors, Search, Sparkles, Trash2, Type, Wand2, Youtube,
} from "lucide-react";
import SourcePlayer, { type SourcePlayerHandle } from "./SourcePlayer";
import { Modal, Notice } from "./ShortformStudio";
import { Switch } from "@/components/ui/Switch";
import { mapTranscriptToOutput, SHORTFORM_LIMITS, totalDuration, type EditSpec, type EditTextItem } from "@/lib/shortform/types";
import type { ShortFormProductView } from "@/lib/shortform/server";

type Detail = {
  id: string; title: string; description: string | null; status: "DRAFT" | "PROCESSING" | "READY" | "FAILED"; sourceType: "VOD" | "UPLOAD"; sourceId: string | null;
  sourceUrl: string; sourceDuration: number | null; editSpec: EditSpec | null; products: ShortFormProductView[]; videoUrl: string | null; coverUrl: string | null;
  durationSec: number | null; renderError: string | null; isPublished: boolean; shareCode: string; mallStatus: string;
};
type Transcript = { status: string; segments: { start: number; end: number; text: string }[]; error: string | null } | null;
type Music = { id: string; title: string; artist: string | null; mood: string | null; url: string; durationSec: number | null };

const TABS = [
  ["cut", "구간", Scissors],
  ["frame", "화면", Film],
  ["subs", "자막", Captions],
  ["text", "텍스트", Type],
  ["music", "음악", Music2],
  ["cover", "표지", ImageIcon],
  ["products", "상품", Package],
  ["info", "정보", Clock],
] as const;
type TabKey = (typeof TABS)[number][0];

const tc = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};
const parseTc = (v: string) => {
  const m = v.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] || 0) * 60 + Number(m[2]) : NaN;
};
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

export default function ShortformEditor({ id, scope = "seller" }: { id: string; scope?: "seller" | "admin" }) {
  const links = useRoomLinks();
  const admin = scope === "admin";
  const q = admin ? "?scope=admin" : "";
  const back = admin ? "/admin/shortform?tab=create" : links.tool("shortform");
  const [item, setItem] = useState<Detail | null>(null);
  const [spec, setSpec] = useState<EditSpec | null>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [tab, setTab] = useState<TabKey>("cut");
  const [transcript, setTranscript] = useState<Transcript>(null);
  const [music, setMusic] = useState<Music[]>([]);
  const [caps, setCaps] = useState<{ worker: string; transcribe: string }>({ worker: "none", transcribe: "off" });
  const [srcDur, setSrcDur] = useState(0);
  const [srcTime, setSrcTime] = useState(0);
  const [preview, setPreview] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [ytGuide, setYtGuide] = useState(false);
  const player = useRef<SourcePlayerHandle>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [frameW, setFrameW] = useState(300);

  const load = useCallback(async () => {
    const r = await roomFetch(`/api/shortform/studio/${id}${q}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
    setItem(d.item);
    setTranscript(d.transcript);
    return d.item as Detail;
  }, [id, q]);

  useEffect(() => {
    (async () => {
      try {
        const it = await load();
        setSpec(it.editSpec);
        setTitle(it.title);
        setDesc(it.description ?? "");
        const list = await roomFetch(`/api/shortform/studio${q}`).then((r) => r.json());
        setMusic(list.music ?? []);
        setCaps(list.capabilities ?? { worker: "none", transcribe: "off" });
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [load, q]);

  // 만드는 중이면 상태 확인
  useEffect(() => {
    if (item?.status !== "PROCESSING") return;
    const t = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [item?.status, load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [spec]);
  // 저장하지 않고 나가려 하면 확인
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const update = (fn: (s: EditSpec) => EditSpec) => {
    setSpec((s) => (s ? fn(structuredClone(s)) : s));
    setDirty(true);
  };
  const total = spec ? totalDuration(spec.segments) : 0;

  // 완성 영상 타임라인 시각(구간 미리보기 중)
  const outTime = useMemo(() => {
    if (!spec) return 0;
    let acc = 0;
    for (const s of spec.segments) {
      if (srcTime >= s.start && srcTime <= s.end) return acc + srcTime - s.start;
      acc += s.end - s.start;
    }
    return -1;
  }, [spec, srcTime]);

  // 구간 미리보기: 구간 끝에 닿으면 다음 구간으로
  const onTime = (t: number) => {
    setSrcTime(t);
    if (!preview || !spec) return;
    const idx = spec.segments.findIndex((s) => t >= s.start - 0.05 && t < s.end);
    if (idx === -1) {
      const next = spec.segments.find((s) => s.start > t);
      player.current?.seek((next ?? spec.segments[0]).start);
    } else if (t >= spec.segments[idx].end - 0.08) {
      const next = spec.segments[idx + 1] ?? spec.segments[0];
      player.current?.seek(next.start);
    }
  };
  const togglePreview = () => {
    if (!spec) return;
    if (preview && playing) {
      player.current?.pause();
      setPreview(false);
      return;
    }
    setPreview(true);
    player.current?.seek(spec.segments[0].start);
    player.current?.play();
  };

  const save = async (silent = false) => {
    if (!spec) return false;
    setSaving(true);
    try {
      const r = await roomFetch(`/api/shortform/studio/${id}${q}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, description: desc, editSpec: spec }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "저장하지 못했어요.");
      setDirty(false);
      if (!silent) setToast("저장했어요");
      return true;
    } catch (e) {
      setToast((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const render = async () => {
    if (!(await save(true))) return;
    try {
      const r = await roomFetch(`/api/shortform/studio/${id}/render${q}`, { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "영상 만들기를 시작하지 못했어요.");
      setToast("영상을 만들기 시작했어요. 보통 1~3분 걸려요.");
      await load();
    } catch (e) {
      setToast((e as Error).message);
      load().catch(() => {});
    }
  };
  const publish = async (on: boolean) => {
    const r = await roomFetch(`/api/shortform/studio/${id}/action${q}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: on ? "publish" : "unpublish" }) });
    const d = await r.json();
    if (!r.ok) return setToast(d.error || "바꾸지 못했어요.");
    setItem((it) => (it ? { ...it, isPublished: on } : it));
    setToast(on ? (admin ? "몰 숏폼에 공개했어요" : "셀러샵 숏폼 탭에 공개했어요") : "비공개로 바꿨어요");
  };

  if (error) return <Notice tone="rose">{error}</Notice>;
  if (!item || !spec)
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> 편집 화면을 여는 중…
      </p>
    );

  const duration = item.sourceDuration || srcDur;
  const scale = frameW / 1080;
  const showAt = preview ? outTime : -1;
  const subY = { bottom: 0.8, middle: 0.5, top: 0.18 }[spec.subtitles.position];

  return (
    <div className="space-y-4">
      {/* 상단 바 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link href={back} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-gray-200 text-gray-600" aria-label="목록으로">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <input
            value={title}
            onChange={(e) => (setTitle(e.target.value), setDirty(true))}
            maxLength={SHORTFORM_LIMITS.maxTitle}
            className="min-w-0 flex-1 rounded-lg border border-transparent px-2 py-1.5 text-lg font-bold text-gray-900 hover:border-gray-200 focus:border-brand-300 focus:outline-none"
            aria-label="숏폼 제목"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-gray-400">{saving ? "저장 중…" : dirty ? "저장 안 됨" : "저장됨"}</span>
          <button type="button" onClick={() => save()} disabled={saving || item.status === "PROCESSING"} className="inline-flex h-9 items-center gap-1 rounded-lg border border-gray-200 px-3 text-sm font-semibold text-gray-700 disabled:opacity-50">
            <Save className="h-4 w-4" /> 저장
          </button>
          <button type="button" onClick={render} disabled={item.status === "PROCESSING" || caps.worker === "none"} className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand-600 px-3 text-sm font-bold text-white disabled:opacity-50">
            {item.status === "PROCESSING" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {item.status === "PROCESSING" ? "만드는 중…" : item.status === "READY" ? "다시 만들기" : "영상 만들기"}
          </button>
        </div>
      </div>
      {caps.worker === "none" && <Notice tone="amber">영상 작업 공간이 아직 설정되지 않아 &apos;영상 만들기&apos;는 준비 중이에요. 편집 내용은 저장해 둘 수 있어요.</Notice>}
      {!admin && item.mallStatus === "APPROVED" && <Notice tone="blue">몰에 노출 중인 숏폼이에요. 영상을 다시 만들면 바뀐 영상으로 몰 노출 심사를 다시 받아요.</Notice>}
      {item.status === "FAILED" && <Notice tone="rose">영상 만들기에 실패했어요. {item.renderError ?? ""} 편집 내용을 확인하고 다시 만들어 주세요.</Notice>}

      {/* 완성 영상 */}
      {item.status === "READY" && item.videoUrl && (
        <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
          <video src={item.videoUrl} poster={item.coverUrl ?? undefined} controls playsInline className="h-48 w-[108px] rounded-xl bg-black object-cover" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm font-bold text-emerald-800">숏폼이 완성됐어요{item.durationSec ? ` (${Math.round(item.durationSec)}초)` : ""}</p>
            <div className="flex items-center gap-2">
              <Switch checked={item.isPublished} onChange={() => publish(!item.isPublished)} label="공개" />
              <span className="text-[12px] text-gray-700">{item.isPublished ? (admin ? "몰에 공개 중" : "셀러샵 숏폼 탭에 공개 중") : "비공개"}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={item.videoUrl} download className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-[12px] font-bold text-gray-800 shadow-sm">
                <Download className="h-3.5 w-3.5" /> 영상 다운로드
              </a>
              <button type="button" onClick={() => setYtGuide(true)} className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-[12px] font-bold text-rose-600 shadow-sm">
                <Youtube className="h-3.5 w-3.5" /> 내 YouTube에 올리기
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(260px,360px)_1fr]">
        {/* 미리보기 */}
        <div className="lg:sticky lg:top-20 lg:self-start">
          <div ref={frame} className="relative mx-auto aspect-[9/16] w-full max-w-[360px] overflow-hidden rounded-2xl bg-black shadow">
            <SourcePlayer
              ref={player}
              src={item.sourceUrl}
              className="h-full w-full"
              style={{ objectFit: spec.fit === "cover" ? "cover" : "contain", objectPosition: `${spec.cropX * 100}% 50%` }}
              muted={spec.sourceVolume === 0}
              onTime={onTime}
              onDuration={(d) => setSrcDur(d)}
              onPlayingChange={setPlaying}
            />
            {/* 텍스트·자막 미리보기(구간 미리보기 중 시간에 맞춰) */}
            {spec.texts.map((t) =>
              showAt < 0 || (showAt >= t.start && showAt <= t.end) ? (
                <Overlay key={t.id} x={t.x} y={t.y} size={t.size * scale} color={t.color} bg={t.bg} bold={t.bold} text={t.text} />
              ) : null,
            )}
            {spec.subtitles.enabled &&
              (() => {
                const it = showAt >= 0 ? spec.subtitles.items.find((s) => showAt >= s.start && showAt <= s.end) : spec.subtitles.items[0];
                return it ? <Overlay x={0.5} y={subY} size={spec.subtitles.size * scale} color={spec.subtitles.color} bg={spec.subtitles.bg} text={it.text} /> : null;
              })()}
            <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
              {preview ? `미리보기 ${tc(Math.max(0, outTime))} / ${tc(total)}` : `원본 ${tc(srcTime)}`}
            </div>
          </div>
          <div className="mx-auto mt-3 max-w-[360px] space-y-2">
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={0.1}
              value={Math.min(srcTime, duration || 0)}
              onChange={(e) => (setPreview(false), player.current?.seek(Number(e.target.value)))}
              className="w-full accent-brand-600"
              aria-label="원본 위치"
            />
            <div className="flex items-center justify-between text-[11px] text-gray-500">
              <span>{tc(srcTime)}</span>
              <span>원본 {tc(duration || 0)}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => (setPreview(false), playing ? player.current?.pause() : player.current?.play())}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-lg border border-gray-200 text-sm font-semibold"
              >
                {playing && !preview ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} 원본 재생
              </button>
              <button type="button" onClick={togglePreview} className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-lg bg-gray-900 text-sm font-bold text-white">
                {preview && playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} 구간 미리보기
              </button>
            </div>
            <p className={"text-center text-[12px] font-semibold " + (total > SHORTFORM_LIMITS.maxTotalSec ? "text-rose-600" : "text-gray-600")}>
              완성 길이 {tc(total)} / 최대 {SHORTFORM_LIMITS.maxTotalSec}초
            </p>
          </div>
        </div>

        {/* 편집 패널 */}
        <div className="min-w-0">
          <div className="flex gap-1 overflow-x-auto border-b border-gray-200 [scrollbar-width:none]">
            {TABS.map(([k, label, I]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={"-mb-px inline-flex shrink-0 items-center gap-1 border-b-2 px-3 py-2.5 text-[13px] font-semibold " + (tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-gray-400 hover:text-gray-600")}>
                <I className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
          <div className="pt-4">
            {tab === "cut" && <CutPanel spec={spec} update={update} srcTime={srcTime} duration={duration} seek={(t) => (setPreview(false), player.current?.seek(t))} item={item} q={q} />}
            {tab === "frame" && <FramePanel spec={spec} update={update} />}
            {tab === "subs" && <SubsPanel spec={spec} update={update} transcript={transcript} setTranscript={setTranscript} item={item} q={q} caps={caps} outTime={outTime} onToast={setToast} />}
            {tab === "text" && <TextPanel spec={spec} update={update} total={total} outTime={outTime} />}
            {tab === "music" && <MusicPanel spec={spec} update={update} music={music} />}
            {tab === "cover" && <CoverPanel spec={spec} update={update} total={total} outTime={outTime} />}
            {tab === "products" && <ProductsPanel item={item} setItem={setItem} q={q} admin={admin} outTime={outTime} total={total} onToast={setToast} />}
            {tab === "info" && (
              <div className="space-y-3">
                <label className="block text-[12px] font-semibold text-gray-700">설명</label>
                <textarea value={desc} onChange={(e) => (setDesc(e.target.value), setDirty(true))} maxLength={SHORTFORM_LIMITS.maxDescription} rows={5} className="w-full rounded-xl border border-gray-200 p-3 text-sm" placeholder="숏폼에 대한 짧은 소개 (YouTube에 올릴 때 설명으로 복사할 수 있어요)" />
                <p className="text-[11px] text-gray-400">
                  원본: {item.sourceType === "VOD" ? "자체 송출 방송 VOD" : "올린 영상"} · 공유 링크: {admin ? `/mall/shorts?watch=${item.shareCode}` : `/s/${item.shareCode}`}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {ytGuide && item.videoUrl && (
        <Modal title="내 YouTube에 숏폼 올리기" onClose={() => setYtGuide(false)}>
          <ol className="list-decimal space-y-2 pl-5 text-[13px] text-gray-700">
            <li>
              <a href={item.videoUrl} download className="font-bold text-brand-600 underline">
                영상 다운로드
              </a>
              로 숏폼 파일을 내려받아요.
            </li>
            <li>YouTube 앱에서 [+] → &apos;Shorts 만들기&apos; → 업로드를 누르거나, PC에서 YouTube 스튜디오의 &apos;만들기 → 동영상 업로드&apos;를 눌러요.</li>
            <li>아래 제목·설명을 복사해 붙여넣고 게시해요. (세로 영상·60초 이하는 Shorts로 올라가요)</li>
          </ol>
          <div className="mt-3 space-y-2">
            <CopyBox label="제목" value={title} onCopied={() => setToast("제목을 복사했어요")} />
            <CopyBox label="설명" value={`${desc ? desc + "\n\n" : ""}${typeof window !== "undefined" ? location.origin : ""}${admin ? `/mall/shorts?watch=${item.shareCode}` : `/s/${item.shareCode}`}`} onCopied={() => setToast("설명을 복사했어요")} />
          </div>
          <a href="https://studio.youtube.com" target="_blank" rel="noopener noreferrer" className="mt-4 flex h-11 items-center justify-center gap-1.5 rounded-xl bg-rose-600 text-sm font-bold text-white">
            <Youtube className="h-4 w-4" /> YouTube 스튜디오 열기
          </a>
        </Modal>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg">{toast}</div>}
    </div>
  );
}

function Overlay({ x, y, size, color, bg, bold, text }: { x: number; y: number; size: number; color: string; bg: string | null; bold?: boolean; text: string }) {
  return (
    <div
      className="pointer-events-none absolute max-w-[92%] -translate-x-1/2 -translate-y-1/2 whitespace-pre-wrap break-keep text-center leading-tight"
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        fontSize: Math.max(8, size),
        color,
        fontWeight: bold === false ? 600 : 800,
        background: bg ? `${bg}99` : undefined,
        padding: bg ? `${size * 0.18}px ${size * 0.3}px` : undefined,
        textShadow: bg ? undefined : "0 0 3px #000, 0 0 2px #000",
      }}
    >
      {text}
    </div>
  );
}

function CopyBox({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  return (
    <div className="rounded-xl border border-gray-200 p-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-gray-500">{label}</span>
        <button type="button" onClick={() => navigator.clipboard?.writeText(value).then(onCopied)} className="text-[11px] font-bold text-brand-600">
          복사
        </button>
      </div>
      <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[12px] text-gray-800">{value || "(비어 있음)"}</p>
    </div>
  );
}

function TimeInput({ value, onChange, max }: { value: number; onChange: (v: number) => void; max?: number }) {
  const [text, setText] = useState(tc(value));
  useEffect(() => setText(tc(value)), [value]);
  return (
    <input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parseTc(text);
        if (Number.isFinite(v) && v >= 0 && (max == null || v <= max + 0.5)) onChange(Math.round(v * 10) / 10);
        else setText(tc(value));
      }}
      className="h-9 w-20 rounded-lg border border-gray-200 px-2 text-center text-[13px] tabular-nums"
      aria-label="시간(분:초)"
    />
  );
}

type PanelProps = { spec: EditSpec; update: (fn: (s: EditSpec) => EditSpec) => void };

function CutPanel({ spec, update, srcTime, duration, seek, item, q }: PanelProps & { srcTime: number; duration: number; seek: (t: number) => void; item: Detail; q: string }) {
  const [ai, setAi] = useState<{ start: number; end: number; reasons: string[] }[] | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const total = totalDuration(spec.segments);
  const setSeg = (i: number, patch: Partial<{ start: number; end: number }>) =>
    update((s) => {
      const seg = { ...s.segments[i], ...patch };
      if (seg.end - seg.start < 0.5) seg.end = seg.start + 0.5;
      s.segments[i] = seg;
      return s;
    });
  const loadAi = async () => {
    if (!item.sourceId) return;
    setAiBusy(true);
    try {
      const r = await roomFetch(`/api/shortform/studio/highlights${q ? q + "&" : "?"}sourceType=${item.sourceType}&sourceId=${item.sourceId}&clip=30`);
      const d = await r.json();
      setAi(r.ok ? d.candidates : []);
    } finally {
      setAiBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-gray-500">원본에서 쓸 부분을 구간으로 골라요. 여러 구간을 순서대로 이어 붙여요. (최대 {SHORTFORM_LIMITS.maxSegments}구간, {SHORTFORM_LIMITS.maxTotalSec}초)</p>
      {spec.segments.map((s, i) => (
        <div key={i} className="rounded-xl border border-gray-100 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 text-[12px] font-bold text-gray-700">구간 {i + 1}</span>
            <TimeInput value={s.start} onChange={(v) => setSeg(i, { start: v })} max={duration || undefined} />
            <span className="text-gray-400">~</span>
            <TimeInput value={s.end} onChange={(v) => setSeg(i, { end: v })} max={duration || undefined} />
            <span className="text-[11px] text-gray-500">{(s.end - s.start).toFixed(1)}초</span>
            <div className="ml-auto flex gap-1">
              <IconBtn onClick={() => update((x) => (i > 0 && ([x.segments[i - 1], x.segments[i]] = [x.segments[i], x.segments[i - 1]]), x))} label="위로">
                <ArrowUp className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn onClick={() => update((x) => (i < x.segments.length - 1 && ([x.segments[i + 1], x.segments[i]] = [x.segments[i], x.segments[i + 1]]), x))} label="아래로">
                <ArrowDown className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn onClick={() => spec.segments.length > 1 && update((x) => (x.segments.splice(i, 1), x))} label="구간 삭제" danger>
                <Trash2 className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <SmallBtn onClick={() => setSeg(i, { start: Math.min(srcTime, s.end - 0.5) })}>지금 위치를 시작으로</SmallBtn>
            <SmallBtn onClick={() => setSeg(i, { end: Math.max(srcTime, s.start + 0.5) })}>지금 위치를 끝으로</SmallBtn>
            <SmallBtn onClick={() => seek(s.start)}>시작으로 이동</SmallBtn>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={spec.segments.length >= SHORTFORM_LIMITS.maxSegments || total >= SHORTFORM_LIMITS.maxTotalSec}
          onClick={() =>
            update((x) => {
              const start = Math.min(srcTime, Math.max(0, (duration || srcTime + 10) - 1));
              x.segments.push({ start, end: Math.min(duration || start + 10, start + Math.min(10, SHORTFORM_LIMITS.maxTotalSec - total)) });
              return x;
            })
          }
          className="inline-flex items-center gap-1 rounded-lg border border-brand-200 px-3 py-2 text-[12px] font-bold text-brand-700 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" /> 지금 위치부터 구간 추가
        </button>
        {item.sourceType === "VOD" && (
          <button type="button" onClick={loadAi} disabled={aiBusy} className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-3 py-2 text-[12px] font-bold text-violet-700">
            {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} AI 추천 구간
          </button>
        )}
      </div>
      {ai && (
        <div className="space-y-1.5 rounded-xl bg-violet-50/60 p-3">
          {ai.length === 0 && <p className="text-[12px] text-gray-500">추천할 구간을 찾지 못했어요.</p>}
          {ai.map((c, i) => (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <span className="font-bold text-violet-800">
                {tc(c.start)}~{tc(c.end)}
              </span>
              <span className="min-w-0 flex-1 truncate text-gray-600">{c.reasons.join(" · ")}</span>
              <SmallBtn onClick={() => update((x) => ((x.segments = [{ start: c.start, end: c.end }]), x))}>이 구간만 쓰기</SmallBtn>
              <SmallBtn
                onClick={() =>
                  update((x) => {
                    if (x.segments.length < SHORTFORM_LIMITS.maxSegments) x.segments.push({ start: c.start, end: c.end });
                    return x;
                  })
                }
              >
                추가
              </SmallBtn>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FramePanel({ spec, update }: PanelProps) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[12px] font-semibold text-gray-700">화면 맞춤 (세로 9:16)</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(
            [
              ["cover", "꽉 채우기", "가로 영상은 양옆을 잘라 세로로 채워요"],
              ["contain", "전체 보이기", "자르지 않고 위아래에 검은 여백을 둬요"],
            ] as const
          ).map(([k, label, d]) => (
            <button key={k} type="button" onClick={() => update((s) => ((s.fit = k), s))} className={"rounded-xl border p-3 text-left " + (spec.fit === k ? "border-brand-500 bg-brand-50" : "border-gray-200")}>
              <p className="text-[13px] font-bold">{label}</p>
              <p className="mt-0.5 text-[11px] text-gray-500">{d}</p>
            </button>
          ))}
        </div>
      </div>
      {spec.fit === "cover" && (
        <div>
          <p className="text-[12px] font-semibold text-gray-700">보여 줄 위치 (가로 영상일 때)</p>
          <input type="range" min={0} max={1} step={0.01} value={spec.cropX} onChange={(e) => update((s) => ((s.cropX = Number(e.target.value)), s))} className="mt-2 w-full accent-brand-600" />
          <div className="flex justify-between text-[11px] text-gray-400">
            <span>왼쪽</span>
            <span>가운데</span>
            <span>오른쪽</span>
          </div>
        </div>
      )}
    </div>
  );
}

function SubsPanel({ spec, update, transcript, setTranscript, item, q, caps, outTime, onToast }: PanelProps & { transcript: Transcript; setTranscript: (t: Transcript) => void; item: Detail; q: string; caps: { transcribe: string }; outTime: number; onToast: (s: string) => void }) {
  const [busy, setBusy] = useState(false);
  const st = spec.subtitles;
  const call = async (method: "GET" | "POST") => {
    if (!item.sourceId) return;
    setBusy(true);
    try {
      const url = `/api/shortform/studio/transcript${q}${method === "GET" ? `${q ? "&" : "?"}sourceType=${item.sourceType}&sourceId=${item.sourceId}` : ""}`;
      const r = await roomFetch(url, method === "POST" ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceType: item.sourceType, sourceId: item.sourceId }) } : undefined);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "음성 자막을 처리하지 못했어요.");
      setTranscript(d);
    } catch (e) {
      onToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const fill = () => {
    if (!transcript?.segments.length) return;
    const items = mapTranscriptToOutput(spec.segments, transcript.segments);
    update((s) => ((s.subtitles.items = items), (s.subtitles.enabled = true), s));
    onToast(items.length ? `자막 ${items.length}줄을 넣었어요` : "고른 구간에 말소리가 없어요");
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Switch checked={st.enabled} onChange={() => update((s) => ((s.subtitles.enabled = !s.subtitles.enabled), s))} label="자막 넣기" />
        <span className="text-[13px] font-semibold text-gray-700">자막 넣기</span>
      </div>
      <div className="rounded-xl border border-gray-100 bg-white p-3">
        <p className="text-[12px] font-semibold text-gray-700">음성으로 자막 자동 만들기</p>
        {caps.transcribe === "off" ? (
          <p className="mt-1 text-[11px] text-amber-600">음성 변환이 아직 설정되지 않았어요. 아래에서 직접 자막을 입력할 수 있어요.</p>
        ) : !transcript || transcript.status === "NONE" ? (
          <button type="button" onClick={() => call("POST")} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-[12px] font-bold text-white">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Captions className="h-3.5 w-3.5" />} 원본 음성 글자로 바꾸기
          </button>
        ) : transcript.status === "READY" ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-emerald-700">음성 자막 준비됨 ({transcript.segments.length}줄)</span>
            <button type="button" onClick={fill} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-[12px] font-bold text-white">
              <Wand2 className="h-3.5 w-3.5" /> 고른 구간에 맞춰 자막 채우기
            </button>
          </div>
        ) : transcript.status === "FAILED" || transcript.status === "OFF" ? (
          <div className="mt-2">
            <p className="text-[11px] text-rose-600">{transcript.error ?? "음성 변환에 실패했어요."}</p>
            {transcript.status === "FAILED" && <SmallBtn onClick={() => call("POST")}>다시 시도</SmallBtn>}
          </div>
        ) : (
          <div className="mt-2 flex items-center gap-2 text-[11px] text-gray-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> 음성을 글자로 바꾸는 중이에요(방송 길이에 따라 몇 분 걸려요).
            <SmallBtn onClick={() => call("GET")}>새로 확인</SmallBtn>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="글자 크기">
          <input type="range" min={28} max={90} value={st.size} onChange={(e) => update((s) => ((s.subtitles.size = Number(e.target.value)), s))} className="w-full accent-brand-600" />
        </Field>
        <Field label="글자 색">
          <input type="color" value={st.color} onChange={(e) => update((s) => ((s.subtitles.color = e.target.value.toUpperCase()), s))} className="h-9 w-full rounded" />
        </Field>
        <Field label="배경">
          <select value={st.bg ?? ""} onChange={(e) => update((s) => ((s.subtitles.bg = e.target.value || null), s))} className="h-9 w-full rounded-lg border border-gray-200 px-2 text-sm">
            <option value="">없음(테두리)</option>
            <option value="#000000">검정</option>
            <option value="#FFFFFF">흰색</option>
            <option value="#0050C8">파랑</option>
          </select>
        </Field>
        <Field label="위치">
          <select value={st.position} onChange={(e) => update((s) => ((s.subtitles.position = e.target.value as EditSpec["subtitles"]["position"]), s))} className="h-9 w-full rounded-lg border border-gray-200 px-2 text-sm">
            <option value="bottom">아래</option>
            <option value="middle">가운데</option>
            <option value="top">위</option>
          </select>
        </Field>
      </div>
      <div className="space-y-1.5">
        {st.items.map((it, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <TimeInput value={it.start} onChange={(v) => update((s) => ((s.subtitles.items[i].start = v), s))} />
            <TimeInput value={it.end} onChange={(v) => update((s) => ((s.subtitles.items[i].end = v), s))} />
            <input value={it.text} maxLength={SHORTFORM_LIMITS.maxSubtitleLength} onChange={(e) => update((s) => ((s.subtitles.items[i].text = e.target.value), s))} className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 px-2 text-[13px]" />
            <IconBtn onClick={() => update((s) => (s.subtitles.items.splice(i, 1), s))} label="자막 삭제" danger>
              <Trash2 className="h-3.5 w-3.5" />
            </IconBtn>
          </div>
        ))}
        <SmallBtn
          onClick={() =>
            update((s) => {
              const start = outTime >= 0 ? outTime : 0;
              s.subtitles.items.push({ start: +start.toFixed(1), end: +(start + 2.5).toFixed(1), text: "자막을 입력하세요" });
              s.subtitles.enabled = true;
              return s;
            })
          }
        >
          <Plus className="h-3 w-3" /> 자막 한 줄 추가
        </SmallBtn>
      </div>
    </div>
  );
}

function TextPanel({ spec, update, total, outTime }: PanelProps & { total: number; outTime: number }) {
  const add = () =>
    update((s) => {
      const start = outTime >= 0 ? +outTime.toFixed(1) : 0;
      s.texts.push({ id: "t" + Date.now().toString(36), text: "오늘만 특가", start, end: +Math.min(total, start + 3).toFixed(1) || 3, x: 0.5, y: 0.2, size: 72, color: "#FFFFFF", bg: "#0050C8", bold: true });
      return s;
    });
  const set = (i: number, patch: Partial<EditTextItem>) => update((s) => ((s.texts[i] = { ...s.texts[i], ...patch }), s));
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-gray-500">영상 위에 강조 문구를 넣어요. 시간은 완성 영상 기준이에요. (이모지는 영상에서 빠져요)</p>
      {spec.texts.map((t, i) => (
        <div key={t.id} className="space-y-2 rounded-xl border border-gray-100 bg-white p-3">
          <div className="flex items-center gap-2">
            <input value={t.text} maxLength={SHORTFORM_LIMITS.maxTextLength} onChange={(e) => set(i, { text: e.target.value })} className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 px-2 text-sm font-semibold" />
            <IconBtn onClick={() => update((s) => (s.texts.splice(i, 1), s))} label="텍스트 삭제" danger>
              <Trash2 className="h-3.5 w-3.5" />
            </IconBtn>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-gray-600">
            <span>시간</span>
            <TimeInput value={t.start} onChange={(v) => set(i, { start: v })} />
            <span>~</span>
            <TimeInput value={t.end} onChange={(v) => set(i, { end: v })} />
            <label className="ml-2 flex items-center gap-1">
              <input type="checkbox" checked={t.bold} onChange={(e) => set(i, { bold: e.target.checked })} /> 굵게
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Field label="가로 위치">
              <input type="range" min={0.1} max={0.9} step={0.01} value={t.x} onChange={(e) => set(i, { x: Number(e.target.value) })} className="w-full accent-brand-600" />
            </Field>
            <Field label="세로 위치">
              <input type="range" min={0.06} max={0.94} step={0.01} value={t.y} onChange={(e) => set(i, { y: Number(e.target.value) })} className="w-full accent-brand-600" />
            </Field>
            <Field label="크기">
              <input type="range" min={24} max={140} value={t.size} onChange={(e) => set(i, { size: Number(e.target.value) })} className="w-full accent-brand-600" />
            </Field>
            <Field label="글자 색">
              <input type="color" value={t.color} onChange={(e) => set(i, { color: e.target.value.toUpperCase() })} className="h-9 w-full rounded" />
            </Field>
            <Field label="배경">
              <select value={t.bg ?? ""} onChange={(e) => set(i, { bg: e.target.value || null })} className="h-9 w-full rounded-lg border border-gray-200 px-2 text-sm">
                <option value="">없음</option>
                <option value="#0050C8">파랑</option>
                <option value="#E11D48">빨강</option>
                <option value="#000000">검정</option>
                <option value="#FFFFFF">흰색</option>
              </select>
            </Field>
          </div>
        </div>
      ))}
      <button type="button" disabled={spec.texts.length >= SHORTFORM_LIMITS.maxTexts} onClick={add} className="inline-flex items-center gap-1 rounded-lg border border-brand-200 px-3 py-2 text-[12px] font-bold text-brand-700 disabled:opacity-40">
        <Plus className="h-3.5 w-3.5" /> 텍스트 추가
      </button>
    </div>
  );
}

function MusicPanel({ spec, update, music }: PanelProps & { music: Music[] }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const listen = (m: Music) => {
    if (playingId === m.id) {
      audio.current?.pause();
      return setPlayingId(null);
    }
    audio.current?.pause();
    audio.current = new Audio(m.url);
    audio.current.volume = 0.6;
    audio.current.play().catch(() => {});
    audio.current.onended = () => setPlayingId(null);
    setPlayingId(m.id);
  };
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={`원본 소리 크기 ${Math.round(spec.sourceVolume * 100)}%`}>
          <input type="range" min={0} max={1} step={0.05} value={spec.sourceVolume} onChange={(e) => update((s) => ((s.sourceVolume = Number(e.target.value)), s))} className="w-full accent-brand-600" />
        </Field>
        <Field label={`배경음악 크기 ${spec.music ? Math.round(spec.music.volume * 100) + "%" : "-"}`}>
          <input type="range" min={0} max={1} step={0.05} disabled={!spec.music} value={spec.music?.volume ?? 0.3} onChange={(e) => update((s) => (s.music && (s.music.volume = Number(e.target.value)), s))} className="w-full accent-brand-600" />
        </Field>
      </div>
      <p className="text-[12px] text-gray-500">저작권 걱정 없는 무료 음악만 쓸 수 있어요. (최고관리자가 고른 음악 목록)</p>
      <div className="space-y-1.5">
        <label className={"flex items-center gap-3 rounded-xl border p-3 " + (!spec.music ? "border-brand-500 bg-brand-50" : "border-gray-100")}>
          <input type="radio" checked={!spec.music} onChange={() => update((s) => ((s.music = null), s))} />
          <span className="text-[13px] font-semibold">배경음악 없음</span>
        </label>
        {music.length === 0 && <p className="rounded-xl bg-gray-50 p-4 text-center text-[12px] text-gray-500">아직 등록된 음악이 없어요.</p>}
        {music.map((m) => (
          <label key={m.id} className={"flex items-center gap-3 rounded-xl border p-3 " + (spec.music?.id === m.id ? "border-brand-500 bg-brand-50" : "border-gray-100")}>
            <input type="radio" checked={spec.music?.id === m.id} onChange={() => update((s) => ((s.music = { id: m.id, volume: s.music?.volume ?? 0.3 }), s))} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{m.title}</span>
              <span className="text-[11px] text-gray-500">{[m.artist, m.mood].filter(Boolean).join(" · ") || "무료 음악"}</span>
            </span>
            <button type="button" onClick={(e) => (e.preventDefault(), listen(m))} className="grid h-8 w-8 place-items-center rounded-full bg-white shadow-sm" aria-label="미리 듣기">
              {playingId === m.id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
          </label>
        ))}
      </div>
    </div>
  );
}

function CoverPanel({ spec, update, total, outTime }: PanelProps & { total: number; outTime: number }) {
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-gray-500">완성 영상의 한 장면을 표지(썸네일)로 써요. 셀러샵·몰 카드에 보이는 이미지예요.</p>
      <Field label={`표지 장면 ${tc(spec.coverAt)}`}>
        <input type="range" min={0} max={Math.max(0.1, total - 0.1)} step={0.1} value={Math.min(spec.coverAt, total)} onChange={(e) => update((s) => ((s.coverAt = Number(e.target.value)), s))} className="w-full accent-brand-600" />
      </Field>
      <SmallBtn onClick={() => outTime >= 0 && update((s) => ((s.coverAt = +outTime.toFixed(1)), s))}>구간 미리보기 중인 지금 장면을 표지로</SmallBtn>
      <p className="text-[11px] text-gray-400">영상을 만들면 이 장면으로 표지가 만들어져요.</p>
    </div>
  );
}

function ProductsPanel({ item, setItem, q, admin, outTime, total, onToast }: { item: Detail; setItem: (fn: (d: Detail | null) => Detail | null) => void; q: string; admin: boolean; outTime: number; total: number; onToast: (s: string) => void }) {
  const [rows, setRows] = useState(item.products.map((p) => ({ ...p, wanted: p.discountRate ? String(p.discountRate) : "", cost: p.costPrice != null ? String(p.costPrice) : "" })));
  const [tab, setTab] = useState<"SHOP" | "DIRECT" | "MALL">(admin ? "MALL" : "SHOP");
  const [qText, setQText] = useState("");
  const [results, setResults] = useState<{ kind: string; productId: string; name: string; thumbnail: string | null; price: number; note: string | null }[]>([]);
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const search = useCallback(async () => {
    const r = await roomFetch(`/api/shortform/studio/products${q}${q ? "&" : "?"}tab=${tab}&q=${encodeURIComponent(qText)}`);
    const d = await r.json().catch(() => ({}));
    setResults(d.items ?? []);
  }, [q, tab, qText]);
  useEffect(() => {
    const t = setTimeout(search, 250);
    return () => clearTimeout(t);
  }, [search]);
  const add = (p: (typeof results)[number]) => {
    if (rows.some((r) => r.kind === p.kind && r.productId === p.productId)) return;
    if (rows.length >= SHORTFORM_LIMITS.maxProducts) return onToast(`상품은 최대 ${SHORTFORM_LIMITS.maxProducts}개까지 연결할 수 있어요.`);
    setRows((r) => [
      ...r,
      {
        itemId: "new" + p.productId, kind: p.kind as ShortFormProductView["kind"], productId: p.productId, name: p.name, thumbnail: p.thumbnail, price: p.price, salePrice: p.price, discountRate: 0,
        maxDiscount: 0, discountBlockedReason: "저장하면 할인 가능 범위를 계산해요.", priceModel: p.kind === "MALL" ? "MALL" : p.kind === "DIRECT" ? "SELLER_OWN" : "SUPPLY", costPrice: null, showAtSec: null,
        soldOut: false, available: true, hasOptions: false, wanted: "", cost: "",
      },
    ]);
    setChanged(true);
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await roomFetch(`/api/shortform/studio/${item.id}/products${q}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ products: rows.map((r) => ({ kind: r.kind, productId: r.productId, discountRate: r.wanted, costPrice: r.cost === "" ? null : r.cost, showAtSec: r.showAtSec })) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "저장하지 못했어요.");
      const saved: ShortFormProductView[] = d.products;
      setRows(saved.map((p) => ({ ...p, wanted: p.discountRate ? String(p.discountRate) : "", cost: p.costPrice != null ? String(p.costPrice) : "" })));
      setItem((it) => (it ? { ...it, products: saved } : it));
      setChanged(false);
      const capped = saved.find((p, i) => Number(rows[i]?.wanted || 0) > p.discountRate);
      onToast(capped ? `저장했어요. '${capped.name}' 할인율은 마진 범위(최대 ${capped.maxDiscount}%)로 맞췄어요.` : "상품을 저장했어요");
    } catch (e) {
      onToast((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-4">
      <p className="text-[12px] text-gray-500">
        {admin
          ? "몰 숏폼에는 몰 상품을 연결해요. 몰 회원가로 판매돼요."
          : "숏폼에서는 평소 판매가로 팔고, 숏폼 전용 할인을 정할 수 있어요. 할인은 내 마진 안에서만 정할 수 있어요. (몰에 노출하려면 몰 상품도 연결해 주세요)"}
      </p>
      <div className="space-y-2">
        {rows.length === 0 && <p className="rounded-xl bg-gray-50 p-4 text-center text-[12px] text-gray-500">아직 연결한 상품이 없어요. 아래에서 찾아 추가해 주세요.</p>}
        {rows.map((r, i) => {
          const sale = Number(r.wanted) > 0 && r.maxDiscount > 0 ? Math.min(Number(r.wanted), r.maxDiscount) : 0;
          return (
            <div key={r.kind + r.productId} className="rounded-xl border border-gray-100 bg-white p-3">
              <div className="flex items-center gap-3">
                <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                  {r.thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.thumbnail} alt="" className="h-full w-full object-cover" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{r.name}</p>
                  <p className="text-[11px] text-gray-500">
                    {r.kind === "MALL" ? "몰 상품" : r.kind === "DIRECT" ? "일반상품" : r.priceModel === "COMMISSION" ? "수수료 상품" : r.priceModel === "SELLER_OWN" ? "내 상품" : "브랜드 상품"} · 평소 {won(r.price)}
                    {sale > 0 && <b className="ml-1 text-rose-600">→ {won(r.price - Math.floor((Math.floor(r.price) * sale) / 100))}</b>}
                  </p>
                  {!r.available && <p className="text-[11px] text-rose-600">판매 중이 아니라 숏폼에 보이지 않아요.</p>}
                </div>
                <IconBtn onClick={() => (setRows((x) => x.filter((_, k) => k !== i)), setChanged(true))} label="연결 해제" danger>
                  <Trash2 className="h-3.5 w-3.5" />
                </IconBtn>
              </div>
              {r.kind !== "MALL" && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px]">
                  {r.priceModel === "SELLER_OWN" && (
                    <label className="flex items-center gap-1">
                      원가
                      <input value={r.cost} inputMode="numeric" onChange={(e) => (setRows((x) => x.map((y, k) => (k === i ? { ...y, cost: e.target.value.replace(/[^0-9]/g, "") } : y))), setChanged(true))} className="h-8 w-24 rounded-lg border border-gray-200 px-2 text-right" placeholder="원" />
                    </label>
                  )}
                  <label className="flex items-center gap-1">
                    숏폼 할인
                    <input
                      value={r.wanted}
                      inputMode="decimal"
                      disabled={r.priceModel === "COMMISSION"}
                      onChange={(e) => (setRows((x) => x.map((y, k) => (k === i ? { ...y, wanted: e.target.value.replace(/[^0-9.]/g, "") } : y))), setChanged(true))}
                      className="h-8 w-16 rounded-lg border border-gray-200 px-2 text-right disabled:bg-gray-50"
                      placeholder="0"
                    />
                    %
                  </label>
                  <span className="text-[11px] text-gray-500">{r.maxDiscount > 0 ? `최대 ${r.maxDiscount}%까지` : r.discountBlockedReason}</span>
                </div>
              )}
              <div className="mt-2 flex items-center gap-2 text-[12px]">
                <span className="text-gray-600">상품 카드 강조 시점</span>
                <TimeInput value={r.showAtSec ?? 0} onChange={(v) => (setRows((x) => x.map((y, k) => (k === i ? { ...y, showAtSec: Math.min(v, total) } : y))), setChanged(true))} />
                <SmallBtn onClick={() => outTime >= 0 && (setRows((x) => x.map((y, k) => (k === i ? { ...y, showAtSec: +outTime.toFixed(1) } : y))), setChanged(true))}>지금 시각</SmallBtn>
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" onClick={save} disabled={saving || !changed} className="inline-flex h-10 items-center gap-1 rounded-lg bg-brand-600 px-4 text-sm font-bold text-white disabled:opacity-40">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} 상품 저장
      </button>
      <div className="rounded-xl border border-gray-100 bg-white p-3">
        <div className="flex flex-wrap gap-1">
          {(admin ? (["MALL"] as const) : (["SHOP", "DIRECT", "MALL"] as const)).map((k) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={"rounded-full px-3 py-1.5 text-[12px] font-semibold " + (tab === k ? "bg-brand-600 text-white tone-on" : "bg-gray-100 text-gray-600")}>
              {k === "SHOP" ? "셀러샵 상품" : k === "DIRECT" ? "일반상품" : "몰 상품"}
            </button>
          ))}
        </div>
        <label className="mt-2 flex h-10 items-center gap-2 rounded-lg border border-gray-200 px-3">
          <Search className="h-4 w-4 text-gray-400" />
          <input value={qText} onChange={(e) => setQText(e.target.value)} placeholder="상품 이름으로 찾기" className="min-w-0 flex-1 text-sm outline-none" />
        </label>
        <div className="mt-2 max-h-72 divide-y divide-gray-50 overflow-y-auto">
          {results.length === 0 && <p className="py-4 text-center text-[12px] text-gray-400">상품이 없어요</p>}
          {results.map((p) => {
            const linked = rows.some((r) => r.kind === p.kind && r.productId === p.productId);
            return (
              <div key={p.kind + p.productId} className="flex items-center gap-2 py-2">
                <span className="h-9 w-9 shrink-0 overflow-hidden rounded bg-gray-100">
                  {p.thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.thumbnail} alt="" className="h-full w-full object-cover" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold">{p.name}</span>
                  <span className="text-[11px] text-gray-500">
                    {won(p.price)}
                    {p.note ? ` · ${p.note}` : ""}
                  </span>
                </span>
                <SmallBtn onClick={() => add(p)} disabled={linked}>
                  {linked ? "연결됨" : "추가"}
                </SmallBtn>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold text-gray-600">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}
function SmallBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-40">
      {children}
    </button>
  );
}
function IconBtn({ children, onClick, label, danger }: { children: React.ReactNode; onClick: () => void; label: string; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={"grid h-8 w-8 place-items-center rounded-lg border " + (danger ? "border-rose-100 text-rose-500" : "border-gray-200 text-gray-500")}>
      {children}
    </button>
  );
}
