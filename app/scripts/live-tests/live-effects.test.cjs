require("../klivebox-sim-guard.cjs");
// node --env-file=.env --import tsx --test scripts/live-tests/live-effects.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { CHAT_EFFECTS, EFFECT_GROUPS, effectStickerSrc, effectInputProblem } = require("../../src/lib/live/chatEffects.ts");

test("방송 효과 10개 분류에 서로 다른 투명 스티커가 5개씩 있다", () => {
  assert.equal(new Set(EFFECT_GROUPS).size, 10);
  assert.equal(CHAT_EFFECTS.length, 50);
  assert.equal(new Set(CHAT_EFFECTS.map(d => d.id)).size, 50);
  for (const group of EFFECT_GROUPS) {
    assert.equal(CHAT_EFFECTS.filter(d => d.group === group).length, 5, group);
  }
  const hashes = new Set();
  for (const def of CHAT_EFFECTS) {
    const bytes = fs.readFileSync("public" + effectStickerSrc(def.id));
    assert.equal(bytes.toString("ascii", 8, 16), "WEBPVP8X", def.id);
    assert.ok(bytes[20] & 0x10, def.id + " 투명도 누락");
    assert.equal(bytes.readUIntLE(24, 3) + 1, 384, def.id);
    assert.equal(bytes.readUIntLE(27, 3) + 1, 384, def.id);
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
