const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
function load(file, dependencies = {}) {
  const output = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const m = { exports: {} };
  vm.runInNewContext(
    "(function(require,module,exports){" + output + "\n})",
    { URL },
    { filename: file },
  )((name) => dependencies[name] ?? require(name), m, m.exports);
  return m.exports;
}
const media = load("src/lib/izbeau/home-video.ts");
const presets = load("src/lib/izbeau/banner-presets.ts");
const config = load("src/lib/izbeau/config.ts", {
  "./home-video": media,
  "./banner-presets": presets,
});
const { DEFAULTS, schemas, SETTING_KEYS, decodeSettings } = config;
assert.equal(DEFAULTS.landing.banners.length, 18);
assert.equal(new Set(DEFAULTS.landing.banners.map((b) => b.id)).size, 18);
assert.equal(DEFAULTS.home.slides.length, 3, "이전 세로 홈 설정은 유지");
const legacy = structuredClone(DEFAULTS.landing);
legacy.banners = legacy.banners
  .slice(0, 3)
  .reverse()
  .map((b) => {
    for (const k of [
      "eyebrow",
      "videoEnabled",
      "desktopVideo",
      "mobileVideo",
      "videoPoster",
      "mobileVideoPoster",
    ])
      delete b[k];
    return b;
  });
legacy.banners[0].buttons = [{ label: "기존 버튼", href: "/about" }];
legacy.banners[0].enabled = false;
legacy.banners[0].desktopImage = "/original-photo.jpg";
const raw = JSON.stringify(legacy);
const upgraded = decodeSettings({ [SETTING_KEYS.landing]: raw }).landing;
assert.equal(upgraded.banners.length, 18);
assert.equal(upgraded.banners[0].id, "food", "기존 순서 유지");
assert.equal(upgraded.banners[0].enabled, false, "기존 노출 여부 유지");
assert.equal(upgraded.banners[0].buttons[0].label, "기존 버튼");
assert.equal(upgraded.banners[0].desktopImage, "/original-photo.jpg");
assert.equal(
  upgraded.banners[0].desktopVideo,
  media.homeVideoMedia("beauty").desktopVideo,
);
assert.equal(JSON.stringify(legacy), raw, "입력 객체 불변");
const custom = structuredClone(upgraded);
custom.banners.reverse();
custom.banners[0].title = "직접 입력한 문구";
custom.banners[0].videoEnabled = false;
custom.interval = 7;
const saved = schemas.landing.parse(custom);
assert.equal(saved.banners[0].title, "직접 입력한 문구");
assert.equal(saved.banners[0].videoEnabled, false);
assert.equal(saved.interval, 7);
assert.equal(saved.banners[0].id, "expo-discovery");
for (const field of [
  "desktopVideo",
  "mobileVideo",
  "videoPoster",
  "mobileVideoPoster",
]) {
  const unsafe = structuredClone(DEFAULTS.landing);
  unsafe.banners[0][field] = "javascript:alert(1)";
  assert.equal(schemas.landing.safeParse(unsafe).success, false, field);
}
const banner = load("src/lib/izbeau/banner.ts", {
  "./config": config,
  "./banner-presets": presets,
  "./media": { mobileSceneImage: (d, i) => "/mock-" + d + "-" + i + ".jpg" },
});
for (const b of DEFAULTS.landing.banners) {
  assert.ok(b.title.trim().length > 0);
  assert.ok(!b.title.includes("\\n"));
  assert.equal(b.videoEnabled, true);
  assert.ok(banner.bannerImages(b, "E").desktop);
  for (const key of [
    "desktopVideo",
    "mobileVideo",
    "videoPoster",
    "mobileVideoPoster",
  ]) {
    const f = path.join("public", b[key]);
    assert.ok(fs.existsSync(f), f);
    assert.ok(fs.statSync(f).size > 1000, f);
    if (key.endsWith("Video")) {
      const bytes = fs.readFileSync(f);
      assert.ok(
        bytes.indexOf(Buffer.from("moov")) < bytes.indexOf(Buffer.from("mdat")),
        "faststart " + f,
      );
    }
  }
}
console.log(
  "PASS 메인 영상 18페이지·구 설정 호환·관리자 수정 유지·안전한 URL·사진 복귀·36개 미디어 존재·MP4 faststart (DB 호출 없음)",
);

const five = structuredClone(DEFAULTS.landing);
five.banners = five.banners.slice(0, 5);
five.banners[1].title = "관리자가 입력한 제목";
five.banners[1].desktopVideo = "https://example.com/custom.mp4";
five.banners[0].desktopVideo = "/izbeau/home-video/v1/studio-desktop.mp4";
five.banners[0].mobileVideo = "/izbeau/home-video/v1/studio-mobile.mp4";
const expanded = schemas.landing.parse(five);
assert.equal(expanded.banners.length, 18);
assert.equal(expanded.banners[1].title, "관리자가 입력한 제목");
assert.equal(
  expanded.banners[1].desktopVideo,
  "https://example.com/custom.mp4",
);
assert.equal(
  expanded.banners[0].desktopVideo,
  media.homeVideoMedia("studio").desktopVideo,
);
assert.equal(
  JSON.stringify(schemas.landing.parse(expanded)),
  JSON.stringify(expanded),
  "반복 확장해도 중복 없음",
);
for (const [total, index, wanted] of [
  [18, 0, [0, 1, 2, 3, 4]],
  [18, 17, [13, 14, 15, 16, 17]],
  [18, 9, [7, 8, 9, 10, 11]],
  [1, 0, [0]],
])
  assert.equal(
    JSON.stringify(media.bannerWindow(total, index)),
    JSON.stringify(wanted),
  );
for (const length of [1, 2, 18]) {
  const items = DEFAULTS.landing.banners.slice(0, length);
  for (const b of items) {
    const group = media.galleryItems(items, b.id);
    assert.equal(new Set(group.map((x) => x.id)).size, Math.min(3, length));
    assert.equal(group[0].id, b.id);
  }
}
const catalog = JSON.parse(
  fs.readFileSync("public/izbeau/home-video/v2/catalog.json", "utf8"),
);
assert.equal(catalog.length, 18);
assert.equal(new Set(catalog.map((x) => x.sha256)).size, 18);
assert.equal(new Set(catalog.map((x) => x.source)).size, 18);
console.log(
  "PASS 기존 5개 확장·사용자 URL/문구 보존·중복 방지·18개 원본 해시·반응형 갤러리·페이지 버튼 범위",
);
