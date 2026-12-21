"use client";
import { roomFetch } from "@/lib/live/roomClient";
import { useRoomLinks } from "@/components/live/useHostRoom";
import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import {
  allowsRedraw,
  celebration,
  revealDelay,
  defaults,
  effects,
  hands,
  layoutOf,
  modes,
  type Layout,
  type SceneEvent,
} from "@/lib/gameStudio";
import { usesItems } from "@/lib/gameTypes";
import { Stage, useScene } from "./Stage";
import { Awards, RoomLink } from "./Awards";
import "./studio.css";
type Part = "card" | "qr";
export default function Studio({
  id,
  onState,
  onSelect,
}: {
  id: string;
  onSelect?: (id: string) => void;
  onState?: (status: string, result: any) => void;
}) {
  const game = useScene("/api/game/" + id + "?seller=1", 800);
  const links = useRoomLinks();
  const router = useRouter(),
    toast = useToast();
  const [layout, setLayout] = useState<Layout | null>(null),
    [part, pick] = useState<Part>("card"),
    [busy, lock] = useState(false);
  const [draft, setDraft] = useState<Layout | null>(null);
  const [demo, setDemo] = useState<number | null>(null);
  const [test, rehearse] = useState<SceneEvent | null>(null),
    [choices, show] = useState(false),
    [hand, choose] = useState(0);
  const [room, setRoom] = useState<any>(null),
    [games, list] = useState<any[]>([]);
  const [revision, revise] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (test) {
      const timer = setTimeout(() => rehearse(null), test.ms + Math.max(0, test.at - Date.now()));
      return () => clearTimeout(timer);
    }
  }, [test]);
  const writes = useRef(Promise.resolve());
  const [revealed, setRevealed] = useState(0);
  useEffect(() => {
    if (!game?.result?.revealedAt) return;
    const time = game.result.revealedAt;
    const handle = setTimeout(
      () => setRevealed(time),
      Math.max(0, time + revealDelay(game.type, game.result) - game.serverTime) + 120,
    );
    return () => clearTimeout(handle);
  }, [game?.roundId, game?.result?.revealedAt]);
  useEffect(() => {
    if (game) onState?.(game.status, game.result);
  }, [game?.status, game?.roundId, game?.result?.revealedAt]);
  useEffect(() => {
    let alive = true;
    roomFetch("/api/seller/game-studio", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setRoom(d.room);
      })
      .catch(() => {});
    roomFetch("/api/seller/games", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) list(d.games || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [revision, id, game?.status]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  if (!game) return <p className="p-4">게임 화면을 연결하고 있어요…</p>;
  const g = game,
    l = draft ?? layout ?? g.layout,
    p = g.progress,
    t = g.type;
  const running = g.status === "RUNNING",
    item = usesItems(t),
    done = g.status === "FINISHED";
  const qr = !!g.mode && g.mode !== "click" && !done && (!g.closed || !running);
  const sel = qr ? part : "card",
    box = l[sel];
  const visible = !g.hidden;
  async function act(action: string, extra: any = {}, value = l) {
    if (demo) return;
    if (action !== "layout") {
      lock(true);
      setDemo(null);
      rehearse(null);
      if (timer.current) clearTimeout(timer.current);
    }
    const send = async () => {
      try {
        const res = await roomFetch("/api/seller/games/" + id, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, layout: value, roundId: g.roundId, ...extra }),
        });
        const d = await res.json();
        if (!res.ok) throw Error(d.error);
        if (action !== "layout") {
          onState?.(d.game.status, d.result);
          revise((x) => x + 1);
        }
      } catch (e) {
        toast.error((e as Error).message);
        if (action === "layout") setLayout(null);
      } finally {
        if (action !== "layout") lock(false);
      }
    };
    writes.current = writes.current.then(send);
    await writes.current;
  }
  function change(changes: Partial<Layout>, save = true) {
    const next = layoutOf({ ...l, ...changes });
    if (demo) {
      setDraft(next);
      return;
    }
    setLayout(next);
    if (timer.current) clearTimeout(timer.current);
    if (save) timer.current = setTimeout(() => act("layout", {}, next), 220);
  }
  const move = (k: Part, v: Layout[Part], save = true) => {
    pick(k);
    change({ [k]: v }, save);
  };
  function rotate(portrait: boolean) {
    if (l.portrait === portrait) return;
    const other = g.alternate;
    change(
      other?.portrait === portrait
        ? other
        : portrait
          ? { portrait, card: defaults.card, qr: defaults.qr }
          : { portrait, card: { x: 48, y: 50, size: 76 }, qr: { x: 84, y: 70, size: 28 } },
    );
  }
  const preview = (kind = l.effect) => {
    const ev = celebration({ ...l, effect: kind }, "QUIZ", { winners: ["박스친구"] });
    rehearse(ev);
  };
  const sample = {
    revealedAt: demo,
    winner: t === "VOTE" || t === "GOAL_GAUGE" ? undefined : item ? g.items[0] : "박스친구",
    index: 0,
    team: 0,
    hand: 0,
    winners: g.mode && t !== "VOTE" ? ["박스친구"] : [],
    order: g.items,
    rungs: [],
    rows: 8,
    activeIndex: 0,
    total: g.config.budget,
    answer: 50,
    answerIndex: 0,
    winnerIndex: 0,
    winnerLabel: t === "VOTE" ? g.config.choices?.[0] : undefined,
    achieved: true,
    ranks: [{ name: "박스친구", rank: 1, reward: g.config.prize }],
  };
  const trial = () => {
    if (demo) {
      setDraft(null);
      setDemo(null);
      rehearse(null);
      return;
    }
    const now = Date.now();
    setDraft(l);
    setDemo(now);
    rehearse(celebration(l, t, sample, revealDelay(t, sample)));
  };
  const finish = () => {
    if (confirm("현재 회차를 초기화할까요? 참여 목록은 비워지고 당첨 기록은 보존됩니다.")) act("reset");
  };
  return (
    <>
      <RoomLink room={room} />
      <section className="kbg-studio kbg-hub">
        <div>
          <div className="kbg-row">
            <b>{demo ? "리허설 · 송출 안 됨" : visible ? "● 방송 표시 중" : "○ 미리보기"}</b>
            <button aria-pressed={l.portrait} onClick={() => rotate(true)}>
              세로 9:16
            </button>
            <button aria-pressed={!l.portrait} onClick={() => rotate(false)}>
              가로 16:9
            </button>
          </div>
          <div className="kbg-preview" style={{ maxWidth: l.portrait ? 316 : 740 }}>
            <Stage
              game={{
                ...g,
                layout: l,
                event: test || (demo ? null : g.event),
                ...(test ? { offset: 0 } : {}),
                ...(demo
                  ? {
                      result: sample,
                      roundId: "demo" + demo,
                      status: item ? "RUNNING" : "FINISHED",
                      startedAt: demo,
                      serverTime: demo,
                      closed: true,
                      goalCurrent: g.config.target,
                      participantCount: 24,
                    }
                  : {}),
              }}
              move={move}
            />
          </div>
          <div className="kbg-row">
            <button aria-pressed={sel === "card"} onClick={() => pick("card")}>
              게임
            </button>
            {qr && (
              <button aria-pressed={sel === "qr"} onClick={() => pick("qr")}>
                QR
              </button>
            )}
            <input
              aria-label="크기"
              type="range"
              style={{ flex: 1, padding: 0 }}
              min={sel === "qr" ? 16 : 35}
              max={sel === "qr" ? 44 : 100}
              value={box.size}
              onChange={(e) => move(sel, { ...box, size: +e.target.value })}
            />
            <span>{Math.round(box.size)}%</span>
          </div>
          <div className="kbg-row">
            <div className="kbg-nine">
              {Array.from({ length: 9 }, (_, i) => (
                <button
                  key={i}
                  aria-label={"빠른 위치 " + (i + 1)}
                  onClick={() => move(sel, { ...box, x: (i % 3) * 50, y: Math.floor(i / 3) * 50 })}
                >
                  •
                </button>
              ))}
            </div>
            <button
              onClick={() =>
                change(
                  l.portrait
                    ? { card: defaults.card, qr: defaults.qr }
                    : { card: { x: 48, y: 50, size: 76 }, qr: { x: 84, y: 70, size: 28 } },
                )
              }
            >
              위치 초기화
            </button>
            <button disabled={busy || !!demo} onClick={() => act(visible ? "hide" : "show")}>
              {visible ? "화면 숨기기" : "방송에 표시"}
            </button>
          </div>
          <button onClick={trial}>{demo ? "리허설 마치기" : "게임 리허설"}</button>{" "}
          <small>
            {demo
              ? "리허설 중 · 변경 사항은 저장되지 않아요."
              : "카드와 QR을 끌어 이동하세요. 모서리로 크기를 조절하면 자동 저장돼요."}
          </small>
        </div>
        <div className="kbg-desk">
          {demo && <p>리허설에서 변경한 위치와 효과는 방송에 저장되지 않아요.</p>}
          <select
            value={id}
            aria-label="게임 전환"
            onChange={(e) =>
              onSelect ? onSelect(e.target.value) : router.push(links.tool("games", e.target.value))
            }
          >
            {games.map((x) => (
              <option value={x.id} key={x.id}>
                {x.title}
              </option>
            ))}
          </select>
          <div className="kbg-metric">
            <b>{g.mode ? modes[g.mode] + " 참여" : item ? "진행자 추첨" : "공동 목표"}</b>
            <strong>
              {g.mode ? g.participantCount + "명" : item ? g.items.length + "개" : g.goalCurrent + "건"}
            </strong>
            <span>
              {done ? "발표 완료" : !running ? "대기 중" : !visible ? "숨김" : g.closed ? "마감" : "진행 중"}
            </span>
          </div>
          <fieldset disabled={busy || !!demo} className="kbg-row">
            {(!running || item) && (
              <button className="kbg-main" onClick={() => act("start")}>
                {running ? "다시 추첨" : g.mode ? "참여 열기" : "게임 시작"}
              </button>
            )}
            {done && visible && allowsRedraw(t) && g.result?.revealedAt && (
              <button
                disabled={revealed !== g.result.revealedAt}
                onClick={() => {
                  if (
                    confirm(
                      "이전 당첨자는 유지하고 남은 후보 중에서 추가로 추첨할까요? 새 당첨자에게는 등록된 경품이 지급됩니다.",
                    )
                  )
                    act("redraw", { revealedAt: g.result.revealedAt });
                }}
              >
                다시 추첨
              </button>
            )}
            {running && g.mode && !g.closed && <button onClick={() => act("close")}>참여 마감</button>}
            {running && !g.mode && <button onClick={() => act("finish")}>게임 종료</button>}
            <button onClick={finish}>초기화</button>
          </fieldset>
          {t === "LADDER" && (
            <div className="kbg-row">
              {g.items.map((v, i) => (
                <button key={i} disabled={busy || !!demo} onClick={() => act("start", { selectedIndex: i })}>
                  {i + 1}번 시작
                </button>
              ))}
            </div>
          )}
          {t === "BINGO" && running && (
            <button disabled={busy || !!demo || p.calls?.length === 9} onClick={() => act("call")}>
              상품 뽑기 · 첫 추첨 시 참여 마감
            </button>
          )}
          {t === "RPS" && p.waiting && (
            <div className="kbg-row">
              <select value={hand} onChange={(e) => choose(+e.target.value)}>
                {hands.map((v, i) => (
                  <option key={i} value={i}>
                    {v}
                  </option>
                ))}
              </select>
              <button disabled={busy || !!demo} onClick={() => act("next", { hand })}>
                다음 판 열기
              </button>
            </div>
          )}
          <b>발표 효과</b>
          <div className="kbg-row">
            <button aria-expanded={choices} onClick={() => show(!choices)}>
              {effects
                .find((e) => e[0] === l.effect)
                ?.slice(1, 3)
                .reverse()
                .join(" ") || (l.effect === "none" ? "효과 없음" : "랜덤")}{" "}
              ▾
            </button>
            {g.mode && (
              <button
                className="kbg-main"
                disabled={busy || !!demo || !running || p.waiting}
                onClick={() => act("announce")}
              >
                {t === "RPS"
                  ? "승부 공개"
                  : t === "RACE"
                    ? "레이싱 시작"
                    : t === "SEQUENTIAL"
                      ? "추첨 시작"
                      : "결과 발표"}
              </button>
            )}
          </div>
          {choices && (
            <>
              <div className="kbg-fx-grid">
                {effects.map(([key, label, icon]) => (
                  <button
                    key={key}
                    aria-pressed={key === l.effect}
                    onClick={() => {
                      change({ effect: key });
                      preview(key);
                    }}
                  >
                    <span>{icon}</span>
                    {label}
                  </button>
                ))}
              </div>
              <div className="kbg-row">
                {["none", "random"].map((k) => (
                  <button
                    key={k}
                    aria-pressed={l.effect === k}
                    onClick={() => {
                      change({ effect: k });
                      preview(k);
                    }}
                  >
                    {k === "none" ? "효과 없음" : "랜덤"}
                  </button>
                ))}
              </div>
              <div className="kbg-row">
                <select
                  aria-label="세기"
                  value={l.intensity}
                  onChange={(e) => change({ intensity: +e.target.value })}
                >
                  <option value={0.5}>약하게</option>
                  <option value={1}>보통</option>
                  <option value={1.5}>화려하게</option>
                </select>
                <select
                  aria-label="시간"
                  value={l.duration}
                  onChange={(e) => change({ duration: +e.target.value })}
                >
                  <option value={0.65}>짧게</option>
                  <option value={1}>기본 시간</option>
                  <option value={1.5}>길게</option>
                </select>
              </div>
              <input
                maxLength={36}
                value={l.message}
                placeholder="축하 문구 · 비우면 자동"
                onChange={(e) => change({ message: e.target.value })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={l.names}
                  onChange={(e) => change({ names: e.target.checked })}
                />{" "}
                당첨자 별명 표시
              </label>
            </>
          )}
          <div className="kbg-row">
            <button disabled={l.effect === "none"} onClick={() => preview()}>
              효과 미리보기
            </button>
            {g.result && (
              <button
                disabled={busy || !!demo || !visible || l.effect === "none"}
                onClick={() => act("replay")}
              >
                효과 다시 재생
              </button>
            )}
            <button
              disabled={busy || (!!demo && !test)}
              onClick={() => {
                if (test) rehearse(null);
                else act("cancel");
              }}
            >
              효과 종료
            </button>
          </div>
          <small>
            미리보기는 이 화면에서만 재생돼요. 효과를 다시 재생해도 추첨과 쿠폰 지급은 반복되지 않아요.
          </small>
        </div>
      </section>
      {(item || (g.mode && t !== "VOTE")) && (
        <Awards gameId={id} refresh={g.roundId + g.status + revision + "-" + revealed} />
      )}
    </>
  );
}
