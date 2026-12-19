"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { defaultSeason, isSeason, seasons, showSeason, type Charm, type Season, type SeasonSettings } from "@/lib/season";

const SeasonContext = createContext({
  value: defaultSeason,
  site: defaultSeason,
  apply: (_value: SeasonSettings) => {},
});
export const useSeason = () => useContext(SeasonContext);
const channelName = "klivebox-season";

export default function ThemeEffect({ initial, children }: { initial: SeasonSettings; children: ReactNode }) {
  const pathname = usePathname();
  const [value, setValue] = useState(initial);
  const [embedded, setEmbedded] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    setEmbedded(window.self !== window.top);
    if (typeof BroadcastChannel === "undefined") {
      function onChange(event: StorageEvent) {
        if (event.key !== channelName || !event.newValue) return;
        try {
          const next = JSON.parse(event.newValue);
          if (isSeason(next)) setValue(next);
        } catch { /* 잘못된 브라우저 저장값은 무시한다. */ }
      }
      window.addEventListener("storage", onChange);
      return () => window.removeEventListener("storage", onChange);
    }
    const sync = new BroadcastChannel(channelName);
    channel.current = sync;
    sync.onmessage = ({ data }) => { if (isSeason(data)) setValue(data); };
    return () => { sync.close(); channel.current = null; };
  }, []);
  const { theme, strength, logo } = initial;
  useEffect(() => { setValue({ theme, strength, logo }); }, [theme, strength, logo]);

  // 같은 브라우저에 이미 열려 있는 메인 탭에도 저장에 성공한 값만 전달한다.
  function apply(next: SeasonSettings) {
    setValue(next);
    if (channel.current) {
      channel.current.postMessage(next);
    } else {
      try {
        localStorage.setItem(channelName, JSON.stringify(next));
        localStorage.removeItem(channelName);
      } catch { /* 브라우저의 저장소 차단은 서버 저장 결과에 영향을 주지 않는다. */ }
    }
  }

  const visible = !embedded && showSeason(pathname ?? "/");
  // 메인은 각 배경과 조작부 사이에서 한 번만 그린다.
  const landing = pathname === "/" || pathname === "/main-preview" || pathname === "/site-preview";
  return (
    <SeasonContext.Provider value={{ value: visible ? value : defaultSeason, site: embedded ? defaultSeason : value, apply }}>
      {children}
      {!landing && <SeasonLayer />}
    </SeasonContext.Provider>
  );
}

export function SeasonLayer({ layout }: { layout?: "scroll" | "regular" | "building" | "building-v2" }) {
  const { value } = useSeason();
  const season = seasons.find(s => s.id === value.theme);
  return season ? <SeasonScene key={season.id} season={season} strength={value.strength} layout={layout} /> : null;
}

export function Ornament({ name, className }: { name: Charm; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={className} viewBox="0 0 64 64">
      <use href={`/season/charms.svg#${name}`} />
    </svg>
  );
}

// 음수 지연으로 첫 화면부터 고르게 분포한다. 프레임 수가 달라도 이동 시간과 개수는 같다.
const count = { soft: 24, normal: 36, strong: 48 };
const travel = { fall: 24, rise: 22, rain: 10, float: 27, glow: 9 };
export function SeasonScene({ season, strength, preview = false, layout }: {
  season: Season;
  strength: SeasonSettings["strength"];
  preview?: boolean;
  layout?: string;
}) {
  const snowy = season.id === "themSnow";
  const total = preview ? count[strength] / 3 : snowy ? count[strength] * 0.75 : count[strength];
  return (
    <div aria-hidden="true" data-season={season.id} data-strength={strength} data-motion={season.motion} data-layout={layout}
      className={preview ? "season-scene season-sample" : "season-scene site-theme-effect"}>
      {Array.from({ length: total }, (_, i) => {
        const motif = season.art[i % 3];
        const depth = ((i * 13 + 3) % 17) / 17;
        const size = (snowy ? 6 : 11) + depth * (snowy ? 10 : 12) + (i % 3 === 0 ? 4 : 0);
        const seconds = (preview ? 0.32 : 1) * (snowy ? 32 : travel[season.motion]) * (1.22 - depth * 0.44);
        const offset = (i * 0.618 + 0.36) % 1;
        // 화면 가운데의 상품과 글자가 잘 보이도록 큰 장식은 바깥쪽에 둔다.
        const fromRight = i % 4 < 2;
        const start = i % 3 === 0 ? (fromRight ? 94 - offset * 21 : 4 + offset * 21) : 3 + offset * 92;
        const edge = `calc(3% + ${offset} * (44% - 89px))`;
        return (
          <span key={i} className="season-particle" style={{
            left: preview ? (fromRight ? "auto" : edge) : start + "%",
            right: preview && fromRight ? edge : undefined,
            top: season.motion === "glow" ? (8 + ((i * 37) % 82)) + "%" : undefined,
            "--diameter": size + "px",
            "--seconds": seconds + "s",
            "--delay": -seconds * ((i * 0.414 + 0.25) % 1) + "s",
            "--wind": ((fromRight ? -1 : 1) * (preview ? 6 : 10 + depth * 21)) + "px",
            "--drift": (4 + depth * 4) + "s",
            "--alpha": (preview ? 0.62 : 0.35) + depth * 0.35,
          } as CSSProperties}>
            <Ornament name={motif} />
          </span>
        );
      })}
    </div>
  );
}
