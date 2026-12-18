import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { defaultSeason, isSeason, readSeason, seasonEntries, seasons, showSeason, strengths } from "../../src/lib/season";

test("기존 다중 선택은 예전 표시 우선순위대로 하나만 읽고 다음 저장에서 정리한다", () => {
  const legacy = { themCherry: "1", themSnow: "true", themSummer: "true" };
  assert.deepEqual(readSeason({}), defaultSeason);
  assert.equal(readSeason(legacy).theme, "themSnow");
  assert.deepEqual(readSeason({ ...legacy, ...seasonEntries(defaultSeason) }), defaultSeason);
  assert.equal(isSeason({ ...defaultSeason, theme: ["themSnow", "themCherry"] }), false);
  assert.equal(isSeason({ ...defaultSeason, theme: "unknown" }), false);
  assert.equal(isSeason({ ...defaultSeason, strength: "extreme" }), false);
  assert.equal(isSeason({ ...defaultSeason, logo: "false" }), false);
  assert.equal(isSeason({ ...defaultSeason, theme: "themCherry", themSnow: true }), false);
  assert.equal(isSeason({ ...defaultSeason, strength: "toString" }), false);
  assert.equal(isSeason({ ...defaultSeason, theme: null }), true);
});

test("모든 테마가 하나씩만 저장되고 정산과 권한은 건드리지 않는다", () => {
  const art = readFileSync("public/season/charms.svg", "utf8");
  assert.equal(new Set(Array.from(art.matchAll(/<symbol id="([^"]+)"/g), match => match[1])).size, 42);
  assert.equal(new Set(seasons.map(s => s.id)).size, 16);
  for (const s of seasons) {
    for (const name of [s.pin, s.tip, ...s.art]) assert.ok(art.includes(`<symbol id="${name}"`), name);
    for (const strength of Object.keys(strengths)) {
      const value = { theme: s.id, strength, logo: strength !== "strong" };
      assert.ok(isSeason(value));
      const entries = seasonEntries(value);
      assert.deepEqual(seasons.filter(({ id }) => entries[id] === "true"), [s]);
      assert.deepEqual(readSeason(entries), value);
      assert.ok(Object.keys(entries).every(k => k.startsWith("season.") || seasons.some(t => t.id === k)));
    }
  }
});

test("방송과 결제 화면에는 효과를 표시하지 않는다", () => {
  for (const path of ["/", "/main-preview", "/site-preview", "/building-tour/intro", "/admin/settings",
    "/admin/banners", "/seller", "/brand", "/group-seller", "/group/store", "/admin/live-costs", "/brand/live-products"]) {
    assert.ok(showSeason(path), path);
  }
  for (const path of ["/live/abc", "/live/abc/watch", "/seller/live", "/overlay/purchase-alert", "/cart",
    "/checkout", "/checkout/complete", "/shop/sample/order", "/mall/live", "/mall/checkout", "/pay/form/example",
    "/impersonate", "/payment-test", "/middle/live", "/overlay/purchase-list", "/shop/sample/cart", "/group/sample/cart",
    "/group/sample/order", "/group/sample/checkout", "/mall/subscribe/switch"]) {
    assert.equal(showSeason(path), false, path);
  }
});
