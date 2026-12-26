require("../klivebox-sim-guard.cjs");
// node --env-file=.env --import tsx --test scripts/live-tests/live-effects.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const {
  CHAT_EFFECTS,
  EFFECT_GROUPS,
  effectStickerSrc,
  effectInputProblem,
} = require("../../src/lib/live/chatEffects.ts");
const { COUNTDOWN_CANCEL, COUNTDOWN_SECONDS, countdownEnd, nextEffectAt } = require("../../src/lib/live/chatEffects.ts");

test("허용한 다섯 가지 시간만 송출하고 타이머가 끝나기 전에는 겹치지 않는다", () => {
  assert.deepEqual(COUNTDOWN_SECONDS, [3, 5, 10, 20, 30]);
  for (const seconds of COUNTDOWN_SECONDS) {
    assert.equal(effectInputProblem("countdown", "", seconds), null);
    const item = { effect: "countdown", seconds, at: 1000 };
    assert.equal(countdownEnd(item), 1000 + seconds * 1000);
    assert.equal(nextEffectAt([item]), 1000 + Math.max(seconds * 1000, 4000));
  }
  for (const n of [undefined, 0, -1, 4, 3.5, 31, "5", null]) assert.ok(effectInputProblem("countdown", "", n));
  assert.ok(effectInputProblem("countdown", "가".repeat(31), 3));
  assert.equal(nextEffectAt([{ effect: "clap", at: 1000 }]), 5000);
});

test("채팅 관리 전송, 실시간 연결, 다른 서버의 진행 중인 효과와 30초 조회 복구", async () => {
  const Module = require("node:module");
  const original = Module._load;
  const settings = new Map();
  const live = { id: "test", sellerId: "seller", status: "LIVE" };
  const prisma = {
    liveStream: { findUnique: async () => live },
    sellerProfile: { findUnique: async () => ({ id: "seller" }) },
    $executeRaw: async () => {},
    $transaction: (fn) => fn(prisma),
    $queryRaw: async (_, key) => [settings.get(key)],
    setting: {
      update: async ({ where, data }) => settings.set(where.key, { ...where, ...data }),
      findUnique: async ({ where }) => settings.get(where.key),
      findMany: async () => [...settings.values()],
    },
  };
  Module._load = function (name, ...args) {
    if (name === "server-only") return {};
    if (name === "@/lib/live/hostRoom") return { roomAuth: async () => ({ user: { role: "SELLER", id: "user" } }) };
    if (name === "@/lib/influencerApiGuard") return { influencerApiBlock: async () => null };
    if (name === "@/lib/prisma") return { prisma };
    if (name === "@/lib/hotCache") return { invalidateHotCache: () => {} };
    return original.call(this, name, ...args);
  };
  const abort = new AbortController();
  try {
    const { POST } = require("../../src/app/api/live/chat-admin/route.ts");
    const { liveProductEvents, recentChatEffects } = require("../../src/lib/live/productEvents.ts");
    const send = (seconds) =>
      POST({
        json: async () => ({ liveId: live.id, action: "effect", effect: "countdown", seconds, text: "특가 마감" }),
      });
    const reader = liveProductEvents(live.id, abort.signal, true).body.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    await read();
    assert.equal((await send(7)).status, 400);
    live.status = "ENDED";
    assert.equal((await send(5)).status, 400);
    live.status = "LIVE";
    const sent = await (await send(30)).json();
    assert.equal(sent.effect.seconds, 30);
    assert.match(await read(), /event: chat-effect\ndata: .*"seconds":30/);
    assert.equal((await send(3)).status, 429);
    const other = { ...sent.effect, id: "other-process", at: Date.now() - 25000 };
    settings.get("live.effects.test").value = JSON.stringify([other]);
    assert.equal((await recentChatEffects(live.id))[0].id, other.id);
    const timeout = setTimeout(() => abort.abort(), 3500);
    try {
      assert.match(await read(), /other-process/);
    } finally {
      clearTimeout(timeout);
    }
    assert.equal((await send(3)).status, 429);
    settings.get("live.effects.test").value = JSON.stringify([{ ...other, at: Date.now() - 31000 }]);
    assert.equal((await send(3)).status, 200);
    assert.match(await read(), /"seconds":3/);
    // 진행 중인 카운트다운 멈추기: 시청 화면에 알리고, 4초 뒤에는 다시 보낼 수 있다.
    const cancel = () => POST({ json: async () => ({ liveId: live.id, action: "effect-cancel" }) });
    const stopped = await (await cancel()).json();
    assert.equal(stopped.effect.effect, COUNTDOWN_CANCEL);
    assert.match(await read(), /countdown-cancel.*"cancels":/);
    assert.deepEqual((await recentChatEffects(live.id)).filter((e) => countdownEnd(e) > 0 && e.at > Date.now() - 5000), []);
    assert.equal((await cancel()).status, 409);
    assert.equal((await send(3)).status, 429);
    // 다른 서버에서 시작한 카운트다운을 다른 서버에서 멈춘 경우도 전달한다.
    const far = { ...sent.effect, id: "far", at: Date.now() };
    settings.get("live.effects.test").value = JSON.stringify([far]);
    assert.match(await read(), /"id":"far"/);
    settings.get("live.effects.test").value = JSON.stringify([
      { id: "far-cancel", effect: COUNTDOWN_CANCEL, cancels: "far", at: Date.now(), text: "", intensity: "normal" },
    ]);
    assert.match(await read(), /"cancels":"far"/);
  } finally {
    abort.abort();
    Module._load = original;
  }
});

test("방송 효과 10개 분류에 서로 다른 투명 스티커가 5개씩 있다", () => {
  assert.equal(new Set(EFFECT_GROUPS).size, 10);
  assert.equal(CHAT_EFFECTS.length, 50);
  assert.equal(new Set(CHAT_EFFECTS.map((d) => d.id)).size, 50);
  for (const group of EFFECT_GROUPS) {
    assert.equal(CHAT_EFFECTS.filter((d) => d.group === group).length, 5, group);
  }
  const hashes = new Set();
  for (const def of CHAT_EFFECTS) {
    const bytes = fs.readFileSync("public" + effectStickerSrc(def.id));
    assert.equal(bytes.toString("ascii", 8, 16), "WEBPVP8X", def.id);
    assert.ok(bytes[20] & 0x10, def.id + " 투명도 누락");
    assert.equal(bytes.readUIntLE(24, 3) + 1, 320, def.id);
    assert.equal(bytes.readUIntLE(27, 3) + 1, 320, def.id);
    hashes.add(createHash("sha256").update(bytes).digest("hex"));
  }
  assert.equal(hashes.size, 50);
});

test("기본 문구와 자유 문구를 구분하고 30자 제한을 지킨다", () => {
  for (const def of CHAT_EFFECTS) {
    assert.equal(effectInputProblem(def.id, def.text) === null, def.id !== "custom", def.id);
    assert.equal(effectInputProblem(def.id, "가".repeat(30)), null);
    assert.ok(effectInputProblem(def.id, "가".repeat(31)));
  }
  assert.ok(effectInputProblem("custom", "  "));
  assert.ok(effectInputProblem("unknown", ""));
});
