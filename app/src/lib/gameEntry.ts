import { randomInt } from "node:crypto";
import { prisma } from "./prisma";
import { GameError, lockGame, recordWinners, shuffled } from "./gameControl";
import { readObj, deadline, modeOf } from "./gameStudio";
import { usesParticipants } from "./gameTypes";

const ensure = (condition: unknown, message = "참여 내용을 확인해주세요.") => {
  if (!condition) throw new GameError(message);
};
export function mine(type: string, entry: string | null, progress: any, userId: string) {
  const p = readObj(entry);
  const eligible = !progress.eligible || progress.eligible.includes(userId);
  if (type === "RPS") return { eligible, joined: p.stage === (progress.stage || 1), hand: p.hand };
  if (entry == null) return { joined: false };
  if (type === "PAIRS") {
    const open = [...(p.matched || []), ...(p.last || [])];
    return {
      joined: true,
      matched: p.matched,
      attempts: p.attempts,
      last: p.last,
      tiles: p.deck.map((n: number, i: number) => (open.includes(i) ? n : null)),
    };
  }
  if (type === "BINGO") return { joined: true, board: p.board };
  if (type === "BOX_OPEN") return { joined: true, box: p };
  return { joined: true, entry };
}
export async function participate(id: string, userId: string, defaultName: string, body: any) {
  return prisma.$transaction(
    async (db) => {
      const game = await lockGame(db, id);
      ensure(typeof body.roundId === "string" && usesParticipants(game.type), "회차를 확인해주세요.");
      const run = await db.gameRun.findUnique({ where: { roundId: body.roundId } });
      if (!run || run.gameId !== id || run.status !== "RUNNING" || run.closedAt)
        throw new GameError("참여가 마감됐거나 회차가 변경됐어요.");
      const room = await db.gameRoom.findUnique({ where: { sellerId: run.sellerId } });
      ensure(room?.gameId === id && room.visible, "현재 참여를 받고 있지 않습니다.");
      const live = run.liveId
        ? await db.liveStream.findUnique({
            where: { id: run.liveId },
            select: { status: true, isPaused: true },
          })
        : null;
      ensure(!run.liveId || (live?.status === "LIVE" && !live.isPaused), "현재 방송이 진행 중이 아닙니다.");
      const mode = modeOf(game.type, readObj(game.config));
      ensure(
        mode === "both" || mode === (body.via === "click" ? "click" : "qr"),
        "올바른 경로로 참여해 주세요.",
      );
      const prev = await db.gameEntry.findUnique({
        where: { roundId_userId: { roundId: run.roundId, userId } },
      });
      const cfg = readObj(game.config),
        progress = readObj(run?.progress),
        old = readObj(prev?.entry);
      const limit = run && deadline(game.type, cfg, run.startedAt.getTime());
      ensure(!limit || Date.now() < limit, "제한 시간이 지났어요.");
      const value = String(body.entry ?? "").trim(),
        index = Number(value);
      const name =
        game.type === "VOTE"
          ? "익명"
          : (String(body.name ?? "").trim() || defaultName || "참여자").slice(0, 40);
      ensure(!/(?:01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}|@)/.test(name), "별명에 연락처를 입력할 수 없어요.");
      let entry = value;
      let boardKey: string | undefined;
      if (prev && !["PAIRS", "RPS", "BOX_OPEN"].includes(game.type)) ensure(false, "이미 참여한 회차예요.");
      switch (game.type) {
        case "KEYWORD":
          ensure(value.length > 0 && value.length <= 100);

          break;
        case "NUMBER_GUESS":
          ensure(
            value &&
              Number.isFinite(index) &&
              index >= Number(cfg.min ?? -Infinity) &&
              index <= Number(cfg.max ?? Infinity),
          );
          entry = String(index);
          break;
        case "QUIZ":
        case "VOTE":
        case "RACE":
          ensure(
            value &&
              Number.isInteger(index) &&
              index >= 0 &&
              index < (game.type === "RACE" ? 5 : cfg.choices.length),
          );
          entry = String(index);
          break;
        case "SEQUENTIAL":
          entry = "참여";
          break;
        case "BOX_OPEN": {
          ensure(!prev, "이미 박스를 열었어요.");
          const boxes: any[] = cfg.boxes;
          const weights = boxes.map((b) => Math.max(0, Number(b.prob) || 0)),
            sum = weights.reduce((a, b) => a + b, 0);
          let pos = (randomInt(1_000_000_000) / 1_000_000_000) * sum;
          const i = sum ? weights.findIndex((w) => (pos -= w) < 0) : randomInt(boxes.length);
          const { kind, label } = boxes[i >= 0 ? i : boxes.length - 1];
          entry = JSON.stringify({ kind, label, boxIndex: i });
          break;
        }
        case "RPS": {
          const stage = progress.stage || 1;
          ensure(
            value &&
              [0, 1, 2].includes(index) &&
              body.stage === stage &&
              (!progress.eligible || progress.eligible.includes(userId)) &&
              old.stage !== stage,
            "이번 판에는 더 이상 참여할 수 없어요.",
          );
          entry = JSON.stringify({ stage, hand: index });
          break;
        }
        case "BINGO":
          ensure(!prev && !progress.calls?.length);
          for (let attempt = 0; attempt < 32; attempt++) {
            const board = shuffled([0, 1, 2, 3, 4, 5, 6, 7, 8]);
            const key = board.join("");
            if (
              await db.gameEntry.findUnique({
                where: { roundId_boardKey: { roundId: run.roundId, boardKey: key } },
              })
            )
              continue;
            entry = JSON.stringify({ board });
            boardKey = key;
            break;
          }
          ensure(boardKey, "빙고판을 다시 신청해 주세요.");
          break;
        case "PAIRS": {
          const deck: number[] = old.deck || shuffled([0, 0, 1, 1, 2, 2, 3, 3]);
          const matched: number[] = old.matched || [];
          let attempts = old.attempts || 0;
          const last: number[] = old.last?.length === 1 ? old.last : [];
          ensure(
            value &&
              Number.isInteger(index) &&
              index >= 0 &&
              index < 8 &&
              !matched.includes(index) &&
              !last.includes(index) &&
              attempts < 8,
          );
          last.push(index);
          if (last.length === 2) {
            attempts++;
            if (deck[last[0]] === deck[last[1]]) matched.push(...last);
          }
          entry = JSON.stringify({ deck, matched, last, attempts });
          break;
        }
        case "BAG": {
          const picks = body.entry;
          ensure(
            Array.isArray(picks) &&
              picks.length > 0 &&
              picks.length <= cfg.goods.length &&
              new Set(picks).size === picks.length &&
              picks.every((i: number) => Number.isInteger(i) && cfg.goods[i]),
          );
          const total = picks.reduce((s: number, i: number) => s + cfg.goods[i].price, 0);
          ensure(total <= cfg.budget, "예산을 초과했어요.");
          entry = JSON.stringify({ picks, total });
          break;
        }
        default:
          throw new GameError("참여할 수 없는 게임입니다.");
      }
      if (prev)
        await db.gameEntry.update({
          where: { id: prev.id },
          data: { entry },
        });
      else await db.gameEntry.create({ data: { userId, name, entry, roundId: run.roundId, boardKey } });
      if (game.type === "BOX_OPEN" && readObj(entry).kind !== "MISS")
        await recordWinners(
          db,
          { ...game, sellerId: run.sellerId },
          run.roundId,
          [{ userId, name, entry }],
          run.liveId,
        );
      return {
        success: true,
        mine: mine(game.type, entry, progress, userId),
        result: game.type === "BOX_OPEN" ? readObj(entry).label : undefined,
      };
    },
    { isolationLevel: "ReadCommitted", timeout: 12000 },
  );
}
