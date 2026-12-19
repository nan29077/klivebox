require("../klivebox-sim-guard.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { categories, currentEffect, durations, roomEffects, strengths } = require("../../src/lib/live/roomEffects.ts");
const { templates, palettes, groupOf } = require("../../src/lib/stickerStudio.ts");
const { motions, speeds, validMotion } = require("../../src/lib/stickerMotion.ts");
const { findPurchaseSticker } = require("../../src/lib/purchaseOverlayDesign.ts");

test("방송실 효과 20종과 세기 3단계, 5개 카테고리", () => {
  assert.equal(new Set(roomEffects.map((d) => d.id)).size, 20);
  assert.deepEqual(durations, [0, 30, 60, 180, 600]);
  assert.equal(categories.length, 5);
  categories.forEach((_, i) => assert.ok(roomEffects.some((d) => d.category === i)));
  for (const d of roomEffects) {
    assert.equal(d.counts.length, strengths.length);
    assert.ok(d.counts[0] > 0 && d.counts[0] < d.counts[1] && d.counts[1] < d.counts[2]);
    for (const level of [0, 1, 2]) {
      const value = { id: d.id, level, until: 0 };
      assert.deepEqual(currentEffect(JSON.stringify(value)), value);
    }
  }
});

test("방송실 효과는 만료 시각부터 비활성, 잘못된 설정도 무시", () => {
  const effect = { id: "snow", level: 2, until: 30000 };
  assert.deepEqual(currentEffect(JSON.stringify(effect), 29999), effect);
  assert.equal(currentEffect(JSON.stringify(effect), 30000), null);
  for (const value of [undefined, "{", "[]", "null", '{"id":"rain","level":3,"until":0}', '{"id":"bad","level":1,"until":0}']) {
    assert.equal(currentEffect(value), null);
  }
});

test("구매 사진 기존 10종의 순서와 칼선 12종, 액자 8종, 움직임 10종, 3단계 속도", () => {
  const ids = templates.map(([id]) => id);
  assert.deepEqual(ids.slice(0, 10), [
    "classic", "love", "stars", "ribbon", "flower", "crown", "heart", "cloud", "pearl", "butterfly",
  ]);
  assert.equal(new Set(ids).size, ids.length);
  const groups = templates.map((_, i) => groupOf(i));
  for (const [group, count] of Object.entries({ "클래식": 10, "칼선 스티커": 12, "사진 액자": 8 })) {
    assert.equal(groups.filter(name => name === group).length, count);
  }
  for (const [, , color] of templates) assert.ok(palettes[color]);
  assert.equal(new Set(motions.map(([id]) => id)).size, 10);
  assert.equal(speeds.length, 3);
  for (const [motion] of motions) {
    for (const speed of [0, 1, 2]) assert.ok(validMotion({ motion, speed }));
    assert.equal(validMotion({ motion, speed: -1 }), false);
  }
  assert.equal(validMotion({ motion: "unknown", speed: 0 }), false);
  const src = "/uploads/1797912345678-abcdef.webp";
  assert.equal(findPurchaseSticker("photo:" + src)?.src, src);
  assert.equal(findPurchaseSticker("photo:javascript:void(0)"), undefined);
  assert.equal(findPurchaseSticker("photo:" + src + ".svg"), undefined);
});
