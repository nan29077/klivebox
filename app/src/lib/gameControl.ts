import { createHash, randomInt, randomUUID } from "node:crypto";
import type { Prisma, Game, GameParticipant } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/totp";
import { newOverlayToken } from "./gameSecrets";
import { allowsRedraw, bingoAt, celebration, defaults, layoutOf, readObj, revealDelay } from "./gameStudio";
import { usesItems, usesParticipants, validateGameInput } from "./gameTypes";
import { invalidateHotCache } from "./hotCache";
import { publishLiveGame } from "./live/productEvents";
import { parseJsonArray } from "./utils";

type Db = Prisma.TransactionClient;
type Entry = Pick<GameParticipant, "name" | "userId" | "entry">;
export class GameError extends Error {}
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new GameError(msg);
}
export function shuffled<T>(v: T[]) {
  const a = v.slice();
  for (let i = a.length - 1; i > 0; --i) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function gameError(e: unknown) {
  if (e instanceof GameError) return Response.json({ error: e.message }, { status: 409 });
  console.error("게임 처리 실패", e instanceof Error ? e.name : "error");
  return Response.json({ error: "게임 처리에 실패했습니다. 다시 시도해주세요." }, { status: 500 });
}
export async function lockGame(db: Db, id: string) {
  await db.$queryRaw`SELECT id FROM games WHERE id = ${id} FOR UPDATE`;
  const g = await db.game.findUnique({ where: { id } });
  check(g && !g.archivedAt, "게임을 찾을 수 없습니다");
  return g;
}
// 쿠폰 설정 변경과 당첨 처리에 같은 잠금을 사용한다.
export async function editGameCoupon<T>(
  gameId: string,
  couponId: string | null,
  edit: (db: Db) => Promise<T>,
) {
  return prisma.$transaction(
    async (db) => {
      await lockGame(db, gameId);
      check(
        !(await db.gameRun.count({ where: { gameId, status: "RUNNING" } })) &&
          !(await db.gameWinner.count({ where: { gameId, userId: null } })),
        "진행 중이거나 당첨자 확인을 기다리는 게임입니다.",
      );
      if (couponId)
        check(
          !(await db.userGameCoupon.count({ where: { gameId, gameCouponId: couponId } })),
          "이미 발급한 쿠폰입니다.",
        );
      return edit(db);
    },
    { isolationLevel: "ReadCommitted" },
  );
}
export async function getRoom(sellerId: string, db: Db = prisma) {
  return db.gameRoom.upsert({
    where: { sellerId },
    create: { sellerId, token: newOverlayToken() },
    update: {},
  });
}
function blankRun(gameId: string, layout = defaults) {
  return {
    gameId,
    roundId: randomUUID(),
    startedAt: new Date(),
    progress: "{}",
    layout: JSON.stringify(layout),
    event: null,
    closedAt: null,
  };
}
export async function recordWinners(
  db: Db,
  g: Game,
  roundId: string,
  entries: Entry[],
  liveId: string | null,
  publicAt = new Date(),
  claim?: { id: string; by: string },
) {
  const cfg = readObj(g.config);
  const unique = [...new Map(entries.filter((x) => x.userId).map((x) => [x.userId!, x])).values()];
  if (!unique.length) return;
  const users = await db.user.findMany({
    where: { id: { in: unique.map((p) => p.userId!) } },
    select: {
      id: true,
      name: true,
      phone: true,
      zipCode: true,
      address1: true,
      address2: true,
      addresses: {
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { name: true, phone: true, zipCode: true, address1: true, address2: true },
      },
    },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));
  const awards = unique.map((p, i) => {
    const u = userMap.get(p.userId!);
    check(u, "회원 정보를 찾을 수 없습니다");
    const a = u.addresses[0],
      ship = a ?? u;
    const delivery = encryptSecret(
      JSON.stringify({
        name: u.name,
        phone: u.phone,
        recipient: a?.name || u.name,
        recipientPhone: a?.phone || u.phone,
        zipCode: ship.zipCode,
        address1: ship.address1,
        address2: ship.address2,
      }),
    );
    const box = g.type === "BOX_OPEN" ? readObj(p.entry) : null;
    const prize =
      box?.label || (g.type === "SEQUENTIAL" && cfg.rewards?.[i]) || cfg.prize || cfg.reward || "";
    return {
      sellerId: g.sellerId,
      liveId,
      publicAt,
      confirmedAt: new Date(),
      gameId: g.id,
      roundId,
      title: g.title,
      type: g.type,
      userId: u.id,
      nickname: p.name,
      delivery,
      prize: String(prize).slice(0, 90),
      place: g.type === "SEQUENTIAL" ? i + 1 : null,
      coupons: 0,
      eligible: !box || box.kind === "COUPON",
    };
  });
  const coupons = await db.gameCoupon.findMany({
    where: { gameId: g.id },
    include: { issuedCoupons: { select: { userId: true } } },
  });
  for (const c of coupons) {
    const issued = new Set(c.issuedCoupons.map((v) => v.userId));
    const grants = [];
    for (const w of awards) {
      if (!w.eligible || issued.has(w.userId) || (c.maxIssueCount != null && issued.size >= c.maxIssueCount))
        continue;
      grants.push({
        gameCouponId: c.id,
        userId: w.userId,
        sellerId: g.sellerId,
        gameId: g.id,
        code:
          (c.code || "GAME").toUpperCase().slice(0, 14) +
          "-" +
          randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
        expiresAt: new Date(Date.now() + 86400000 * c.validDays),
      });
      w.coupons++;
      issued.add(w.userId);
    }
    if (grants.length) await db.userGameCoupon.createMany({ data: grants });
  }
  if (claim) {
    const { delivery, userId, coupons, confirmedAt } = awards[0];
    const changed = await db.gameWinner.updateMany({
      where: { id: claim.id, sellerId: g.sellerId, userId: null },
      data: { delivery, userId, coupons, confirmedAt, confirmedBy: claim.by },
    });
    check(changed.count === 1, "이미 확인한 당첨 건입니다.");
  } else await db.gameWinner.createMany({ data: awards.map(({ eligible, ...a }) => a) });
}
export const claimHash = (winner: string, code: string) =>
  createHash("sha256")
    .update(winner + "|" + code.trim().toUpperCase())
    .digest("hex");

export async function confirmClaim(sellerId: string, by: string, id: string, code: string) {
  return prisma.$transaction(
    async (db) => {
      const w = await db.gameWinner.findFirst({
        where: { id, sellerId, userId: null, publicAt: { lte: new Date() } },
      });
      check(w && usesItems(w.type), "확인 가능한 당첨 건이 없습니다.");
      await db.$queryRaw`SELECT id FROM games WHERE id = ${w.gameId} FOR UPDATE`;
      const game = await db.game.findUniqueOrThrow({ where: { id: w.gameId } });
      const codeHash = claimHash(id, code);
      const claim = await db.gameClaim.findUnique({ where: { codeHash } });
      check(
        claim &&
          (await db.gameClaim.deleteMany({ where: { codeHash, expiresAt: { gt: new Date() } } })).count === 1,
        "회원 확인 번호가 다르거나 만료됐어요.",
      );
      await recordWinners(
        db,
        { ...game, sellerId },
        w.roundId,
        [{ userId: claim.userId, name: w.nickname, entry: null }],
        w.liveId,
        new Date(),
        { id, by },
      );
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export function decide(
  type: string,
  c: any,
  people: Entry[],
  progress: any,
  items: string[],
  prior?: Record<string, any>,
) {
  let selected: Entry[] = [];
  let result: Record<string, any> = {};
  const take = Math.max(1, Number(c.winnerCount) || 1);
  const draw = (a: Entry[]) => shuffled(a).slice(0, take);
  const state = (p: Entry) => readObj(p.entry);
  switch (type) {
    case "KEYWORD":
      selected = people
        .filter((p) => p.entry?.trim().toLowerCase() === c.keyword.trim().toLowerCase())
        .slice(0, take);
      result.keyword = c.keyword;
      break;
    case "NUMBER_GUESS": {
      const diff = (p: Entry) => Math.abs(Number(p.entry) - Number(c.answer));
      selected = people
        .filter((p) => c.mode !== "exact" || diff(p) === 0)
        .sort((a, b) => diff(a) - diff(b))
        .slice(0, take);
      result = { answer: c.answer, mode: c.mode };
      break;
    }
    case "QUIZ": {
      const correct = people.filter((p) => Number(p.entry) === Number(c.answerIndex));
      selected = c.winnerCount ? draw(correct) : correct;
      result = { correctCount: correct.length, answerIndex: c.answerIndex };
      break;
    }
    case "VOTE": {
      const counts = c.choices.map(
        (_: unknown, i: number) => people.filter((p) => Number(p.entry) === i).length,
      );
      const idx = people.length ? counts.indexOf(Math.max(...counts)) : -1;
      return {
        selected,
        result: {
          choices: c.choices,
          counts,
          total: people.length,
          winnerIndex: idx,
          winnerLabel: c.choices[idx] || "",
        },
      };
    }
    case "BOX_OPEN":
      selected = people.filter((p) => ["PRODUCT", "COUPON"].includes(state(p).kind));
      break;
    case "SEQUENTIAL": {
      const pool = people;
      selected = shuffled(pool).slice(0, Math.max(1, Number(c.rankCount) || 3));
      result.ranks = selected.map((p, i) => ({ rank: i + 1, name: p.name, reward: c.rewards?.[i] || "" }));
      break;
    }
    case "RACE": {
      const team = prior?.team ?? randomInt(5);
      result.team = team;
      selected = draw(people.filter((p) => Number(p.entry) === team));
      break;
    }
    case "BINGO": {
      const calls = progress.calls ?? [];
      const at = (p: Entry) => bingoAt(state(p).board, calls);
      const best = prior?.firstLine ?? Math.min(...people.map(at));
      check(Number.isFinite(best), "아직 빙고가 없어요. 상품을 더 뽑아주세요.");
      selected = draw(people.filter((p) => at(p) === best));
      result.calls = calls;
      result.firstLine = best;
      break;
    }
    case "PAIRS":
      selected = draw(people.filter((p) => state(p).matched?.length === 8));
      break;
    case "BAG": {
      const best =
        prior?.total ?? (people.length ? Math.max(...people.map((p) => Number(state(p).total))) : null);
      selected = draw(people.filter((p) => state(p).total === best));
      result.total = best;
      break;
    }
    case "RPS": {
      const hand = progress.hand ?? c.hand,
        stage = progress.stage ?? 1;
      const players = people.filter((p) => state(p).stage === stage);
      check(players.length, "이번 판에 참여한 시청자가 없어요.");
      const survivors = players.filter((p) => (state(p).hand - hand + 3) % 3 === 1);
      if (!survivors.length || survivors.length > take)
        return {
          selected,
          result: {
            next: (survivors.length ? survivors : players).map((p) => p.userId),
            last: hand,
            rematch: !survivors.length,
          },
        };
      selected = survivors;
      result.hand = hand;
      break;
    }
    default:
      throw new GameError("게임을 확인해주세요.");
  }
  result.winners = selected.map((p) => (type === "NUMBER_GUESS" ? p.name + " (" + p.entry + ")" : p.name));
  return { result, selected };
}

export const runKey = (sellerId: string, gameId: string) => ({ sellerId_gameId: { sellerId, gameId } });

export function goalFilter(sellerId: string, liveId: string | null, startedAt: Date) {
  return {
    sellerId,
    liveStreamId: liveId ?? "no-broadcast",
    paymentStatus: "COMPLETED" as const,
    cancelledAt: null,
    refundedAt: null,
    paidAt: { gte: startedAt },
  };
}

export async function controlGame(
  sellerId: string,
  allowed: string[],
  id: string,
  action: string,
  body: any = {},
) {
  const response = await prisma.$transaction(
    async (db) => {
      await getRoom(sellerId, db);
      await db.$queryRaw`SELECT sellerId FROM game_rooms WHERE sellerId = ${sellerId} FOR UPDATE`;
      const room = await db.gameRoom.findUniqueOrThrow({ where: { sellerId } });
      const g = await lockGame(db, id);
      check(allowed.includes(g.sellerId), "게임에 접근할 수 없어요.");
      const where = runKey(sellerId, id);
      const previous = await db.gameRun.findUnique({ where });
      const run = previous ?? (await db.gameRun.create({ data: { sellerId, ...blankRun(id) } }));
      if (action !== "delete" && action !== "update")
        check(
          (body.roundId === "" &&
            previous?.status === "IDLE" &&
            ["layout", "start", "show"].includes(action)) ||
            body.roundId === (previous?.roundId ?? ""),
          "회차가 바뀌었어요. 새로고침 후 시도해주세요.",
        );
      const active = run.status === "RUNNING";
      const patch = (data: Prisma.GameRunUpdateInput) => db.gameRun.update({ where, data });
      const cfg = readObj(g.config),
        items = parseJsonArray(g.items),
        progress = readObj(run.progress);
      const oldLayout = readObj(run.layout),
        layout = layoutOf(body.layout ?? oldLayout);
      const alternate = layout.portrait === oldLayout.portrait ? oldLayout.alternate : layoutOf(oldLayout);
      const runLayout = JSON.stringify({ ...layout, alternate });
      const show = async (visible: boolean) => {
        if (visible && room.gameId && room.gameId !== id) {
          const prev = await db.gameRun.findUnique({ where: runKey(sellerId, room.gameId) });
          check(
            !prev || prev.sellerId !== sellerId || prev.status !== "RUNNING",
            "진행 중인 게임을 먼저 발표하거나 종료해주세요.",
          );
        }
        await db.gameRoom.update({ where: { sellerId }, data: { gameId: id, visible } });
      };
      if (action === "delete" || action === "update") {
        check(g.sellerId === sellerId, "원래 게임을 만든 방송실에서 수정해 주세요.");
        check(
          !(await db.gameRun.count({ where: { gameId: id, status: "RUNNING" } })),
          "다른 방을 포함해 게임을 종료한 뒤 변경해 주세요.",
        );
        await db.gameRoom.updateMany({ where: { gameId: id }, data: { gameId: null, visible: false } });
        if (action === "delete") {
          await db.game.update({
            where: { id },
            data: { archivedAt: new Date(), status: "IDLE", result: null },
          });
          return null;
        }
        const config = body.config ?? cfg;
        const clean = Array.isArray(body.items)
          ? body.items
              .map(String)
              .map((s: string) => s.trim())
              .filter(Boolean)
          : items;
        const title = String(body.title ?? g.title).trim();
        const error = validateGameInput(g.type, title, clean, config);
        check(!error, error ?? "게임 설정 오류");
        const runs = await db.gameRun.findMany({ where: { gameId: id } });
        for (const old of runs) {
          await db.gameEntry.deleteMany({ where: { roundId: old.roundId } });
          await db.gameRun.update({
            where: runKey(old.sellerId, id),
            data: { ...blankRun(id), layout: old.layout, status: "IDLE", result: null, liveId: null },
          });
        }
        return db.game.update({
          where: { id },
          data: {
            title,
            items: JSON.stringify(clean),
            config: JSON.stringify(config),
            status: "IDLE",
            result: null,
          },
        });
      }
      if (action === "layout") {
        return patch({ layout: runLayout });
      }
      if (action === "show" || action === "hide") {
        if (action === "hide") check(room.gameId === id, "현재 송출 중인 게임을 확인해주세요.");
        await show(action === "show");
        await patch({ layout: runLayout, event: null });
        return db.gameRun.findUniqueOrThrow({ where });
      }
      if (action === "start") {
        check(!active || usesItems(g.type), "이미 진행 중인 게임이에요.");
        await show(true);
        const live = await db.liveStream.findFirst({
          where: { sellerId, status: "LIVE" },
          orderBy: { startedAt: "desc" },
          select: { id: true },
        });
        const next = {
          ...blankRun(id, layout),
          layout: runLayout,
          liveId: live?.id ?? null,
          status: "RUNNING",
        };
        let result: any = null;
        if (usesItems(g.type)) {
          check(items.length >= 2, "항목을 두 개 이상 입력해주세요.");
          const index = randomInt(items.length);
          const selected = body.selectedIndex;
          check(
            selected === undefined ||
              (Number.isInteger(selected) && selected >= 0 && selected < items.length),
            "출발 번호를 확인해주세요.",
          );
          result =
            g.type === "LADDER"
              ? { ...computeLadderResult(items), activeIndex: selected ?? 0 }
              : { winner: items[index], index };
        }
        await db.gameEntry.deleteMany({ where: { roundId: run.roundId } });
        if (result) {
          const picked = "winner" in result ? result.winner : result.order[result.activeIndex];
          const miss = /^(꽝|미당첨|다음 기회에)[!. ]*$/.test(picked.trim());
          result = { ...result, miss, revealedAt: next.startedAt.getTime() };
          if (!miss)
            await db.gameWinner.create({
              data: {
                gameId: id,
                sellerId,
                liveId: next.liveId,
                roundId: next.roundId,
                title: g.title,
                type: g.type,
                nickname: picked.slice(0, 100),
                prize: String(cfg.prize || picked).slice(0, 90),
                place: 1,
                publicAt: new Date(next.startedAt.getTime() + revealDelay(g.type, result)),
              },
            });
        }
        const ev = celebration(layout, g.type, result, revealDelay(g.type, result));
        if (ev) ev.at = next.startedAt.getTime() + revealDelay(g.type, result);
        return patch({
          ...next,
          result: result ? JSON.stringify(result) : null,
          event: ev ? JSON.stringify(ev) : null,
        });
      }
      if (action === "stop" || action === "reset") {
        await db.gameEntry.deleteMany({ where: { roundId: run.roundId } });
        if (room.gameId === id) await show(false);
        return patch({ ...blankRun(id), layout: runLayout, status: "IDLE", result: null, liveId: null });
      }
      if (action === "replay" || action === "cancel") {
        const result = readObj(run.result);
        if (action === "replay")
          check(Date.now() >= (result.revealedAt ?? 0) + revealDelay(g.type, result), "발표 중입니다.");
        const ev = action === "replay" ? celebration(layout, g.type, result) : null;
        if (action === "replay") check(ev, "재생할 효과 또는 당첨 결과가 없어요.");
        await patch({ event: ev ? JSON.stringify(ev) : null, layout: runLayout });
        return db.gameRun.findUniqueOrThrow({ where });
      }
      const redraw = action === "redraw";
      const prior = redraw ? readObj(run.result) : undefined;
      if (redraw) {
        check(
          run.status === "FINISHED" && allowsRedraw(g.type) && room.gameId === id && room.visible,
          "이 회차는 다시 추첨할 수 없어요.",
        );
        check(
          typeof prior.revealedAt === "number" &&
            body.revealedAt === prior.revealedAt &&
            Date.now() >= prior.revealedAt + revealDelay(g.type, prior),
          "이미 추첨했거나 발표 중입니다.",
        );
      } else check(active, "진행 중인 게임이 아니거나 이미 발표했어요.");
      if (action === "close") {
        check(usesParticipants(g.type) && !run.closedAt, "참여를 마감할 수 없어요.");
        await patch({ closedAt: new Date(), layout: runLayout });
        return db.gameRun.findUniqueOrThrow({ where });
      }
      if (action === "call" && g.type === "BINGO") {
        const calls: number[] = progress.calls || [];
        const available = shuffled([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((n) => !calls.includes(n)));
        check(
          available.length && (await db.gameEntry.count({ where: { roundId: run.roundId } })),
          "참여자가 없거나 상품을 모두 뽑았어요.",
        );
        await patch({
          closedAt: run.closedAt || new Date(),
          progress: JSON.stringify({ calls: [...calls, available[0]] }),
        });
        return db.gameRun.findUniqueOrThrow({ where });
      }
      if (action === "next" && g.type === "RPS" && progress.waiting) {
        check([0, 1, 2].includes(body.hand), "가위바위보를 선택해주세요.");
        await patch({
          closedAt: null,
          progress: JSON.stringify({ ...progress, hand: body.hand, waiting: false }),
        });
        return db.gameRun.findUniqueOrThrow({ where });
      }
      if (action === "goal" && g.type === "GOAL_GAUGE") {
        if (run.result) return db.gameRun.findUniqueOrThrow({ where });
        const count = await db.order.count({
          where: goalFilter(sellerId, run.liveId, run.startedAt),
        });
        check(count >= Number(cfg.target || 100), "아직 목표 달성 전입니다.");
        const result = { achieved: true, count, revealedAt: Date.now() };
        await patch({ event: JSON.stringify(celebration(layout, g.type, result)) });
        return patch({ result: JSON.stringify(result) });
      }
      check(redraw || ["finish", "announce"].includes(action), "알 수 없는 요청입니다.");
      if (!usesParticipants(g.type)) {
        await patch({ event: null });
        if (room.gameId === id) await show(false);
        return patch({ status: "FINISHED" });
      }
      check(!progress.waiting, "다음 판을 먼저 열어주세요.");
      const people = await db.gameEntry.findMany({
        where: { roundId: run.roundId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      // 회차와 최초 우승 조건은 그대로 유지한다. 이전 당첨자는 재추첨 대상에서 제외한다.
      const previousWinners = redraw
        ? await db.gameWinner.findMany({ where: { roundId: run.roundId }, select: { userId: true } })
        : [];
      const won = new Set(previousWinners.map((w) => w.userId));
      const { result, selected } = decide(
        g.type,
        cfg,
        people.filter((p) => !won.has(p.userId)),
        progress,
        items,
        prior,
      );
      if (redraw) check(selected.length, "추가로 당첨될 수 있는 참여자가 없어요.");
      if (result.next) {
        await patch({
          closedAt: new Date(),
          progress: JSON.stringify({
            stage: (progress.stage || 1) + 1,
            waiting: true,
            last: result.last,
            rematch: result.rematch,
            eligible: result.next,
          }),
        });
        return db.gameRun.findUniqueOrThrow({ where });
      }
      result.revealedAt = Math.max(Date.now(), (prior?.revealedAt ?? 0) + 1);
      const publicAt = new Date(result.revealedAt + revealDelay(g.type, result));
      if (g.type !== "BOX_OPEN")
        await recordWinners(db, { ...g, sellerId }, run.roundId, selected, run.liveId, publicAt);
      const event = celebration(layout, g.type, result, revealDelay(g.type, result));
      if (event) event.at = publicAt.getTime();
      await patch({
        closedAt: run.closedAt || new Date(),
        event: event ? JSON.stringify(event) : null,
        layout: runLayout,
      });
      return patch({ status: "FINISHED", result: JSON.stringify(result) });
    },
    { isolationLevel: "ReadCommitted", timeout: 20000 },
  );
  invalidateHotCache("active-game:");
  invalidateHotCache("scene:" + id);
  // 시청 화면은 게임이 없을 때 천천히 확인하므로 바뀐 순간을 알려 준다(2026-12-22)
  void prisma.liveStream.findFirst({ where: { sellerId, status: "LIVE" }, select: { id: true } })
    .then(live => { if (live) publishLiveGame(live.id); }).catch(() => {});
  return response;
}

function generateLadderRungs(n: number) {
  const rows = Math.max(8, n * 3);
  const rungs: { row: number; col: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const indices = Array.from({ length: n - 1 }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const used = new Set<number>();
    for (const col of indices) {
      if (!used.has(col) && !used.has(col - 1) && !used.has(col + 1)) {
        if (randomInt(2) === 0) {
          rungs.push({ row, col });
          used.add(col);
        }
      }
    }
  }
  return { rungs, rows };
}

function computeLadderResult(items: string[]) {
  const n = items.length;
  const { rungs, rows } = generateLadderRungs(n);
  const order = items.map((_, startCol) => {
    let col = startCol;
    for (let row = 0; row < rows; row++) {
      const goRight = rungs.some((r) => r.row === row && r.col === col);
      const goLeft = rungs.some((r) => r.row === row && r.col === col - 1);
      if (goRight) col = Math.min(col + 1, n - 1);
      else if (goLeft) col = Math.max(col - 1, 0);
    }
    return items[col];
  });
  return { rungs, rows, order };
}
