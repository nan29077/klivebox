require("./klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { templates, groupOf, defaultCrop } = require("../src/lib/stickerStudio");
const { placePhoto } = require("../src/lib/stickerLayout");
assert.equal(new Set(templates.map((d) => d[0])).size, 30);
assert.deepEqual(
  ["클래식", "사진 액자", "칼선 스티커"].map((g) => templates.filter((_, i) => groupOf(i) === g).length),
  [10, 8, 12],
);
assert.equal(defaultCrop.fit, "face");
let cases = 0;
for (const [w, h] of [
  [420, 1100],
  [512, 512],
  [1980, 1080],
  [1080, 1920],
  [3000, 800],
  [800, 3000],
]) {
  for (const safe of [
    { x: 151, y: 151, w: 210, h: 185 },
    { x: 69, y: 137, w: 374, h: 278 },
    { x: 58, y: 65, w: 396, h: 382 },
    { x: 0, y: 25, w: 400, h: 350 },
  ]) {
    for (const face of [
      undefined,
      { x: 0, y: 0, w: 0.36, h: 0.3 },
      { x: 0.8, y: 0, w: 0.2, h: 0.21 },
      { x: 0, y: 0.45, w: 1, h: 0.42 },
      { x: 0.12, y: 0.4, w: 0.4, h: 0.6 },
      { x: 0.39, y: 0.35, w: 0.22, h: 0.3 },
    ]) {
      const result = placePhoto(w, h, safe, Math.max(400 / w, 400 / h), defaultCrop, face);
      const b = face ?? { x: 0, y: 0, w: 1, h: 1 };
      assert.ok(result.x + result.w * b.x >= safe.x - 0.001);
      assert.ok(result.y + result.h * b.y >= safe.y - 0.001);
      assert.ok(result.x + result.w * (b.x + b.w) <= safe.x + safe.w + 0.001);
      assert.ok(result.y + result.h * (b.y + b.h) <= safe.y + safe.h + 0.001);
      assert.ok(Math.abs(result.w / result.h - w / h) < 0.00001);
      cases++;
    }
  }
}
console.log("전체 사진·가장자리 얼굴·여러 명·비율 및 30종 구분 점검 통과", cases);
