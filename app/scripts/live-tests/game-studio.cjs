const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// node --env-file=.env --import tsx scripts/live-tests/game-studio.cjs
require("../klivebox-local-network.cjs");
const assert = require("node:assert/strict");
assert.equal(databaseUrl.pathname, "/klivebox_dev");
const { randomUUID } = require("node:crypto");
const Module = require("node:module"),
  original = Module._load;
let session = null;
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/auth") return { auth: async () => session };
  if (name === "@/lib/live/hostRoom") return { roomAuth: async () => session };
  return original.call(this, name, ...args);
};
const { prisma: db } = require("@/lib/prisma");
const { GAME_TYPES, defaultConfig, usesParticipants, usesItems } = require("@/lib/gameTypes");
const { controlGame, runKey, getRoom, confirmClaim } = require("@/lib/gameControl");
const { participate, mine } = require("@/lib/gameEntry");
const { scene, roomView } = require("@/lib/gameScene");
const { decryptSecret } = require("@/lib/totp");
const { invalidateHotCache } = require("@/lib/hotCache");
const active = require("@/app/api/live/[code]/active-game/route");
const stats = require("@/app/api/games/[id]/participate/route");
const sellerApi = require("@/app/api/seller/game-studio/route");
const claims = require("@/app/api/my/game-claim/route");
const overlay = require("@/app/api/overlay/game/route");
const tag = "gameqa" + randomUUID().slice(0, 8),
  s = tag + "s",
  other = tag + "o",
  rooms = [s, other];
const people = Array.from({ length: 8 }, (_, i) => tag + "b" + i);
const ids = [...rooms, ...people],
  u = people[0],
  url = "http://127.0.0.1:3099/api/";
const req = (body) => new Request(url, { method: "POST", body: JSON.stringify(body) });
const where = { sellerId: { in: rooms } };
const configs = {
  QUIZ: { choices: ["A", "B"], question: "가", answerIndex: 0 },
  KEYWORD: { keyword: "첫눈" },
  VOTE: { topic: "택일", choices: ["A", "B"] },
  GOAL_GAUGE: { target: 1 },
  BOX_OPEN: { boxes: [{ kind: "PRODUCT", prob: 1, label: "선물" }] },
};
const form = async (type, mode = "both", extra = {}) =>
  db.game.create({
    data: {
      sellerId: s,
      type,
      title: "리허설 " + type,
      items: '["구름","하늘","별"]',
      config: JSON.stringify({
        ...defaultConfig(type),
        ...configs[type],
        ...(usesParticipants(type) ? { modeJoin: mode } : {}),
        prize: "경품",
        ...extra,
      }),
    },
  });
const act = (g, action, run, extra = {}, room = s) =>
  controlGame(room, rooms, g.id, action, { roundId: run?.roundId || "", ...extra });
const play = (g, run, user, entry, via = "qr", stage = 1) =>
  participate(g.id, user, "별명", { roundId: run.roundId, entry, via, stage, name: "동일별명" });
const announce = (g, run) => act(g, "announce", run);
const fresh = async (g, run) => {
  invalidateHotCache("scene:");
  return scene(g.id, null, undefined, run.roundId);
};
const nowGame = async (room = s) => {
  invalidateHotCache("active-game:");
  return (await (await active.GET(new Request(url), { params: { code: room } })).json()).game;
};
async function seed() {
  for (const id of ids) {
    const seller = rooms.includes(id);
    await db.user.create({
      data: {
        id,
        name: "비공개성명",
        phone: "01000000000",
        address1: "프로필주소",
        email: id + "@klivebox.test",
        role: seller ? "SELLER" : "BUYER",
        ...(seller
          ? { sellerProfile: { create: { id, slug: id, shopName: "테스트샵", isApproved: true } } }
          : {}),
      },
    });
    if (seller)
      await db.liveStream.create({
        data: {
          id,
          sellerId: id,
          title: "검증",
          shareCode: id,
          status: "LIVE",
          startedAt: new Date(),
          platform: "IVS",
        },
      });
  }
  for (const [userId, isDefault, address1] of [
    [u, true, "기본주소"],
    [u, false, "일반주소"],
    [people[1], false, "이전주소"],
    [people[1], false, "최근주소"],
  ]) {
    await db.address.create({
      data: {
        userId,
        isDefault,
        address1,
        name: "수령인",
        phone: "01099999999",
        createdAt: new Date(Date.now() - (address1 === "이전주소" ? 90000 : 0)),
      },
    });
  }
}
async function cleanup() {
  await db.gameEntry.deleteMany({ where: { userId: { in: people } } });
  await db.gameClaim.deleteMany({ where: { userId: { in: people } } });
  for (const model of ["gameWinner", "gameRoom", "gameRun", "game", "order", "liveStream"])
    await db[model].deleteMany({ where });
  await db.address.deleteMany({ where: { userId: { in: people } } });
  await db.sellerProfile.deleteMany({ where: { id: { in: rooms } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}
async function playAll() {
  const token = (await getRoom(s)).token;
  assert.equal((await overlay.GET(new Request(url + "?k=invalid"))).status, 404);
  for (const type of GAME_TYPES) {
    for (const mode of usesParticipants(type) ? ["qr", "click", "both"] : ["none"]) {
      const g = await form(type, mode);
      const run = await act(g, "start"),
        roundId = run.roundId;
      const screen = await roomView(s);
      assert.equal(screen.mode, mode === "none" ? null : mode);
      assert.equal((await nowGame()).open, mode === "click" || mode === "both");
      assert.equal((await getRoom(s)).token, token);
      const via = mode === "click" ? "click" : "qr";
      const send = (user, val, stage) => play(g, run, user, val, via, stage);
      if (mode === "click" || mode === "qr")
        await assert.rejects(play(g, run, u, 0, via === "qr" ? "click" : "qr"));
      let result;
      if (usesItems(type)) {
        assert.equal((await fresh(g, run)).result, null);
        const pending = await db.gameWinner.findFirstOrThrow({ where: { roundId } });
        assert.equal(pending.userId, null);
        assert.equal(pending.delivery, null);
        await act(g, "finish", run);
      } else if (type === "GOAL_GAUGE") {
        for (const liveStreamId of rooms)
          await db.order.create({
            data: {
              orderNumber: randomUUID(),
              sellerId: s,
              totalAmount: 1000,
              finalAmount: 1000,
              liveStreamId,
              paidAt: new Date(),
              status: "PAID",
              paymentStatus: "COMPLETED",
            },
          });
        assert.equal((await fresh(g, run)).goalCurrent, 1);
        assert.equal((await fresh(g, run)).result.achieved, true);
        await act(g, "finish", run);
      } else {
        if (type === "BINGO") {
          await Promise.all(people.map((p) => send(p, "")));
          const boards = await db.gameEntry.findMany({ where: { roundId } });
          assert.equal(new Set(boards.map((b) => b.boardKey)).size, 8);
          for (let i = 0; i < 9; i++) {
            await act(g, "call", run);
            if ((await fresh(g, run)).progress.success > 0) break;
          }
        } else if (type === "RPS") {
          await send(u, 0, 1);
          await send(people[1], 2, 1);
          assert(JSON.parse((await announce(g, run)).progress).rematch);
          await act(g, "next", run, { hand: 0 });
          await send(u, 1, 2);
          await send(people[1], 1, 2);
          await announce(g, run);
          await act(g, "next", run, { hand: 1 });
          await assert.rejects(send(people[2], 2, 3));
          await send(u, 2, 3);
        } else if (type === "PAIRS") {
          await send(u, 0);
          const rec = await db.gameEntry.findFirstOrThrow({ where: { roundId } });
          const { deck } = JSON.parse(rec.entry);
          assert.equal(mine(type, rec.entry, {}, u).tiles.filter((x) => x !== null).length, 1);
          const second = deck.indexOf(deck[0], 1);
          await send(u, second);
          for (let i = 0; i < 4; i++)
            if (i !== deck[0]) {
              await send(u, deck.indexOf(i));
              await send(u, deck.lastIndexOf(i));
            }
          await assert.rejects(send(u, 0));
        } else if (type === "BAG") {
          await assert.rejects(send(u, [0, 1, 2, 3]));
          await assert.rejects(send(u, [0, 0]));
          await send(u, [0, 1]);
          await send(people[1], [0]);
        } else if (type === "RACE") {
          await Promise.all(people.slice(0, 5).map((p, i) => send(p, i)));
        } else if (type === "SEQUENTIAL") {
          await Promise.all(people.slice(0, 4).map((p) => send(p, "")));
        } else {
          const input = type === "KEYWORD" ? "첫눈" : type === "NUMBER_GUESS" ? 50 : 0;
          await send(u, input);
          await assert.rejects(send(u, input));
        }
        if (type !== "BINGO") await act(g, "close", run);
        await assert.rejects(send(people[7], 0));
        assert.equal((await nowGame()).open, false);
        result = await announce(g, run);
        assert.equal(result.status, "FINISHED");
        await assert.rejects(announce(g, run));
        const wins = await db.gameWinner.findMany({ where: { roundId } });
        assert.equal(wins.length, type === "VOTE" ? 0 : type === "SEQUENTIAL" ? 3 : 1);
        if (type === "VOTE") {
          assert.equal(result.event, null);
          session = { user: { role: "SELLER", id: s } };
          const tally = await (await stats.GET({ nextUrl: new URL(url) }, { params: { id: g.id } })).json();
          assert.deepEqual(tally.counts, [1, 0]);
          assert.deepEqual(tally.participants, []);
          session = null;
        }
        if (type === "BAG" || type === "RPS") assert.equal(wins[0].userId, u);
        if (type === "RACE") assert.equal((await fresh(g, run)).result, null);
        if (type === "SEQUENTIAL") assert.deepEqual(wins.map((w) => w.place).sort(), [1, 2, 3]);
        assert(!/기본주소|비공개성명|01000000000|수령인/.test(JSON.stringify(await fresh(g, run))));
      }
      await act(g, "reset", run);
      assert.equal(await roomView(s), null);
      await assert.rejects(send(u, 0));
    }
    console.log("통과", type);
  }
}
async function redraw() {
  const game = await form("BAG");
  await db.gameCoupon.create({ data: { gameId: game.id, discountType: "AMOUNT", discountValue: 1000 } });
  const run = await act(game, "start");
  for (const member of people.slice(0, 2)) await play(game, run, member, [0, 1]);
  await play(game, run, people[2], [0]);
  const first = await announce(game, run);
  const extra = { revealedAt: JSON.parse(first.result).revealedAt };
  const again = () => act(game, "redraw", run, extra);
  const attempts = await Promise.allSettled([again(), again()]);
  assert.equal(attempts.filter((v) => v.status === "fulfilled").length, 1);
  const latest = await db.gameRun.findUnique({ where: runKey(s, game.id) });
  await assert.rejects(act(game, "redraw", run, { revealedAt: JSON.parse(latest.result).revealedAt }));
  const winners = await db.gameWinner.findMany({ where: { roundId: run.roundId } });
  assert.deepEqual(winners.map((w) => w.userId).sort(), people.slice(0, 2).sort());
  assert.equal(await db.userGameCoupon.count({ where: { gameId: game.id } }), 2);
  await act(game, "reset", run);
  console.log("통과 · 익명 투표 집계, 동점자 재추첨, 기존 당첨자·낮은 금액 제외, 중복 재추첨 차단");
}
async function safeguards() {
  const g = await form("QUIZ"),
    c = await db.gameCoupon.create({
      data: { gameId: g.id, discountType: "AMOUNT", discountValue: 5000, maxIssueCount: 1 },
    });
  const a = await act(g, "start"),
    b = await act(g, "start", null, {}, other);
  assert.notEqual(a.roundId, b.roundId);
  assert.equal((await db.game.findUnique({ where: { id: g.id } })).sellerId, s);
  await assert.rejects(controlGame(other, [other], g.id, "reset", { roundId: a.roundId }));
  await act(g, "layout", a, { layout: { card: { x: 31, y: 24, size: 61 }, qr: { x: 89, y: 58, size: 27 } } });
  const before = await roomView(s);
  assert.equal(before.layout.card.size, 61);
  assert.equal(before.layout.qr.x, 89);
  await act(g, "layout", a, { layout: { portrait: false, card: { x: 25, y: 43, size: 63 } } });
  assert.equal((await roomView(s)).alternate.qr.x, 89);
  await act(g, "hide", a);
  assert.equal(await nowGame(), null);
  await act(g, "show", a);
  const events = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) => play(g, a, u, 0, i % 2 ? "qr" : "click")),
  );
  assert.equal(events.filter((v) => v.status === "fulfilled").length, 1);
  await play(g, a, people[1], 1);
  await play(g, b, u, 1);
  assert.equal((await fresh(g, b)).participantCount, 1);
  const results = await Promise.allSettled([announce(g, a), announce(g, a)]);
  assert.equal(results.filter((v) => v.status === "fulfilled").length, 1);
  assert.equal((await fresh(g, b)).status, "RUNNING");
  const saved = await db.gameWinner.findMany({ where: { roundId: a.roundId } });
  assert.equal(saved.length, 1);
  const w = saved[0];
  assert.equal(w.userId, u);
  assert(!w.delivery.includes("기본주소"));
  assert.equal(JSON.parse(decryptSecret(w.delivery)).address1, "기본주소");
  await db.address.updateMany({ where: { userId: u }, data: { address1: "변경주소" } });
  await act(g, "replay", a);
  await act(g, "cancel", a);
  assert.equal((await roomView(s)).event, null);
  await act(g, "reset", a);
  await act(g, "finish", b, {}, other);
  await act(g, "delete");
  assert.equal(await db.gameWinner.count({ where: { roundId: a.roundId } }), 1);
  assert.equal(await db.userGameCoupon.count({ where: { gameCouponId: c.id } }), 1);
  const lookup = () => sellerApi.GET(new Request(url + "?winner=" + w.id));
  const mark = () => sellerApi.PATCH(req({ id: w.id, note: "비공개메모", done: true }));
  session = { user: { role: "SELLER", id: other } };
  assert.equal((await lookup()).status, 403);
  assert.equal((await mark()).status, 403);
  session = { user: { role: "SELLER", id: s } };
  assert.equal((await (await lookup()).json()).delivery.address1, "기본주소");
  assert.equal((await mark()).status, 200);
  const listed = await (await sellerApi.GET(new Request(url + "?awards=1&gameId=" + g.id))).json();
  assert.equal(listed.rows.length, 1);
  assert(!("delivery" in listed.rows[0]));
  assert.equal(listed.rows[0].note, "비공개메모");
  assert.equal((await sellerApi.PATCH(req({ id: w.id, note: "", done: false }))).status, 200);
  assert.equal((await db.gameWinner.findUnique({ where: { id: w.id } })).fulfilledAt, null);
  console.log(
    "통과 · 동일 게임 두 방송실, 배치 복원, 혼합 동시 참여 12건, 중복 발표, 동명이인, 암호화, 접근 차단, 지급 취소, 게임 삭제 후 쿠폰 보존",
  );
  const draw = await form("DRAW");
  await db.gameCoupon.create({ data: { gameId: draw.id, discountType: "AMOUNT", discountValue: 5000 } });
  const rd = await act(draw, "start");
  await act(draw, "reset", rd);
  await act(draw, "delete");
  await new Promise((r) => setTimeout(r, 1900));
  const pending = await db.gameWinner.findFirstOrThrow({ where: { roundId: rd.roundId } });
  assert.equal(pending.delivery, null);
  assert.equal(pending.coupons, 0);
  session = { user: { role: "BUYER", id: people[1] } };
  const { code } = await (await claims.POST(req({ id: pending.id, agreed: true }))).json();
  assert(code);
  await assert.rejects(confirmClaim(other, other, pending.id, code));
  const concurrent = await Promise.allSettled([
    confirmClaim(s, s, pending.id, code),
    confirmClaim(s, s, pending.id, code),
  ]);
  assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
  const after = await db.gameWinner.findUniqueOrThrow({ where: { id: pending.id } });
  assert.equal(after.coupons, 1);
  assert.equal(after.userId, people[1]);
  assert.equal(JSON.parse(decryptSecret(after.delivery)).address1, "최근주소");
  const box = await form("BOX_OPEN", "both", { boxes: [{ kind: "MISS", prob: 1, label: "꽝" }] });
  const br = await act(box, "start");
  await play(box, br, u, "");
  await assert.rejects(play(box, br, u, ""));
  assert.equal((await announce(box, br)).event, null);
  assert.equal(await db.gameWinner.count({ where: { gameId: box.id } }), 0);
  const product = await form("BOX_OPEN"),
    pr = await act(product, "start");
  await play(product, pr, people[2], "");
  const p = await db.gameWinner.findFirstOrThrow({ where: { roundId: pr.roundId } });
  assert.equal(JSON.parse(decryptSecret(p.delivery)).address1, "프로필주소");
  console.log("통과 · 수동 추첨 후 회원 확인 및 동시 지급, 최근 배송지·프로필 대체, 꽝, 실물 경품");
}
(async () => {
  try {
    await seed();
    await playAll();
    await redraw();
    await safeguards();
  } finally {
    await cleanup();
    await db.$disconnect();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
