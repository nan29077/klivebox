import { prisma } from "./prisma";
import { hotCached } from "./hotCache";
import { controlGame, runKey, goalFilter } from "./gameControl";
import { overlayKeyMatches, publicGameConfig } from "./gameSecrets";
import { readObj, deadline, revealDelay, layoutOf, modeOf, bingoAt, type GameView } from "./gameStudio";
import { parseJsonArray } from "./utils";

// 승자 정보는 공개 시각 이후에만 노출한다. 송출기는 결과 연출을 미리 준비한다.
export async function scene(
  id: string,
  key?: string | null,
  owner?: string,
  round?: string | null,
  output = false,
) {
  const snap = await hotCached(
    "scene:" + id + ":" + (owner ? "room:" + owner : round ? "round:" + round : "home"),
    350,
    async () => {
      const base = await prisma.game.findUnique({ where: { id, archivedAt: null } });
      if (!base) return null;
      const r = await prisma.gameRun.findUnique({
        where: owner ? runKey(owner, id) : round ? { roundId: round } : runKey(base.sellerId, id),
      });
      if ((round && !r) || (r && r.gameId !== id)) return null;
      const g = {
        ...base,
        sellerId: r?.sellerId ?? owner ?? base.sellerId,
        status: r?.status ?? "IDLE",
        result: r?.result ?? null,
      };
      const room = await prisma.gameRoom.findUnique({ where: { sellerId: g.sellerId } });
      const c = readObj(g.config),
        p = readObj(r?.progress),
        mode = modeOf(g.type, c);
      const rows = mode
        ? await prisma.gameEntry.findMany({ where: { roundId: r?.roundId ?? "" }, select: { entry: true } })
        : [];
      const counts = (g.type === "RACE" ? [0, 1, 2, 3, 4] : c.choices || []).map(
        (_: unknown, i: number) => rows.filter((v) => Number(v.entry) === i).length,
      );
      const goalCurrent =
        g.type === "GOAL_GAUGE"
          ? await prisma.order.count({
              where: goalFilter(g.sellerId, r?.liveId ?? null, r?.startedAt ?? g.createdAt),
            })
          : 0;
      if (
        g.type === "GOAL_GAUGE" &&
        g.status === "RUNNING" &&
        !g.result &&
        goalCurrent >= Number(c.target || 100)
      ) {
        await controlGame(g.sellerId, [base.sellerId], id, "goal", { roundId: r?.roundId }).catch(() => {});
      }
      const limit = r && deadline(g.type, c, r.startedAt.getTime());
      const progress = {
        seconds: g.status === "RUNNING" && limit ? Math.max(0, Math.ceil((limit - Date.now()) / 1000)) : null,
        calls: p.calls,
        stage: p.stage || 1,
        last: p.last,
        rematch: p.rematch,
        remaining: p.eligible?.length,
        waiting: p.waiting,
        success: rows.filter((v) => {
          if (g.type === "KEYWORD") return v.entry?.toLowerCase() === c.keyword?.trim().toLowerCase();
          if (g.type === "PAIRS") return readObj(v.entry).matched?.length === 8;
          if (g.type === "BINGO")
            return Number.isFinite(bingoAt(readObj(v.entry).board || [], p.calls || []));
          if (g.type === "RPS") return readObj(v.entry).stage === (p.stage || 1);
          return false;
        }).length,
      };
      const view: GameView = {
        id,
        type: g.type,
        title: g.title,
        status: g.status,
        items: parseJsonArray(g.items),
        config: { ...publicGameConfig(g.type, c), prize: typeof c.prize === "string" ? c.prize : "" },
        layout: layoutOf(readObj(r?.layout)),
        alternate: readObj(r?.layout).alternate,
        hidden: !room?.visible || room.gameId !== id,
        event: r?.event ? JSON.parse(r.event) : null,
        progress,
        roundId: r?.roundId || "",
        startedAt: (r?.startedAt ?? g.updatedAt).getTime(),
        closed: !!r?.closedAt || progress.seconds === 0,
        mode,
        participantCount: rows.length,
        counts,
        goalCurrent,
        serverTime: Date.now(),
        result: g.result ? readObj(g.result) : null,
      };
      return {
        view,
        token: base.sellerId === g.sellerId ? g.overlayToken : null,
        seller: g.sellerId,
        keyword: c.keyword,
      };
    },
  );
  if (!snap) return null;
  const { view, token, seller, keyword } = snap;
  const trusted = owner === seller || overlayKeyMatches(token, key);
  const result = view.result;
  const now = Date.now();
  const pending = result && now < (result.revealedAt ?? view.startedAt) + revealDelay(view.type, result);
  const visible = trusted || !pending;
  const hide = !view.layout.names;
  const safe =
    hide && result
      ? {
          ...result,
          winners: result.winners?.map(() => "당첨 확정"),
          winner: result.winner ? "당첨 확정" : undefined,
          order: result.order?.map(() => "당첨 확정"),
          ranks: result.ranks?.map((v: any) => ({ ...v, name: "" })),
        }
      : result;
  return {
    ...view,
    items: trusted && (!hide || (owner && !output)) ? view.items : view.items.map((_, i) => String(i + 1)),
    result: visible ? safe : null,
    status: !visible ? "RUNNING" : view.status,
    closed: view.closed || !!view.hidden || !visible,
    event: view.event && visible ? { ...view.event, name: hide ? "" : view.event.name } : null,
    config: {
      ...view.config,
      ...(view.type === "KEYWORD" && view.status !== "IDLE" && trusted ? { keyword } : {}),
    },
    serverTime: now,
  };
}

export async function roomView(sellerId: string) {
  const room = await prisma.gameRoom.findUnique({ where: { sellerId } });
  if (!room?.visible || !room.gameId) return null;
  const game = await prisma.game.findUnique({ where: { id: room.gameId }, select: { sellerId: true } });
  if (!game) return null;
  return scene(room.gameId, null, sellerId, null, true);
}
