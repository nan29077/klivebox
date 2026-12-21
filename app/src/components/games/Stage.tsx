"use client";
import { roomFetch } from "@/lib/live/roomClient";
import { useState, useEffect, useRef, useLayoutEffect, type ReactNode } from "react";
import { GAME_TYPE_META, type GameTypeId } from "@/lib/gameTypes";
import { type Layout, type GameView, defaults, tiles, racers, hands, revealDelay } from "@/lib/gameStudio";
import { ProductTile, GameBadge } from "./Graphics";
import { Buddy, colors, Party } from "./Party";
import "./studio.css";

export function useScene(url: string, ms = 950) {
  const [game, setGame] = useState<GameView | null>(null);
  useEffect(() => {
    let done = false,
      timer: any;
    let last = Date.now();
    async function reload() {
      try {
        const res = await roomFetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
        if (res.ok || res.status === 404) {
          const data = res.ok ? await res.json() : null;
          if (!done) setGame(data ? { ...data, offset: data.serverTime - Date.now() } : null);
          last = Date.now();
        }
      } catch {
      } finally {
        if (!done) {
          if (Date.now() - last > 12000) setGame(null);
          timer = setTimeout(reload, ms);
        }
      }
    }
    reload();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [url, ms]);
  return game;
}
export function useQr(id: string, roundId: string) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let alive = true;
    setUrl("");
    if (id)
      import("qrcode")
        .then((m) =>
          m.toDataURL(
            location.origin +
              "/game/" +
              id +
              "/join" +
              (roundId ? "?round=" + encodeURIComponent(roundId) : ""),
            {
              width: 384,
              margin: 4,
              color: { dark: "#0a2352" },
            },
          ),
        )
        .then((v) => {
          if (alive) setUrl(v);
        });
    return () => {
      alive = false;
    };
  }, [id, roundId]);
  return url;
}
function Wheel({ g, delay }: { g: GameView; delay: number }) {
  const n = g.items.length,
    step = 360 / n,
    angle = g.result ? 2160 - (g.result.index + 0.5) * step : 0;
  return (
    <div className="kbg-wheel">
      <div
        className="kbg-disc"
        style={{
          background:
            "conic-gradient(" +
            g.items
              .map((_, i) => colors[i % 5] + " " + i * step + "deg " + (i + 1) * step + "deg")
              .join(",") +
            ")",
          transform: "rotate(" + angle + "deg)",
          animationName: g.result ? "klbSpin" : "none",
          animationDelay: delay + "ms",
        }}
      >
        {g.items.map((v, i) => (
          <span
            key={i}
            style={{
              transform: "rotate(" + ((i + 0.5) * step - 90) + "deg)",
              fontSize: n > 10 ? "2.7cqw" : "3.6cqw",
            }}
          >
            {v}
          </span>
        ))}
      </div>
      <div>
        <Buddy />
      </div>
    </div>
  );
}
function Ladder({ g, delay }: { g: GameView; delay: number }) {
  const r = g.result,
    n = g.items.length,
    rows = r?.rows || 8;
  const x = (i: number) => 20 + (i * 280) / Math.max(1, n - 1),
    y = (i: number) => 25 + (136 * i) / rows;
  const bars: { col: number; row: number }[] =
    r?.rungs || Array.from({ length: 7 }, (_, i) => ({ row: i, col: i % (n - 1) }));
  const index = r?.activeIndex ?? 0;
  let col = index,
    path = "M" + x(col) + " 19";
  for (let i = 0; i < rows; i++) {
    const bar = bars.find((b) => b.row === i && (b.col === col || b.col + 1 === col));
    if (bar) {
      col = bar.col === col ? col + 1 : col - 1;
      path += " V" + y(i) + " H" + x(col);
    }
  }
  path += " V170";
  return (
    <svg viewBox="0 0 320 196" style={{ width: "100%", overflow: "visible" }}>
      {g.items.map((v, i) => (
        <g key={i}>
          <path d={"M" + x(i) + " 20 V170"} stroke="#a3caff" strokeWidth="4" strokeLinecap="round" />
          <text x={x(i)} y="12" fontSize="12" fill="#0043a6" textAnchor="middle">
            {i + 1}
          </text>
          <text x={x(i)} y="187" fill="#163875" textAnchor="middle" fontSize={Math.min(12, 58 / n)}>
            {v.slice(0, 5)}
          </text>
        </g>
      ))}
      {bars.map((b, i) => (
        <path
          key={i}
          d={"M" + x(b.col) + " " + y(b.row) + " H" + x(b.col + 1)}
          stroke="#a3caff"
          strokeWidth="4"
        />
      ))}
      {r && (
        <>
          <path
            d={path}
            fill="none"
            stroke="#0050c8"
            strokeWidth="5"
            pathLength="1"
            strokeDasharray="1"
            style={{ animation: "klbPath 3.5s linear both", animationDelay: delay + "ms" }}
          />
          <g
            style={{
              offsetPath: 'path("' + path + '")',
              offsetRotate: "0deg",
              animation: "klbWalk 3.5s linear both",
              animationDelay: delay + "ms",
            }}
          >
            <foreignObject x="-14" y="-16" width="28" height="28">
              <Buddy tone={1} />
            </foreignObject>
          </g>
        </>
      )}
    </svg>
  );
}
function Content({ g, delay, ready }: { g: GameView; delay: number; ready: boolean }) {
  const { type: t, config: c, progress: p, result: r } = g;
  const pct = Math.min(100, (100 * g.goalCurrent) / Math.max(1, c.target || 100));
  switch (t) {
    case "ROULETTE":
      return <Wheel g={g} delay={delay} />;
    case "LADDER":
      return <Ladder g={g} delay={delay} />;
    case "DRAW":
      return (
        <div className="kbg-tickets">
          {[0, 1, 2].map((i) => (
            <b
              style={{ animationDelay: delay + "ms", animationName: r && i === 1 ? "klbFlip" : "none" }}
              key={i}
            >
              {i === 1 && ready && r ? "★" : "🎀"}
            </b>
          ))}
        </div>
      );
    case "QUIZ":
    case "VOTE":
      return (
        <>
          <h3>{c.question || c.topic}</h3>
          {c.choices?.map((v: string, i: number) => (
            <div className="kbg-bar" key={i}>
              <i
                style={{
                  width: (100 * g.counts[i]) / (g.participantCount || 1) + "%",
                  background: i === r?.answerIndex || i === r?.winnerIndex ? "#b6f1db" : "#d9e9ff",
                }}
              />
              <span>
                {i === r?.answerIndex || i === r?.winnerIndex ? "✓ " : i + 1 + ". "}
                {v}
              </span>
              <span>{g.counts[i] || 0}표</span>
            </div>
          ))}
        </>
      );
    case "KEYWORD":
      return (
        <>
          <small>제시어를 빠르게 입력해요</small>
          <h2>{r?.keyword || c.keyword || "•••"}</h2>
          <small>남은 자리 {Math.max(0, (c.winnerCount || 1) - p.success)}명</small>
        </>
      );
    case "NUMBER_GUESS":
      return (
        <>
          <small>{r ? "정답 공개" : "숫자를 맞혀보세요"}</small>
          <h2>{r?.answer ?? c.min + " – " + c.max}</h2>
        </>
      );
    case "GOAL_GAUGE":
      return (
        <>
          <h2>{Math.floor(pct)}%</h2>
          <div className="kbg-bar">
            <i style={{ width: pct + "%", background: "linear-gradient(90deg,#a4e7ff,#5fafff)" }} />
            <span>
              {g.goalCurrent} / {c.target}건
            </span>
          </div>
          <small>{c.reward}</small>
        </>
      );
    case "BOX_OPEN":
      return (
        <>
          <h3>{r ? "행운의 주인공" : "나만의 선물상자 열기"}</h3>
        </>
      );
    case "SEQUENTIAL":
      return (
        <>
          <h3>행운의 시상대</h3>
          {r?.ranks?.map((v: any, i: number) => (
            <div
              className="kbg-rank"
              style={{ animationDelay: delay + 700 * (r.ranks.length - i) + "ms" }}
              key={i}
            >
              {v.rank}등 {g.layout.names ? v.name : ""} · {v.reward}
            </div>
          )) || <h2>{c.rankCount}명 추첨</h2>}
        </>
      );
    case "RACE":
      return (
        <>
          {racers.map((name, i) => (
            <div key={i} className="kbg-lane" data-team={i}>
              <span>{name}</span>
              <div>
                <b
                  style={{
                    left: r ? (r.team === i ? "84%" : 46 + ((i * 7) % 29) + "%") : "0%",
                    animationName: r ? "klbRace" : "none",
                    animationDelay: delay + "ms",
                    animationTimingFunction: ["ease", "ease-in-out", "linear", "ease-in", "ease-out"][i],
                  }}
                >
                  <Buddy tone={i} />
                </b>
              </div>
              <span>{g.counts[i]}명</span>
            </div>
          ))}
          {ready && r && <h3>{racers[r.team]} 우승!</h3>}
        </>
      );
    case "BINGO":
      return (
        <>
          <h2>{tiles[p.calls?.at(-1)] || "상품 뽑기"}</h2>
          <div className="kbg-bingo-board">
            {tiles.map((_, i) => (
              <div key={i} data-active={!!p.calls?.includes(i)}>
                <ProductTile index={i} caption />
              </div>
            ))}
          </div>
          <small>
            뽑은 상품 {p.calls?.length || 0}개 · 빙고 {p.success}명
          </small>
        </>
      );
    case "RPS":
      return (
        <>
          <h2>✌️ ✊ ✋</h2>
          <h3>
            {p.stage}차전 · {p.success}명 선택
          </h3>
          <small>
            {r
              ? "셀러의 선택 · " + hands[r.hand]
              : p.last != null
                ? "직전 셀러 · " +
                  hands[p.last] +
                  " / " +
                  p.remaining +
                  "명 " +
                  (p.rematch ? "재도전" : "진출")
                : "셀러를 이겨보세요!"}
          </small>
        </>
      );
    case "PAIRS":
      return (
        <>
          <div className="kbg-pair-deck">
            {[0, 1, 0, 1].map((index, i) => (
              <ProductTile key={i} index={index} />
            ))}
          </div>
          <h3>짝꿍 찾기 성공 {p.success}명</h3>
        </>
      );
    case "BAG":
      return (
        <>
          <h2>{Number(r?.total ?? c.budget).toLocaleString()}원</h2>
          <small>{r ? "가장 가까운 금액" : "예산에 맞게 쇼핑백을 채워요"}</small>
        </>
      );
  }
}
export function Board({ g }: { g: GameView }) {
  const r = g.result,
    t = g.type;
  const [timing] = useState(() => Math.min(0, (r?.revealedAt || g.startedAt) - g.serverTime));
  const [ready, setReady] = useState(() => !r || revealDelay(t, r) + timing <= 0);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), Math.max(0, revealDelay(t, r) + timing));
    return () => clearTimeout(timer);
  }, []);
  const winner =
    r?.winnerLabel || r?.winner || r?.order?.[r?.activeIndex ?? 0] || r?.winners?.slice(0, 5).join(" · ");
  const label = GAME_TYPE_META[t as GameTypeId]?.label;
  return (
    <article className="kbg-card" data-game={t}>
      <div className="kbg-ident">
        <b>
          <img src="/klivebox/games-logo.svg" alt="K 라이브 박스" />
        </b>
        <span>{label}</span>
      </div>
      <header>
        <div>
          <Buddy tone={Math.max(0, Object.keys(GAME_TYPE_META).indexOf(t)) % 5} />
        </div>
        <strong>{g.title}</strong>
      </header>
      <div className="kbg-play">
        <GameBadge type={t} />
        <Content g={g} delay={timing} ready={ready} />
      </div>
      {g.mode && !!g.config.prize && <div className="kbg-prize">🎁 {g.config.prize}</div>}
      {g.mode && (
        <footer>
          {g.status === "IDLE"
            ? "준비 중"
            : g.status === "FINISHED"
              ? "발표 완료"
              : g.closed
                ? "참여 마감"
                : "참여 중"}
          　·　{g.participantCount}명{" "}
          {!g.closed && g.progress.seconds != null && " · " + g.progress.seconds + "초"}
        </footer>
      )}
      {ready && r && t !== "SEQUENTIAL" && (
        <div className="kbg-win">
          {r.miss
            ? "다음 기회에!"
            : winner
              ? (g.layout.names || t === "VOTE" ? winner : "당첨 확정") +
                (r.winners?.length > 5 ? " 외 " + (r.winners.length - 5) + "명" : "")
              : r.achieved
                ? "목표 달성!"
                : t === "VOTE"
                  ? "투표 없음"
                  : "당첨자가 없어요"}
        </div>
      )}
    </article>
  );
}

type Part = "card" | "qr";
type Move = (part: Part, value: Layout[Part], finish: boolean) => void;
function Piece({
  part,
  layout,
  move,
  children,
}: {
  part: Part;
  layout: Layout;
  move?: Move;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const box = layout[part];
  const [rect, setRect] = useState({ w: 0, h: 0, scale: 1 });
  useLayoutEffect(() => {
    const node = ref.current!,
      parent = node.parentElement!;
    const measure = () => {
      const scale = Math.min(1, (parent.clientHeight * 0.99) / (node.offsetHeight || 1));
      setRect({
        w: (node.offsetWidth / parent.clientWidth) * 50 * scale,
        h: (node.offsetHeight / parent.clientHeight) * 50 * scale,
        scale,
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(parent);
    measure();
    return () => observer.disconnect();
  }, []);
  const x = Math.max(rect.w, Math.min(100 - rect.w, box.x)),
    y = Math.max(rect.h, Math.min(100 - rect.h, box.y));
  function drag(e: React.PointerEvent, resize = false) {
    if (!move) return;
    e.stopPropagation();
    e.preventDefault();
    const node = ref.current!,
      parent = node.parentElement!.getBoundingClientRect();
    const next = (ev: PointerEvent, finish: boolean) => {
      const dx = ((ev.clientX - e.clientX) * 100) / parent.width,
        dy = ((ev.clientY - e.clientY) * 100) / parent.height;
      move!(
        part,
        resize
          ? { ...box, size: box.size + dx * (layout.portrait ? 2 : 4) }
          : { ...box, x: x + dx, y: y + dy },
        finish,
      );
    };
    const change = (ev: PointerEvent) => next(ev, false);
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", change);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      next(ev, true);
    };
    window.addEventListener("pointermove", change);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  return (
    <div
      ref={ref}
      className={"kbg-piece " + (move ? "kbg-edit" : "")}
      onPointerDown={(e) => drag(e)}
      style={{
        left: x + "%",
        top: y + "%",
        width: box.size * (layout.portrait ? 1 : 0.5) + "%",
        transform: "translate(-50%,-50%) scale(" + rect.scale + ")",
      }}
    >
      {children}
      {move && (
        <button className="kbg-grip" aria-label="크기 조절" onPointerDown={(e) => drag(e, true)}>
          ↘
        </button>
      )}
    </div>
  );
}
export function Stage({
  game: g,
  move,
  classic = false,
}: {
  game: GameView;
  move?: Move;
  classic?: boolean;
}) {
  const qr = useQr(g.mode && g.mode !== "click" ? g.id : "", g.roundId);
  return (
    <div
      className={"kbg-stage " + (classic ? "kbg-classic" : "")}
      style={{ aspectRatio: g.layout.portrait ? "9/16" : "16/9" }}
    >
      <Piece part="card" layout={g.layout} move={move}>
        <Board key={g.id + g.roundId + (g.result?.revealedAt || !!g.result)} g={g} />
      </Piece>
      {qr &&
        g.mode &&
        g.mode !== "click" &&
        (!g.closed || (!!move && g.status === "IDLE")) &&
        g.status !== "FINISHED" && (
          <Piece part="qr" layout={g.layout} move={move}>
            <div className="kbg-qr">
              <img src={qr} alt="게임 참여 QR코드" />
              스캔으로 참여
            </div>
          </Piece>
        )}
      <Party event={g.event} offset={(g as any).offset || 0} />
    </div>
  );
}
export function Output({
  url,
  classic = false,
  preview = false,
  legacy = false,
}: {
  url: string;
  classic?: boolean;
  preview?: boolean;
  legacy?: boolean;
}) {
  const g = useScene(url, 720);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const run = () => setWide(innerWidth > innerHeight);
    run();
    addEventListener("resize", run);
    return () => removeEventListener("resize", run);
  }, []);
  if (!g || (!preview && g.hidden)) return null;
  const portrait = preview ? true : legacy ? !wide : g.layout.portrait;
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "grid",
        placeItems: "center",
        background: preview ? "#eaf2ff" : "transparent",
      }}
    >
      <div style={{ width: portrait ? "min(100vw,56.25dvh)" : "min(100vw,177.777dvh)" }}>
        <Stage
          game={{
            ...g,
            layout:
              portrait === g.layout.portrait
                ? g.layout
                : {
                    ...g.layout,
                    portrait,
                    card: portrait ? defaults.card : { x: 48, y: 50, size: 76 },
                    qr: portrait ? defaults.qr : { x: 84, y: 70, size: 28 },
                  },
          }}
          classic={classic}
        />
      </div>
    </div>
  );
}
