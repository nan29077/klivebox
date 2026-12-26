"use client";
import { useState, useEffect, useRef, useMemo, type PointerEvent } from "react";
import { Camera, RotateCcw, X, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import PurchaseAlertContent from "@/components/shared/PurchaseAlertContent";
import StickerMotion from "@/components/shared/StickerMotion";
import { motions, speeds, type AlertShape, type Motion } from "@/lib/stickerMotion";
import {
  defaultCrop,
  paintSticker,
  palettes,
  templates,
  surface,
  hasCutout,
  groupOf,
  type Portrait,
  type Crop,
} from "@/lib/stickerStudio";

type Draft = { file: File; crop: Crop };
function draftStore(id: string, value?: Draft | null): Promise<Draft | undefined> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("klivebox-sticker-drafts", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("drafts");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction("drafts", value === undefined ? "readonly" : "readwrite"),
        store = tx.objectStore("drafts");
      const task = value === undefined ? store.get(id) : value ? store.put(value, id) : store.delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve(value === undefined ? task.result : value || undefined);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
const chip = (active: boolean) =>
  "rounded-xl border py-2.5 font-semibold text-xs break-keep " +
  (active ? "border-brand-500 text-brand-700 bg-brand-50" : "border-gray-200 text-gray-600 bg-white hover:bg-gray-50");
export function MotionPicker({ value, onChange }: { value: Motion; onChange: (m: Motion) => void }) {
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="mb-2 text-sm font-bold">움직임 효과</legend>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
          {motions.map(([id, name]) => (
            <button
              type="button"
              key={id}
              className={chip(value.motion === id)}
              aria-pressed={value.motion === id}
              onClick={() => onChange({ motion: id, speed: value.speed })}
            >
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      {value.motion !== "none" && (
        <fieldset className="flex items-center gap-2">
          <legend className="sr-only">움직임 속도</legend>
          <span className="text-xs text-gray-500">속도</span>
          {speeds.map((label, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={value.speed === i}
              className={chip(value.speed === i) + " flex-1"}
              onClick={() => onChange({ motion: value.motion, speed: i })}
            >
              {label}
            </button>
          ))}
        </fieldset>
      )}
    </div>
  );
}

type Props = { sellerId: string; motion: Motion; shape: AlertShape; busy: boolean; onSave: (id: string, m: Motion) => Promise<boolean> };
export default function StickerStudio(props: Props) {
  const [draft, setDraft] = useState<Draft>();
  const [opened, open] = useState<Draft>();
  const [keep, setKeep] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  useEffect(() => {
    let ok = true;
    draftStore(props.sellerId)
      .then((d) => {
        if (ok) setDraft(d);
      })
      .catch(() => {});
    return () => {
      ok = false;
    };
  }, [props.sellerId]);
  async function store(d: Draft | null) {
    try {
      setDraft(await draftStore(props.sellerId, d));
    } catch {
      toast.error("이 브라우저에서는 원본을 보관하거나 삭제할 수 없어요.");
    }
  }
  return (
    <div className="space-y-2">
      <h4 className="font-bold text-sm text-gray-900">내 사진 스티커</h4>
      <p className="text-xs leading-relaxed text-gray-500">
        셀러 사진으로 구매 감사 스티커를 만드세요. 얼굴 위치를 맞추고 배경을 지우거나 액자에 담을 수 있어요. 본인
        사진이나 사용할 권리가 있는 사진만 올려 주세요.
      </p>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          if (file.size > 30 * 1024 * 1024 || !/^image\/(jpeg|png|webp|avif)$/.test(file.type)) {
            toast.error("30MB 이하의 JPG, PNG, WEBP, AVIF 사진을 선택해 주세요.");
            return;
          }
          setKeep(false);
          open({ file, crop: defaultCrop });
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button icon={<Camera size={16} />} disabled={props.busy} onClick={() => input.current?.click()}>
          사진 올리기
        </Button>
        {draft && (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setKeep(true);
                open(draft);
              }}
            >
              이어서 편집
            </Button>
            <button type="button" className="text-xs text-gray-500 underline" onClick={() => void store(null)}>
              이 기기의 원본 삭제
            </button>
          </>
        )}
      </div>
      {opened && (
        <Editor {...props} entry={opened} keep={keep} setKeep={setKeep} close={() => open(undefined)} store={store} />
      )}
    </div>
  );
}

function Editor({
  entry,
  keep,
  setKeep,
  close,
  store,
  motion,
  shape,
  onSave,
}: Props & {
  entry: Draft;
  keep: boolean;
  setKeep: (b: boolean) => void;
  close: () => void;
  store: (d: Draft | null) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<{ image: HTMLImageElement; transparent: boolean }>();
  const [crop, change] = useState(entry.crop);
  const [portrait, setPortrait] = useState<Portrait>({});
  const [analyzing, analyze] = useState(true);
  const group = groupOf(crop.template);
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    analyze(true);
    import("@/lib/stickerPhoto")
      .then(({ inspectPhoto }) => inspectPhoto(source.image, source.transparent, () => cancelled))
      .then((data) => {
        if (!cancelled) setPortrait(data);
      })
      .catch(() => {
        if (!cancelled) setPortrait({});
      })
      .finally(() => {
        if (!cancelled) analyze(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source]);
  const reset = (fit: Crop["fit"]) => {
    setPreview("");
    change((p) => ({ ...p, fit, x: 0, y: 0, zoom: 1 }));
  };
  const pick = (template: number) => {
    setPreview("");
    change((p) => ({
      ...p,
      template,
      color: templates[template][2],
      ...(p.fit === "cover" || !p.fit ? {} : { zoom: 1, x: 0, y: 0 }),
    }));
  };
  const [m, setMotion] = useState<Motion>(motion);
  const [preview, setPreview] = useState(""),
    [saving, setSaving] = useState(false),
    [moving, setMoving] = useState(false);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const toast = useToast();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const url = URL.createObjectURL(entry.file),
      image = new Image();
    image.onload = () => setSource({ image, transparent: hasCutout(image) });
    image.onerror = () => {
      toast.error("사진을 열 수 없어요. 다른 사진으로 시도해 주세요.");
      el.close();
    };
    image.src = url;
    return () => {
      image.onload = image.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [entry.file, toast]);
  const thumbs = useMemo(
    () =>
      !source
        ? []
        : templates.map(([, , color], template) => {
            if (groupOf(template) !== group) return "";
            const c = surface(164);
            paintSticker(
              c,
              source.image,
              { ...defaultCrop, template, color, fit: crop.fit, isolate: crop.isolate },
              source.transparent,
              portrait,
            );
            return c.toDataURL("image/webp", 0.88);
          }),
    [crop.fit, crop.isolate, group, source, portrait],
  );
  useEffect(() => {
    if (!source || !canvas.current) return;
    const c = canvas.current;
    const raf = requestAnimationFrame(() => {
      paintSticker(c, source.image, crop, source.transparent, portrait);
      if (preview) setPreview(c.toDataURL("image/webp", 0.92));
    });
    return () => cancelAnimationFrame(raf);
  }, [source, crop, preview, portrait]);
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    setPreview("");
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    setMoving(true);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const k = 512 / e.currentTarget.clientWidth,
      dx = (e.clientX - d.x) * k,
      dy = (e.clientY - d.y) * k;
    d.x = e.clientX;
    d.y = e.clientY;
    const clamp = (v: number) => Math.max(-180, Math.min(180, v));
    change((p) => ({ ...p, x: clamp(p.x + dx), y: clamp(p.y + dy) }));
  }
  async function save() {
    if (!source || !canvas.current || saving || analyzing) return;
    setSaving(true);
    try {
      const c = canvas.current;
      paintSticker(c, source.image, crop, source.transparent, portrait);
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/webp", 0.95));
      if (!blob) throw Error("스티커를 만들 수 없어요.");
      const fd = new FormData();
      fd.append("file", blob, blob.type === "image/webp" ? "sticker.webp" : "sticker.png");
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data.urls?.[0]) throw Error(data.error || "사진 업로드에 실패했어요.");
      if (await onSave("photo:" + data.urls[0], m)) {
        if (keep) await store({ file: entry.file, crop });
        else if (entry.crop !== defaultCrop) await store(null);
        close();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장에 실패했어요.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      className="w-[min(94vw,580px)] rounded-3xl bg-white text-gray-900 backdrop:bg-slate-950/60 p-0 max-h-[94dvh] overflow-y-auto overscroll-contain"
      aria-label="내 사진 스티커 만들기"
      ref={dialog}
      onCancel={(e) => {
        if (saving) e.preventDefault();
      }}
      onClose={close}
    >
      <fieldset disabled={saving} className="min-w-0">
        <div className="sticky top-0 z-10 bg-white p-3 pb-0 [@media(max-height:550px)]:static">
          <div className="mb-2 flex items-center justify-between px-1">
            <h3 className="text-base font-bold">내 사진 스티커 만들기</h3>
            <button className="grid h-10 w-10 place-items-center rounded-full bg-slate-50" aria-label="닫기" onClick={close}>
              <X size={21} />
            </button>
          </div>
          <div
            className={
              "relative grid place-items-center overflow-hidden rounded-2xl p-2 " +
              (preview ? "bg-[#101f42]" : "bg-gradient-to-br from-[#ebf3ff] via-[#f0efff] to-[#ffeef5]")
            }
          >
            <div
              className={
                "aspect-square w-[clamp(108px,21dvh,206px)] max-w-full touch-none cursor-grab active:cursor-grabbing " +
                (preview ? "invisible" : "")
              }
              onPointerDown={down}
              onPointerMove={move}
              onLostPointerCapture={() => {
                drag.current = null;
                setMoving(false);
              }}
            >
              <StickerMotion settings={moving ? { motion: "none", speed: 1 } : m}>
                <canvas
                  width="512"
                  height="512"
                  ref={canvas}
                  className="block w-full"
                  aria-label="움직여서 사진 위치 조절"
                />
              </StickerMotion>
            </div>
            {preview && (
              <div className="absolute inset-x-2">
                <PurchaseAlertContent
                  settings={m}
                  purchase={{ name: "송이팬", product: "소프트 니트 가디건" }}
                  sticker={preview}
                  shape={shape}
                  preview
                />
              </div>
            )}
          </div>
          <div className="flex justify-between py-2 text-[11px] text-gray-600 gap-1">
            <span>
              {preview
                ? "구매 감사 알림"
                : analyzing
                  ? "이 기기에서 얼굴과 윤곽을 확인 중…"
                  : crop.fit === "face"
                    ? portrait.face
                      ? "얼굴 맞춤 · 끌어서 조정하세요"
                      : "얼굴을 찾지 못해 전체를 담았어요"
                    : "사진을 끌어 위치를 조정하세요."}
            </span>
            <button
              className="font-bold text-brand-700"
              type="button"
              disabled={!source}
              onClick={() => setPreview(preview ? "" : canvas.current!.toDataURL())}
            >
              {preview ? "사진 위치 조절" : "알림으로 미리보기"}
            </button>
          </div>
        </div>
        <div className="space-y-4 px-4 py-2">
          <div className="grid grid-cols-3 gap-1.5" aria-label="사진 맞추기">
            {(["face", "whole", "cover"] as const).map((mode, i) => (
              <button
                type="button"
                key={mode}
                aria-pressed={(crop.fit ?? "cover") === mode}
                className={chip((crop.fit ?? "cover") === mode)}
                onClick={() => reset(mode)}
              >
                {["얼굴 맞춤", "사진 전체", "꽉 채우기"][i]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span>크기</span>
            <input
              className="h-10 min-w-0 flex-1 accent-brand-600"
              aria-label="사진 크기"
              type="range"
              min=".35"
              max="5"
              step=".01"
              value={crop.zoom}
              onChange={(e) => {
                setPreview("");
                change({ ...crop, zoom: +e.target.value });
              }}
            />
            <span className="tabular-nums">{Math.round(crop.zoom * 100)}%</span>
            <button aria-label="위치와 크기 초기화" onClick={() => reset("face")}>
              <RotateCcw size={16} />
            </button>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2 text-sm font-bold">
              <span>
                디자인 <span className="ml-1 text-brand-600">{templates[crop.template][1]}</span>
              </span>
              <span className="text-xs font-medium text-gray-500">전체 {templates.length}종</span>
            </div>
            <div className="mb-2 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {["칼선 스티커", "사진 액자", "클래식"].map((name) => (
                <button
                  key={name}
                  type="button"
                  className={
                    "rounded-lg py-2 text-xs font-bold " +
                    (group === name ? "bg-white text-brand-700 shadow-sm" : "text-slate-500")
                  }
                  aria-pressed={group === name}
                  onClick={() => {
                    if (name !== group) pick(templates.findIndex((_, i) => groupOf(i) === name));
                  }}
                >
                  {name} {templates.filter((_, i) => groupOf(i) === name).length}
                </button>
              ))}
            </div>
            {group === "칼선 스티커" && (
              <div className="mb-2 rounded-xl bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-900">
                {source?.transparent ? (
                  "투명한 사진의 윤곽을 따라 흰 테두리를 둘렀어요."
                ) : analyzing ? (
                  "인물 윤곽을 확인하고 있어요."
                ) : portrait.subject ? (
                  <label className="flex gap-2 items-center">
                    <input
                      type="checkbox"
                      checked={crop.isolate !== false}
                      onChange={(e) => change({ ...crop, isolate: e.target.checked })}
                    />
                    배경 지우고 인물 윤곽에 맞추기
                  </label>
                ) : (
                  "인물 윤곽이 뚜렷하지 않아 사진을 그대로 사용해요. 투명 PNG도 사용할 수 있어요."
                )}
              </div>
            )}
            <div className={"grid gap-1.5 " + (group === "클래식" ? "grid-cols-5" : "grid-cols-3 sm:grid-cols-4")}>
              {templates.map(([id, name], i) =>
                groupOf(i) !== group ? null : (
                  <button
                    key={id}
                    aria-label={name}
                    aria-pressed={i === crop.template}
                    className={chip(i === crop.template) + " relative aspect-square !p-0.5"}
                    onClick={() => pick(i)}
                  >
                    {thumbs[i] && <img className="w-full" alt="" width="164" height="164" src={thumbs[i]} />}
                    {group !== "클래식" && <span className="block pb-1 text-[10px]">{name}</span>}
                    {i === crop.template && (
                      <Check
                        className="absolute top-0.5 right-0.5 rounded-full bg-brand-600 p-0.5 text-white"
                        size={15}
                      />
                    )}
                  </button>
                ),
              )}
            </div>
          </div>
          <div className="flex gap-2 items-center justify-between">
            <span className="text-xs font-bold">장식 색</span>
            {palettes.map(([label, color], i) => (
              <button
                key={label}
                aria-label={label}
                aria-pressed={crop.color === i}
                className={
                  "rounded-full border h-7 w-7 sm:h-9 sm:w-9 " +
                  (crop.color === i ? "ring-2 ring-offset-2 ring-brand-600" : "")
                }
                style={{ backgroundColor: color }}
                onClick={() => change({ ...crop, color: i })}
              />
            ))}
          </div>
          <MotionPicker value={m} onChange={setMotion} />
          <p className="text-[11px] text-gray-500">
            완성된 스티커만 업로드해요. 본인 사진이나 사용할 권리가 있는 사진만 올려 주세요.
          </p>
        </div>
        <div className="sticky bottom-0 bg-white p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] border-t">
          <label className="mb-2 flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              className="w-4 h-4 shrink-0 accent-brand-600"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
            />
            이 브라우저에 원본과 편집 정보 보관
          </label>
          <Button className="w-full" onClick={save} loading={saving} disabled={!source || analyzing}>
            이 스티커로 저장
          </Button>
        </div>
      </fieldset>
    </dialog>
  );
}
