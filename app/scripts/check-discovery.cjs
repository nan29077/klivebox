const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript");
const output = ts.transpileModule(
  fs.readFileSync("src/lib/izbeau/discovery.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const m = { exports: {} };
vm.runInNewContext("(function(module,exports){" + output + "\n})", { URL })(
  m,
  m.exports,
);
const d = m.exports;
for (const p of ["/live", "/sellers"]) assert.equal(d.isDiscoveryPath(p), true);
for (const p of [
  "/live/abc",
  "/live/abc/watch",
  "/shop/abc",
  "/products/id",
  "/mall/live",
  "/sellers/test",
])
  assert.equal(d.isDiscoveryPath(p), false, p);
const data = [
  {
    slug: "a",
    shopName: "천송이SHOP",
    shopDescription: "직접 소개하는 뷰티",
    category: "뷰티",
    mood: "자연스러운 일상",
    tags: ["#공간"],
    isLive: true,
  },
  {
    slug: "b",
    shopName: "다른셀러",
    category: "리빙",
    mood: null,
    isLive: false,
  },
];
const before = JSON.stringify(data);
assert.equal(d.filterDirectorySellers(data, "  shop  ", "", false).length, 1);
assert.equal(d.filterDirectorySellers(data, "공간", "", false).length, 1);
assert.equal(d.filterDirectorySellers(data, "", "리빙", true).length, 0);
assert.equal(d.filterDirectorySellers(data, "", "뷰티", true)[0].slug, "a");
assert.equal(d.filterDirectorySellers(data, "없는검색어", "", false).length, 0);
assert.equal(JSON.stringify(data), before, "원본 데이터 불변");
assert.equal(
  d.liveWatchHref({ code: "a/b#", demo: false }, false),
  "/live/a%2Fb%23",
);
assert.equal(
  d.liveWatchHref({ code: "abc", demo: false }, true),
  "/live/abc/watch",
);
assert.equal(d.liveWatchHref({ code: "demo", demo: true }, true), "/live");
assert.equal(d.liveSellerHome({ code: "abc", demo: false }), "/live/abc");
assert.equal(d.safeExternalLive("javascript:alert(1)"), null);
assert.equal(d.safeExternalLive("data:text/html,test"), null);
assert.equal(d.safeExternalLive(null), null);
assert.equal(
  d.safeExternalLive("https://example.com/live"),
  "https://example.com/live",
);
assert.equal(d.directoryCount(12000), "1.2만");
console.log(
  "PASS 공통 틀 적용 경로·시청/셀러샵 경로 제외·검색/태그/방송 필터·회원/비회원/예시 이동·외부 링크 검증 (DB 호출 없음)",
);
