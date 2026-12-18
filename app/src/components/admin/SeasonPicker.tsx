"use client";

import { useRef, useState } from "react";
import { Check, Loader2, RotateCcw } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import { Ornament, SeasonScene, useSeason } from "@/components/shared/ThemeEffect";
import { defaultSeason, isSeason, seasons, strengths, type SeasonSettings } from "@/lib/season";
import { useAppDialog } from "@/components/shared/AppDialog";
import styles from "./SeasonPicker.module.css";

export default function SeasonPicker({ active, setNotice }: { active: boolean; setNotice: (text: string) => void }) {
  const { value, apply } = useSeason();
  const { appAlert } = useAppDialog();
  const [pending, setPending] = useState<SeasonSettings | null>(null);
  const queue = useRef<SeasonSettings | null>(null);
  const selected = pending ?? value;
  const current = seasons.find(s => s.id === selected.theme);

  // 연달아 누르면 진행 중인 저장을 끝낸 뒤 마지막 선택만 전송한다.
  async function change(patch: Partial<SeasonSettings>) {
    const next = { ...(queue.current ?? value), ...patch };
    setPending(next);
    setNotice("");
    const busy = queue.current !== null;
    queue.current = next;
    if (busy) return;
    while (queue.current) {
      const request: SeasonSettings = queue.current;
      try {
        const res = await fetch("/api/admin/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ season: request }),
        });
        const data = await res.json();
        if (!res.ok || !isSeason(data.season)) throw new Error("save");
        apply(data.season);
        if (request !== queue.current) continue;
        const name = seasons.find(s => s.id === request.theme)?.name;
        setNotice(name ? `${name} 테마를 적용했어요` : "기본 테마로 돌아왔어요");
      } catch {
        if (request !== queue.current) continue;
        void appAlert("테마를 저장하지 못했습니다. 마지막으로 저장한 설정을 표시합니다.");
      }
      queue.current = null;
      setPending(null);
    }
  }

  if (!active) return null;
  return (
    <div className={styles.picker} data-season-picker>
      <div className={styles.sample} style={{ backgroundColor: current?.tint, color: current?.ink }}>
        {current && <SeasonScene key={current.id} season={current} strength={selected.strength} preview />}
        <div className={styles.caption} aria-live="polite">
          {pending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} strokeWidth={3} />}
          {pending ? "저장 중" : "현재 테마"} · {current?.name ?? "기본"}
        </div>
        <BrandLogo className="block h-auto w-40" seasonal={selected.logo && (current ?? false)} />
        <p>{current?.detail ?? "원래 로고와 배경을 그대로 보여 줍니다."}</p>
      </div>
      <div className={styles.controls}>
        <div>
          <span>효과 강도</span>
          <div role="group" aria-label="효과 강도" className={styles.strength}>
            {(Object.keys(strengths) as SeasonSettings["strength"][]).map(strength => (
              <button key={strength} type="button" aria-pressed={strength === selected.strength}
                disabled={!current} onClick={() => change({ strength })}>{strengths[strength]}</button>
            ))}
          </div>
        </div>
        <div>
          <span>로고 장식</span>
          <button type="button" aria-label="로고 장식" role="switch" aria-checked={selected.logo}
            disabled={!current} className={styles.logoSwitch} onClick={() => change({ logo: !selected.logo })}>
            <span className={styles.track} />
          </button>
        </div>
      </div>
      <div className={styles.heading}>
        <h3>시즌 테마</h3>
        <button type="button" disabled={!current && selected.strength === defaultSeason.strength && selected.logo === defaultSeason.logo} onClick={() => change(defaultSeason)}>
          <RotateCcw size={13} /> 기본으로 복원
        </button>
      </div>
      <div className={styles.grid} role="group" aria-label="시즌 테마 선택">
        {seasons.map(season => {
          const active = selected.theme === season.id;
          return (
            <button type="button" key={season.id} role="switch" aria-checked={active} aria-label={season.name}
              className={styles.card} style={{ color: season.ink, borderColor: active ? season.ink : undefined }}
              onClick={() => change({ theme: active ? null : season.id })}>
              <span className={styles.picture} style={{ backgroundColor: season.tint }}>
                <Ornament name={season.art[1]} />
                <Ornament name={season.art[0]} />
                <Ornament name={season.tip === season.art[0] || season.tip === season.art[1] ? season.pin : season.tip} />
              </span>
              <span className={styles.name}>{season.name}<span className={styles.track} /></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
