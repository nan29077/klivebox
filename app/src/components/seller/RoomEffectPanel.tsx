"use client";
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useRef, useState } from "react";
import { EffectScene, Motif } from "@/components/live/RoomEffect";
import { categories, durations, durationLabel, roomEffects, strengths, type RoomEffect } from "@/lib/live/roomEffects";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type Show = { id: string; title: string; status: string };
export default function RoomEffectPanel({ shows }: { shows: Show[] }) {
  const [chosen, choose] = useState("");
  const live = shows.find((s) => s.id === chosen) ?? shows[0];
  return (
    <div className="space-y-3">
      {shows.length > 0 && (
        <select
          className="input-field w-full min-w-0"
          aria-label="효과 적용 방송"
          value={live.id}
          onChange={(e) => choose(e.target.value)}
        >
          {shows.map((s) => (
            <option key={s.id} value={s.id}>
              {s.status === "LIVE" ? "방송 중" : "예정"} · {s.title}
            </option>
          ))}
        </select>
      )}
      <Controls key={live?.id} live={live} />
    </div>
  );
}
function Controls({ live }: { live?: Show }) {
  const toast = useToast();
  const [active, setActive] = useState<RoomEffect | null>(null);
  const [category, select] = useState(0),
    [id, pick] = useState("snow"),
    [level, setLevel] = useState(1),
    [seconds, setSeconds] = useState(0);
  const [lobby, setLobby] = useState(false),
    [busy, setBusy] = useState(false),
    [now, setNow] = useState(Date.now);
  const [error, setError] = useState(false);
  const seq = useRef(0);
  const liveId = live?.id;
  const current = active && (!active.until || active.until > now) ? roomEffects.find((d) => d.id === active.id) : null;
  const def = roomEffects.find((d) => d.id === id)!;
  const initial = useRef(true);
  useEffect(() => {
    if (!liveId || busy) return;
    let cancelled = false;
    async function load() {
      const token = ++seq.current;
      try {
        const res = await roomFetch("/api/live/room-effect?liveId=" + encodeURIComponent(liveId!), { cache: "no-store" });
        if (!res.ok) throw Error();
        const d = await res.json();
        if (cancelled || seq.current !== token) return;
        setError(false);
        setActive(d.effect);
        setNow(d.serverTime);
        if (initial.current && d.effect) {
          const v = roomEffects.find((v) => v.id === d.effect.id);
          if (v) {
            pick(v.id);
            select(v.category);
            setLevel(d.effect.level);
          }
        }
        initial.current = false;
      } catch {
        if (!cancelled) setError(true);
      }
    }
    void load();
    const t = setInterval(load, 8000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [liveId, busy]);
  useEffect(() => {
    if (!active?.until) return;
    const t = setInterval(() => setNow((n) => n + 1000), 1000);
    return () => clearInterval(t);
  }, [active]);
  async function change(on: boolean) {
    if (!liveId || busy) return;
    seq.current++;
    setBusy(true);
    try {
      const res = await roomFetch("/api/live/room-effect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId, id: on ? id : null, level, seconds }),
      });
      const d = await res.json();
      if (!res.ok) throw Error(d.error);
      setActive(d.effect);
      setNow(d.serverTime);
      toast.success(on ? def.name + " 효과를 켰어요." : "방송실 효과를 껐어요.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "변경하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  const chip = (on: boolean) =>
    "min-h-10 rounded-xl border px-1 text-xs font-semibold " +
    (on ? "border-brand-500 bg-brand-50 text-brand-700" : "border-gray-200 bg-white text-gray-600");
  return (
    <>
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand-100 bg-brand-50 p-4">
        <div>
          <p className="text-xs font-bold text-brand-700">지금 켜진 방송실 효과</p>
          <p className="mt-1 text-sm font-bold" aria-live="polite">
            {!live
              ? "예정 또는 진행 중인 방송이 있어야 켤 수 있어요."
              : error
                ? "효과를 다시 불러오는 중이에요."
                : current && active
                  ? current.name +
                    " · " +
                    strengths[active.level] +
                    " · " +
                    (active.until ? Math.ceil((active.until - now) / 1000) + "초 남음" : "계속")
                  : "꺼짐"}
          </p>
        </div>
        <Button size="sm" variant="secondary" disabled={!live || !current || busy} onClick={() => change(false)}>
          끄기
        </Button>
      </div>
      <div className="rounded-2xl bg-white border p-3 sm:p-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(240px,0.85fr)_1.35fr]">
          <div className="space-y-3">
            <div
              className="relative isolate overflow-hidden rounded-2xl h-52 lg:h-96 bg-slate-800 bg-cover bg-[center_12%]"
              style={{ backgroundImage: "url(/hq/login/seller-live.webp)" }}
            >
              {lobby && (
                <div className="absolute inset-x-0 bottom-0 bg-white p-4 text-sm font-bold">
                  오늘의 라이브<span className="float-right text-brand-600">방송 입장 →</span>
                </div>
              )}
              {!lobby && (
                <div className="absolute bottom-4 inset-x-3 rounded-xl bg-slate-950/60 p-3 text-xs !text-white">
                  방송 특가 상품<span className="float-right !text-white">구매하기</span>
                </div>
              )}
              <EffectScene effect={{ id, level, until: 0 }} preview />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {["대문 미리보기", "송출 미리보기"].map((s, i) => (
                <button key={s} className={chip(lobby === (i === 0))} onClick={() => setLobby(!i)}>
                  {s}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-gray-500">
              선택한 방송의 대문과 시청 화면에만 표시해요. 방송실 효과가 전체 시즌 효과보다 우선하며, 방송 종료 시
              자동으로 꺼져요.
            </p>
          </div>
          <div className="min-w-0 space-y-4">
            <div className="grid grid-cols-5 gap-1">
              {categories.map((c, i) => (
                <button
                  aria-label={c}
                  aria-pressed={category === i}
                  className={chip(category === i)}
                  key={c}
                  onClick={() => {
                    select(i);
                    pick(roomEffects.find((d) => d.category === i)!.id);
                  }}
                >
                  <span className="hidden sm:inline">{c}</span>
                  <span className="sm:hidden">{["계절", "기념일", "세일", "축하", "분위기"][i]}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {roomEffects
                .filter((d) => d.category === category)
                .map((d) => (
                  <button
                    key={d.id}
                    className={chip(id === d.id) + " flex flex-col items-center gap-2 py-3 break-keep"}
                    aria-pressed={id === d.id}
                    onClick={() => pick(d.id)}
                  >
                    <span className="block w-10 h-10">
                      <Motif
                        art={
                          (
                            {
                              moon: "moon",
                              christmas: "tree",
                              snow: "flake",
                              cherry: "sakura",
                              goal: "party",
                              sparkle: "twinkle",
                            } as Record<string, string>
                          )[d.id] || d.art[0]
                        }
                      />
                    </span>
                    {d.name}
                  </button>
                ))}
            </div>
            <fieldset>
              <legend className="text-xs font-bold mb-2">세기</legend>
              <div className="grid grid-cols-3 gap-1">
                {strengths.map((v, i) => (
                  <button key={v} className={chip(level === i)} onClick={() => setLevel(i)}>
                    {v}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-bold mb-2">적용 시간</legend>
              <div className="grid grid-cols-5 gap-1">
                {durations.map((v) => (
                  <button key={v} className={chip(seconds === v)} onClick={() => setSeconds(v)}>
                    {durationLabel(v)}
                  </button>
                ))}
              </div>
            </fieldset>
            <Button className="w-full" loading={busy} disabled={!live || busy} onClick={() => change(true)}>
              {def.name} 켜기
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
