import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { brandIcons, brandTone, brandUrl } from "../../src/lib/klivebox/brand";
import { brandColors, brandPalettes, contrast, tintBrand } from "../../src/lib/klivebox/brandPalette";
import { buildingDesigns, defaultConcept, type MainConcept } from "../../src/lib/klivebox/mainConcept";
import { regularDesigns } from "../../src/lib/klivebox/regular";
import { buildingV2Designs } from "../../src/lib/klivebox/buildingV2";

const concepts: MainConcept[] = [
  defaultConcept,
  ...regularDesigns.map(d => ({ ...defaultConcept, layout: "regular" as const, regular: d.id })),
  ...buildingDesigns.map(d => ({ ...defaultConcept, layout: "building" as const, building: d.id })),
  ...buildingV2Designs.map(d => ({ ...defaultConcept, layout: "building-v2" as const, v2: d.id })),
];

test("모든 메인 콘셉트에서 두 배경의 글자와 심벌 대비를 유지한다", () => {
  for (const concept of concepts) {
    const key = brandTone(concept);
    const palette = brandPalettes.get(key);
    assert.ok(palette, key);
    for (const dark of [true, false]) {
      const colors = brandColors(palette, dark);
      const backgrounds = dark ? ["#302d38", "#161828"] : ["#ede5dc", "#ffffff"];
      if (dark === palette.dark) backgrounds.push(palette.paper);
      for (const bg of backgrounds) {
        for (const [part, color] of Object.entries(colors)) {
          const minimum = part === "ink" || part === "accent" ? 4.5 : 3;
          assert.ok(contrast(color, bg) >= minimum, [key, part, color, bg].join(" "));
        }
      }
    }
  }
});

test("로고와 파비콘은 같은 심벌을 사용하고 맞춤 파비콘을 보존한다", () => {
  const mark = readFileSync("public/klivebox/mark.svg", "utf8");
  const wordmark = readFileSync("public/klivebox/logo-light.svg", "utf8");
  const paths = (svg: string) => svg.match(/<path [^>]+>/g) ?? [];
  assert.equal(paths(mark).length, 3);
  assert.doesNotMatch(wordmark, /skew/i);
  const urls = new Set<string>();
  for (const concept of concepts) {
    const key = brandTone(concept);
    const palette = brandPalettes.get(key)!;
    for (const dark of [false, true]) {
      assert.deepEqual(paths(tintBrand(wordmark, palette, dark)).slice(0, 3), paths(tintBrand(mark, palette, dark)));
    }
    const icons = brandIcons(key);
    assert.equal(icons.icon, brandUrl(key, "favicon.svg"));
    assert.equal(brandIcons(key, "/uploads/mine.png").icon, "/uploads/mine.png");
    assert.deepEqual(brandIcons(key, "/uploads/../other.png"), icons);
    urls.add(icons.icon);
  }
  assert.equal(urls.size, concepts.length);
});
