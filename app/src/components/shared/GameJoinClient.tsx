"use client";
import { useEffect, useState } from "react";
import { useScene, Board } from "@/components/games/Stage";
import { Buddy, Party } from "@/components/games/Party";
import { ProductTile } from "@/components/games/Graphics";
import { celebration, hands, racers, bingoAt } from "@/lib/gameStudio";
import { GAME_TYPE_META, type GameTypeId } from "@/lib/gameTypes";

export default function GameJoinClient({
  game,
  defaultName,
  via = "qr",
  roundId = "",
  isMember,
}: {
  game: { id: string };
  defaultName: string;
  via?: "qr" | "click";
  roundId?: string;
  isMember: boolean;
}) {
  const g = useScene("/api/game/" + game.id + (roundId ? "?round=" + encodeURIComponent(roundId) : ""), 850);
  if (!g)
    return <div className="kbg-join">게임을 연결하고 있어요. 회차가 종료됐다면 최신 QR을 이용해 주세요.</div>;
  if (g.mode && g.mode !== "both" && g.mode !== via)
    return <div className="kbg-join">방송 시청 페이지의 게임 참여 버튼을 이용해 주세요.</div>;
  return (
    <Play via={via} key={g.roundId + "-" + g.progress.stage} g={g} name={defaultName} member={isMember} />
  );
}
function Play({
  via,
  g,
  name,
  member,
}: {
  via: "click" | "qr";
  g: NonNullable<ReturnType<typeof useScene>>;
  name: string;
  member: boolean;
}) {
  const t = g.type,
    c = g.config,
    p = g.progress;
  const [nickname, setNickname] = useState(name),
    [entry, setEntry] = useState(""),
    [bag, setBag] = useState<number[]>([]);
  const [self, setSelf] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [personal, setPersonal] = useState<any>(null);

  const url = "/api/games/" + g.id + "/participate";
  const login =
    "/auth/login?callbackUrl=" +
    encodeURIComponent(
      via === "click" ? location.pathname + location.search : "/game/" + g.id + "/join?round=" + g.roundId,
    );
  const finished = g.status === "FINISHED";
  useEffect(() => {
    if (!member) return;
    let alive = true;
    fetch(url + "?mine=1&round=" + encodeURIComponent(g.roundId), { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setSelf(d);
      })
      .catch(() => {
        if (alive) setError("내 참여 정보를 불러오지 못했어요.");
      });
    return () => {
      alive = false;
    };
  }, [url, member, finished, g.roundId, p.stage, g.result?.revealedAt]);
  const m = self?.mine || {},
    award = self?.award;
  const total = bag.reduce((a, i) => a + c.goods[i].price, 0);
  async function send(v: any = entry) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ via, name: nickname, entry: v, roundId: g.roundId, stage: p.stage }),
      });
      const data = await r.json();
      if (!r.ok) {
        if (data.needLogin) setSelf({ login: true });
        throw Error(data.error);
      }
      setSelf({ ...data, keyword: self?.keyword });
      if (data.mine?.box && data.mine.box.kind !== "MISS")
        setPersonal(celebration(g.layout, g.type, { winner: data.mine.box.label }));
    } catch (e) {
      setError((e as Error).message || "참여할 수 없어요.");
    } finally {
      setBusy(false);
    }
  }
  const text = GAME_TYPE_META[t as GameTypeId];
  const matching = t === "PAIRS" && m.matched?.length !== 8 && (m.attempts || 0) < 8;

  const submitted = m.joined && !matching;
  const closed = g.status !== "RUNNING" || g.closed;
  const disabled = busy || closed || !self;
  const showForm = !closed && (!submitted || matching);
  return (
    <main className="kbg-join" data-game={t}>
      <div className="kbg-paper">
        <div className="kbg-logo">
          <img src="/klivebox/games-logo.svg" alt="K 라이브 박스" />
          　·　{text?.label}
        </div>
        {!finished && (
          <>
            <div className="kbg-host" style={{ width: 72, margin: "3px auto" }}>
              <Buddy tone={m.joined ? 1 : 0} />
            </div>
            <h1>{g.title}</h1>
          </>
        )}
        {!finished && c.prize && <p className="kbg-pink">🎁 {c.prize}</p>}
        {!g.mode ? (
          <p>진행자가 진행하는 게임이에요.</p>
        ) : finished ? (
          <>
            <div style={{ containerType: "inline-size" }}>
              <Board g={g} />
            </div>
            {award && (
              <p className="kbg-pink">
                당첨됐어요! {award.prize} {award.coupons > 0 && " · 쿠폰 " + award.coupons + "장 지급"}
              </p>
            )}
          </>
        ) : g.status === "IDLE" ? (
          <p>잠시 후 참여가 열려요.</p>
        ) : !member || self?.login ? (
          <>
            <p>로그인 후 참여할 수 있어요. 계정당 한 번만 집계돼요.</p>
            <a className="kbg-main" href={login} target="_top">
              로그인하고 참여하기
            </a>
          </>
        ) : (
          <>
            {t === "RPS" && (
              <p>
                {p.stage}차전 {p.last != null && "· 지난 셀러의 선택 " + hands[p.last]}{" "}
                {m.eligible === false
                  ? " · 아쉽게 탈락했어요"
                  : p.waiting
                    ? p.rematch
                      ? " · 다시 도전해요"
                      : " · 다음 판 진출!"
                    : ""}
              </p>
            )}
            {m.board && (
              <>
                <div className="kbg-grid" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
                  {m.board.map((i: number) => (
                    <span className={p.calls?.includes(i) ? "on" : ""} key={i}>
                      <ProductTile index={i} caption />
                    </span>
                  ))}
                </div>
                <p>
                  {Number.isFinite(bingoAt(m.board, p.calls || []))
                    ? "빙고 완성!"
                    : "상품을 뽑을 때마다 표시돼요."}
                </p>
              </>
            )}
            {m.box && (
              <>
                <div style={{ fontSize: 60 }}>🎁</div>
                <h2>{m.box.label}</h2>
              </>
            )}
            {closed ? (
              <p>{p.waiting ? "다음 판을 준비하고 있어요." : "참여 마감 · 결과 발표를 기다려 주세요."}</p>
            ) : submitted ? (
              <>
                <h2>
                  {t === "PAIRS"
                    ? m.matched?.length === 8
                      ? "네 쌍 모두 찾았어요!"
                      : "다음 기회에 도전해요"
                    : m.box
                      ? "상자를 열었어요"
                      : "참여 완료!"}
                </h2>
              </>
            ) : null}
            {showForm && m.eligible !== false && (
              <>
                <p>
                  {(
                    {
                      QUIZ: "알맞은 답을 골라주세요.",
                      VOTE: "마음에 드는 항목을 선택하세요.",
                      RACE: "응원하는 선수를 골라주세요.",
                      NUMBER_GUESS: "범위 안에 있는 숫자를 입력하세요.",
                      SEQUENTIAL: "닉네임을 확인하고 순위 추첨에 참여하세요.",
                      RPS: "이기면 다음 판으로! 전원 탈락하면 다시 도전해요.",
                      KEYWORD: self?.keyword
                        ? "선착순 키워드 · " + self.keyword
                        : "화면에 나온 단어를 빠르게 입력하세요.",
                      BOX_OPEN: "상자를 한 번만 열 수 있어요.",
                    } as Record<string, string>
                  )[t] || text?.desc}{" "}
                  {["QUIZ", "NUMBER_GUESS"].includes(t) && "정답은 결과 발표 때 공개돼요."}
                </p>
                {t !== "VOTE" && !m.joined && (
                  <input
                    autoComplete="off"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="방송용 별명 (실명·연락처 제외)"
                    maxLength={40}
                  />
                )}
                {t !== "VOTE" && (
                  <small>
                    당첨 시 경품 지급을 위해 이름·연락처·저장한 배송지가 판매자에게 제공돼요. 닉네임은 방송에
                    공개될 수 있어요.
                  </small>
                )}
                {p.seconds != null && <b>남은 시간 {p.seconds}초</b>}
                <fieldset disabled={disabled} style={{ display: "grid", gap: 10 }}>
                  {t === "PAIRS" ? (
                    <>
                      <div className="kbg-grid">
                        {Array.from({ length: 8 }, (_, i) => (
                          <button
                            className={m.matched?.includes(i) ? "on" : ""}
                            key={i}
                            disabled={m.matched?.includes(i) || (m.last?.length === 1 && m.last[0] === i)}
                            onClick={() => send(i)}
                            aria-label={i + 1 + "번 카드"}
                          >
                            {m.tiles?.[i] != null ? <ProductTile index={m.tiles[i]} /> : "?"}
                          </button>
                        ))}
                      </div>
                      <p>남은 기회 {8 - (m.attempts || 0)}회</p>
                    </>
                  ) : t === "RACE" || t === "RPS" ? (
                    <div className="kbg-picks">
                      {(t === "RACE" ? racers : hands).map((v, i) => (
                        <button key={v} onClick={() => send(i)}>
                          {t === "RACE" ? <Buddy tone={i} /> : ["✌️", "✊", "✋"][i]}
                          {v}
                        </button>
                      ))}
                    </div>
                  ) : t === "QUIZ" || t === "VOTE" ? (
                    <>
                      <h2>{c.question || c.topic}</h2>
                      {c.choices?.map((v: string, i: number) => (
                        <button key={i} onClick={() => send(i)}>
                          {i + 1}. {v}
                        </button>
                      ))}
                    </>
                  ) : t === "BAG" ? (
                    <>
                      {c.goods.map((v: any, i: number) => (
                        <div key={i} style={{ display: "flex", gap: 5, alignItems: "center" }}>
                          <button
                            style={{ flex: 1 }}
                            className={bag.includes(i) ? "on" : ""}
                            onClick={() => setBag(bag.includes(i) ? bag.filter((b) => b !== i) : [...bag, i])}
                          >
                            {v.name} · {v.price.toLocaleString()}원
                          </button>
                          {v.id && (
                            <a
                              href={"/products/" + encodeURIComponent(v.id)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              보기
                            </a>
                          )}
                        </div>
                      ))}
                      <button
                        className="kbg-main"
                        disabled={!total || total > c.budget}
                        onClick={() => send(bag)}
                      >
                        {total.toLocaleString()} / {c.budget.toLocaleString()}원 · 제출
                      </button>
                    </>
                  ) : (
                    <>
                      {(t === "KEYWORD" || t === "NUMBER_GUESS") && (
                        <input
                          type={t === "NUMBER_GUESS" ? "number" : "text"}
                          value={entry}
                          onChange={(e) => setEntry(e.target.value)}
                          placeholder={t === "KEYWORD" ? "방송에 나온 키워드" : c.min + " ~ " + c.max}
                        />
                      )}
                      <button className="kbg-main" onClick={() => send()}>
                        {t === "BOX_OPEN" ? "🎁 상자 열기" : t === "BINGO" ? "빙고판 받기" : "참여하기"}
                      </button>
                    </>
                  )}
                </fieldset>
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" style={{ color: "#aa184a" }}>
            {error}
          </p>
        )}
      </div>
      <Party event={g.event || personal} offset={(g as any).offset} />
    </main>
  );
}
