const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const root = process.cwd();
function compile(file, replacements = {}) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const module = { exports: {} };
  const customRequire = (name) =>
    Object.hasOwn(replacements, name) ? replacements[name] : require(name);
  vm.runInNewContext(
    "(function(require,module,exports,process,Buffer){" + output + "\n})",
    {},
    { filename: file },
  )(customRequire, module, module.exports, process, Buffer);
  return module.exports;
}
const presets = compile("src/lib/hq/banner-presets.ts");
const homeVideo = compile("src/lib/hq/home-video.ts");
const metricAuto = compile("src/lib/hq/metricAuto.ts");
const config = compile("src/lib/hq/config.ts", {
  "./banner-presets": presets,
  "./home-video": homeVideo,
  "./metricAuto": metricAuto,
});
const { bannerImages } = compile("src/lib/hq/banner.ts", {
  "./config": config,
  "./banner-presets": presets,
  "./media": {
    mobileSceneImage: (d, i) => `/hq/${d}/mobile-${i}-20261119.webp`,
  },
});
const { schemas, DEFAULTS, SETTING_KEYS, decodeSettings, safeUrl } = config;
const legacyHome = {
  slides: DEFAULTS.home.slides.map((slide) => ({
    ...slide,
    title: "기존 저장 문구",
  })),
};
const upgradedHome = schemas.home.parse(legacyHome);
assert.equal(upgradedHome.slides[0].title, "기존 저장 문구");
assert.equal(upgradedHome.metrics.length, 3);
assert.equal(upgradedHome.features.length, 3);
for (const [key, schema] of Object.entries(schemas))
  assert.ok(schema.safeParse(DEFAULTS[key]).success, key + " defaults");
// 원페이지 설정은 이전 세로 메인 설정과 별도 키를 사용한다.
assert.notEqual(SETTING_KEYS.home, SETTING_KEYS.landing);
assert.equal(
  decodeSettings({ [SETTING_KEYS.home]: JSON.stringify(legacyHome) }).landing,
  DEFAULTS.landing,
);
for (const landing of [
  { ...DEFAULTS.landing, interval: 0 },
  {
    ...DEFAULTS.landing,
    banners: DEFAULTS.landing.banners.map((b) => ({ ...b, enabled: false })),
  },
  {
    ...DEFAULTS.landing,
    banners: DEFAULTS.landing.banners.map((b) => ({ ...b, id: "beauty" })),
  },
  {
    ...DEFAULTS.landing,
    banners: DEFAULTS.landing.banners.map((b) => ({
      ...b,
      desktopImage: "javascript:alert(1)",
    })),
  },
])
  assert.equal(schemas.landing.safeParse(landing).success, false);
const reordered = structuredClone(DEFAULTS.landing);
reordered.banners.reverse();
reordered.banners[0].preset = "C";
assert.equal(schemas.landing.parse(reordered).banners[0].id, "expo-discovery");
assert.equal(
  decodeSettings({ [SETTING_KEYS.landing]: JSON.stringify(reordered) }).landing
    .banners[0].preset,
  "C",
);
assert.equal(
  schemas.navigation.safeParse({
    items: [{ label: "숨김", href: "/about", enabled: false }],
  }).success,
  false,
);
assert.equal(
  schemas.navigation.safeParse({
    items: [{ label: "잘못된 주소", href: "//outside.example", enabled: true }],
  }).success,
  false,
);
for (const preset of ["A", "B", "C", "D", "E"]) {
  const image = bannerImages({
    ...DEFAULTS.landing.banners[2],
    preset,
    desktopPreset: "legacy",
  });
  assert.equal(image.desktop, `/hq/${preset}/wide-2.webp`);
  assert.equal(image.mobile, `/hq/${preset}/mobile-2-20261119.webp`);
}
assert.equal(
  bannerImages({ ...DEFAULTS.landing.banners[0], desktopImage: "/custom.webp" })
    .mobile,
  "/custom.webp",
);
// 사진 10세트와 구형 저장값 호환. 실제 DB에는 쓰지 않는다.
assert.equal(presets.BANNER_IMAGE_PRESETS.length, 10);
const legacyLanding = structuredClone(DEFAULTS.landing);
for (const b of legacyLanding.banners) {
  delete b.desktopPreset;
  delete b.widePreset;
  delete b.wideImage;
}
const upgradedLanding = schemas.landing.parse(legacyLanding);
assert.equal(upgradedLanding.banners[0].desktopPreset, "auto");
assert.equal(upgradedLanding.banners[0].widePreset, "auto");
for (const photo of presets.BANNER_IMAGE_PRESETS) {
  const banner = {
    ...DEFAULTS.landing.banners[0],
    desktopPreset: photo.id,
    widePreset: "auto",
  };
  assert.equal(bannerImages(banner).desktop, photo.desktop);
  assert.equal(bannerImages(banner).wide, photo.wide);
  assert.equal(bannerImages({ ...banner, widePreset: "desktop" }).wide, "");
  assert.equal(
    bannerImages({ ...banner, desktopImage: "/uploaded-pc.webp" }).wide,
    "",
  );
  assert.equal(
    bannerImages({ ...banner, wideImage: "/uploaded-wide.webp" }).wide,
    "/uploaded-wide.webp",
  );
  assert.equal(
    bannerImages({ ...banner, mobileImage: "/uploaded-mobile.webp" }).mobile,
    "/uploaded-mobile.webp",
  );
}
assert.equal(
  schemas.landing.safeParse({
    ...DEFAULTS.landing,
    banners: DEFAULTS.landing.banners.map((b) => ({
      ...b,
      wideImage: "javascript:alert(1)",
    })),
  }).success,
  false,
);
assert.equal(
  schemas.landing.safeParse({
    ...DEFAULTS.landing,
    banners: DEFAULTS.landing.banners.map((b) => ({
      ...b,
      widePreset: "unknown",
    })),
  }).success,
  false,
);

for (const bad of [
  "javascript:alert(1)",
  "//other.example",
  "/\\other.example",
  "data:text/html,x",
  "/x%0ay",
  "/x\nz",
])
  assert.equal(safeUrl(bad), false, bad);
assert.equal(schemas.design.safeParse("F").success, false);
assert.equal(
  schemas.home.safeParse({
    slides: DEFAULTS.home.slides.map((s) => ({ ...s, enabled: false })),
  }).success,
  false,
);
assert.equal(decodeSettings({ [SETTING_KEYS.design]: '"D"' }).design, "D");
assert.equal(
  decodeSettings({ [SETTING_KEYS.home]: "broken" }).home,
  DEFAULTS.home,
);
assert.ok(
  Object.values(SETTING_KEYS).every((key) => key.startsWith("hq.")),
);
let role = null;
const data = new Map();
let operations = 0;
const prisma = {
  setting: {
    async create({ data: entry }) {
      operations++;
      if (data.has(entry.key)) throw { code: "P2002" };
      data.set(entry.key, entry.value);
    },
    async updateMany({ where, data: entry }) {
      operations++;
      if (data.get(where.key) !== where.value) return { count: 0 };
      data.set(where.key, entry.value);
      return { count: 1 };
    },
  },
};
prisma.$executeRaw = async (_parts, value, key, version) => {
  operations++;
  if (data.get(key) !== version) return 0;
  data.set(key, value);
  return 1;
};
const route = compile("src/app/api/admin/hq/route.ts", {
  "@/lib/hq/local-store": {
    writeLocalSetting: async () => {
      throw new Error("운영 경로에서 로컬 파일 접근 금지");
    },
  },
  "@/lib/auth": { auth: async () => (role ? { user: { role } } : null) },
  "@/lib/prisma": { prisma },
  "@/lib/hq/config": config,
  "@/lib/hq/settings": {
    isLocalPreview: () => false,
    getHqSettings: async () => ({
      config: decodeSettings(Object.fromEntries(data)),
    }),
  },
});
const request = (body) => ({ json: async () => body });
(async () => {
  for (const value of [null, "BUYER", "SELLER", "BRAND_ADMIN"]) {
    role = value;
    assert.equal((await route.GET()).status, 403);
    assert.equal(
      (
        await route.PUT(
          request({ section: "design", value: "B", version: null }),
        )
      ).status,
      403,
    );
  }
  assert.equal(operations, 0);
  role = "SUPER_ADMIN";
  assert.equal(
    (
      await route.PUT(
        request({ section: "footer.companyName", value: "bad", version: null }),
      )
    ).status,
    400,
  );
  assert.equal(
    (await route.PUT(request({ section: "design", value: "F", version: null })))
      .status,
    400,
  );
  assert.equal(operations, 0);
  let response = await route.PUT(
    request({ section: "design", value: "B", version: null }),
  );
  assert.equal(response.status, 200);
  const first = await response.json();
  assert.equal(decodeSettings(Object.fromEntries(data)).design, "B");
  assert.equal(
    (await route.PUT(request({ section: "design", value: "C", version: null })))
      .status,
    409,
  );
  assert.equal(
    (
      await route.PUT(
        request({ section: "design", value: "D", version: '"A"' }),
      )
    ).status,
    409,
  );
  response = await route.PUT(
    request({ section: "design", value: "E", version: first.version }),
  );
  assert.equal(response.status, 200);
  assert.equal(decodeSettings(Object.fromEntries(data)).design, "E");
  const savedVersions = {};
  for (const section of Object.keys(schemas).filter((s) => s !== "design")) {
    const saved = await route.PUT(
      request({ section, value: DEFAULTS[section], version: null }),
    );
    assert.equal(saved.status, 200, section);
    savedVersions[section] = (await saved.json()).version;
  }
  const chosen = structuredClone(DEFAULTS.landing);
  chosen.banners[0].desktopPreset = "food-fresh";
  chosen.banners[0].widePreset = "beauty-blue";
  chosen.banners[0].wideImage = "/uploaded-wide.webp";
  const savedLanding = await route.PUT(
    request({
      section: "landing",
      value: chosen,
      version: savedVersions.landing,
    }),
  );
  assert.equal(savedLanding.status, 200);
  const persisted = decodeSettings(Object.fromEntries(data)).landing.banners[0];
  assert.equal(persisted.desktopPreset, "food-fresh");
  assert.equal(persisted.widePreset, "beauty-blue");
  assert.equal(persisted.wideImage, "/uploaded-wide.webp");
  const before = operations;
  const injected = { ...DEFAULTS.partner, sellerLink: "javascript:alert(1)" };
  assert.equal(
    (
      await route.PUT(
        request({
          section: "partner",
          value: injected,
          version: JSON.stringify(DEFAULTS.partner),
        }),
      )
    ).status,
    400,
  );
  assert.equal(operations, before);
  assert.equal(data.size, Object.keys(schemas).length);
  console.log(
    "PASS 권한·신규 키·입력 검증·설정 읽기·버전 충돌·전체 섹션 저장 (DB 호출 없음)",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
