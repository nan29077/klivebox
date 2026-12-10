const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  ts = require("typescript"),
  os = require("node:os");
const root = process.cwd();
const sandboxProcess = {
  env: {
    NODE_ENV: "development",
    IZBEAU_LOCAL_PREVIEW: "1",
    IZBEAU_DB_READONLY: "1",
    AUTH_SECRET: "test-jwt",
    IZBEAU_READONLY_TOTP_KEY: "test-otp",
  },
  cwd: () => temporary,
};
const temporary = fs.mkdtempSync(
  path.join(os.tmpdir(), "izbeau-readonly-test-"),
);
function load(file, mocks = {}) {
  const code = ts.transpileModule(
    fs.readFileSync(path.join(root, file), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    },
  ).outputText;
  const m = { exports: {} };
  vm.runInNewContext(
    "(function(require,module,exports,process,Buffer){" + code + "})",
    { URL },
    { filename: file },
  )(
    (n) => (Object.hasOwn(mocks, n) ? mocks[n] : require(n)),
    m,
    m.exports,
    sandboxProcess,
    Buffer,
  );
  return m.exports;
}
async function checkSellerDesignSettings(guard, request) {
  const storePath = "src/lib/izbeau/seller-preview-design.ts";
  const storeMocks = { "server-only": {}, "./readonly": guard };
  const store = load(storePath, storeMocks);
  const liveDesign = load("src/lib/liveSiteSettings.ts");
  const stickerDesign = load("src/lib/purchaseOverlayDesign.ts");
  const shopDesign = load("src/lib/shopAppearance.ts", { "@/lib/liveSiteSettings": liveDesign });
  const sellerA = {
    id: "seller-a",
    userId: "user-a",
    liveSiteSettings: JSON.stringify({ siteTitle: "기존 대문" }),
    purchaseOverlayToken: "a".repeat(40),
    purchaseOverlayResetAt: null,
    purchaseOverlaySound: false,
  };
  const sellerB = {
    ...sellerA,
    id: "seller-b",
    userId: "user-b",
    purchaseOverlayToken: "b".repeat(40),
  };
  const noTokenSeller = { ...sellerA, id: "seller-c", userId: "user-c", purchaseOverlayToken: null };
  const settingDb = new Map([
    [stickerDesign.purchaseStickerKey(sellerA.id), "happy-shopping-bag"],
    [shopDesign.sellerShopMarginKey(sellerA.id), "/shop-scenes/margin-linen.webp"],
  ]);
  let session = { user: { role: "SELLER", id: sellerA.userId } };
  let writeAttempts = 0;
  const write = async (model, action, apply) => {
    writeAttempts++;
    return guard.isReadonlyPreview()
      ? guard.readonlyPreviewQuery({ model, action }, apply)
      : apply();
  };
  const prisma = {
    sellerProfile: {
      findUnique: async ({ where }) =>
        [sellerA, sellerB, noTokenSeller].find((seller) =>
          Object.entries(where).every(([key, value]) => seller[key] === value)) ?? null,
      update: async ({ where, data }) => write("SellerProfile", "update", () =>
        Object.assign([sellerA, sellerB, noTokenSeller].find((seller) => seller.id === where.id), data)),
    },
    setting: {
      findUnique: async ({ where }) => settingDb.has(where.key) ? { value: settingDb.get(where.key) } : null,
      upsert: async ({ where, update }) => write("Setting", "upsert", () => settingDb.set(where.key, update.value)),
      deleteMany: async ({ where }) => write("Setting", "deleteMany", () => settingDb.delete(where.key)),
    },
    liveStream: {
      findUnique: async ({ where }) => {
        const seller = where.shareCode === "test-b" ? sellerB : sellerA;
        return { seller, sellerId: seller.id, status: "LIVE", products: [], coupons: [] };
      },
      findMany: async () => [],
    },
    liveChannelNotice: { count: async () => 0 },
    buyerProfile: { findUnique: async () => null },
    $transaction: async (callback) => write(undefined, "transaction", () => callback(prisma)),
  };
  const mocks = {
    "@/lib/liveChannel": { syncChannelOf: async () => {}, isSecondaryRoom: async () => false, channelLiveInfo: async () => new Map() },
    "@/lib/live/priceServer": { viewerLivePrices: async () => new Map() },
    "@/lib/productAccess": { liveSaleStates: async () => new Map() },
    "@/lib/auth": { auth: async () => session },
    "@/lib/prisma": { prisma },
    "@/lib/influencerApiGuard": { influencerApiBlock: async () => null },
    "@/lib/izbeau/seller-preview-design": store,
    "@/lib/izbeau/readonly": guard,
    "@/lib/liveSiteSettings": liveDesign,
    "@/lib/purchaseOverlayDesign": stickerDesign,
    "@/lib/shopAppearance": shopDesign,
  };
  const assets = load("src/lib/purchaseOverlay.ts", {
    ...mocks,
    "@/lib/quickProduct": { parseQuickProductItems: () => [] },
  });
  const shopStorage = load("src/lib/shopAppearanceSettings.ts", mocks);
  const live = load("src/app/api/seller/live-site-settings/route.ts", mocks);
  const sticker = load("src/app/api/seller/purchase-overlay/route.ts", {
    ...mocks,
    "@/lib/gameSecrets": { newOverlayToken: () => assert.fail("미리보기에서 운영 OBS 키를 발급했습니다.") },
    "@/lib/purchaseOverlay": { ...assets, getOverlayPurchases: async () => [] },
  });
  const obs = load("src/app/api/overlay/purchases/route.ts", {
    ...mocks,
    "@/lib/gameSecrets": { OVERLAY_TOKEN_LENGTH: 40 },
    "@/lib/purchaseOverlay": { ...assets, getOverlayPurchases: async () => [] },
  });
  const shop = load("src/app/api/seller/shop/route.ts", { ...mocks, "@/lib/shopAppearanceSettings": shopStorage });
  const channel = load("src/app/api/live/[code]/channel/route.ts", {
    ...mocks,
    "@/lib/vodAccess": {},
    "@/lib/sellerLive": { sellerProfileImage: () => null },
    "@/lib/liveViewers": { countLiveViewers: () => 0 },
  });
  const getObs = (token) => obs.GET({ url: "http://fixture.invalid/api/overlay/purchases?k=" + token });
  const getChannel = async (code) => (await (await channel.GET({}, { params: { code } })).json()).channel.seller.liveSiteSettings;
  const firstDesign = liveDesign.LIVE_MARGIN_DESIGNS[0];
  assert.equal((await live.GET()).status, 200);
  assert.equal((await live.POST(request({ marginDesign: "invalid" }))).status, 400);
  assert.equal((await (await live.POST(request({ marginDesign: firstDesign.id }))).json()).preview, true);
  assert.equal((await (await live.GET()).json()).settings.siteTitle, "기존 대문");
  assert.equal(liveDesign.parseLiveSiteSettings(await getChannel("test-a")).marginDesign, firstDesign.id);
  assert.equal(liveDesign.parseLiveSiteSettings(await getChannel("test-b")).marginDesign, "");
  assert.equal((await live.POST(request({ marginDesign: "" }))).status, 200);
  assert.equal(liveDesign.parseLiveSiteSettings(await getChannel("test-a")).marginDesign, "");
  assert.equal(JSON.parse(sellerA.liveSiteSettings).siteTitle, "기존 대문");

  assert.equal((await sticker.POST(request({ action: "sticker", stickerId: null }))).status, 400);
  assert.equal((await sticker.POST(request({ action: "sticker", stickerId: "bunny-bag" }))).status, 200);
  assert.equal((await (await getObs(sellerA.purchaseOverlayToken)).json()).stickerId, "bunny-bag");
  assert.equal((await (await getObs(sellerB.purchaseOverlayToken)).json()).stickerId, "");
  assert.equal((await getObs("c".repeat(40))).status, 404);
  assert.equal((await sticker.POST(request({ action: "sound", sound: false }))).status, 409);
  assert.equal((await sticker.POST(request({ action: "sticker", stickerId: "" }))).status, 200);
  assert.equal((await (await getObs(sellerA.purchaseOverlayToken)).json()).stickerId, "");
  assert.equal(settingDb.get(stickerDesign.purchaseStickerKey(sellerA.id)), "happy-shopping-bag");
  session = { user: { role: "SELLER", id: noTokenSeller.userId } };
  assert.equal((await (await sticker.GET()).json()).token, null);
  assert.equal((await sticker.POST(request({ action: "sticker", stickerId: "bunny-bag" }))).status, 200);
  assert.equal((await (await sticker.GET()).json()).stickerId, "bunny-bag");

  session = { user: { role: "SELLER", id: sellerA.userId } };
  assert.equal(await shopStorage.getSellerShopMargin(sellerA.id), "/shop-scenes/margin-linen.webp");
  assert.equal((await shop.PUT(request({ shopMargin: firstDesign.src, shopName: "수정" }))).status, 409);
  assert.equal((await (await shop.PUT(request({ shopMargin: firstDesign.src }))).json()).preview, true);
  assert.equal(await shopStorage.getSellerShopMargin(sellerA.id), firstDesign.src);
  assert.equal(await shopStorage.getSellerShopMargin(sellerB.id), null);
  assert.equal((await shop.PUT(request({ shopMargin: "" }))).status, 200);
  assert.equal(await shopStorage.getSellerShopMargin(sellerA.id), null);
  assert.equal(settingDb.get(shopDesign.sellerShopMarginKey(sellerA.id)), "/shop-scenes/margin-linen.webp");
  assert.equal(await load(storePath, storeMocks).readPreviewSellerDesign("purchase-sticker", noTokenSeller.id), "bunny-bag");

  session = { user: { role: "BUYER", id: sellerA.userId } };
  assert.equal((await live.POST(request({ marginDesign: firstDesign.id }))).status, 401);
  assert.equal((await sticker.POST(request({ action: "sticker", stickerId: "bunny-bag" }))).status, 403);
  assert.equal((await shop.PUT(request({ shopMargin: firstDesign.src }))).status, 401);
  assert.equal(writeAttempts, 0, "미리보기에서 DB 쓰기를 시도했습니다.");

  session = { user: { role: "SELLER", id: sellerA.userId } };
  sandboxProcess.env.NODE_ENV = "production";
  try {
    assert.equal(await store.readPreviewSellerDesign("purchase-sticker", noTokenSeller.id), null);
    await assert.rejects(() => store.writePreviewSellerDesign("purchase-sticker", sellerA.id, "bunny-bag"));
    assert.equal((await (await live.POST(request({ marginDesign: firstDesign.id }))).json()).preview, false);
    assert.equal(liveDesign.parseLiveSiteSettings(sellerA.liveSiteSettings).marginDesign, firstDesign.id);
    assert.equal((await sticker.POST(request({ action: "sticker", stickerId: "bunny-bag" }))).status, 200);
    assert.equal(settingDb.get(stickerDesign.purchaseStickerKey(sellerA.id)), "bunny-bag");
    assert.equal((await shop.PUT(request({ shopMargin: firstDesign.src }))).status, 200);
    assert.equal(await shopStorage.getSellerShopMargin(sellerA.id), firstDesign.src);
    assert(writeAttempts > 0);
  } finally {
    sandboxProcess.env.NODE_ENV = "development";
  }
  console.log("PASS 셀러 디자인 저장·다시 읽기·공개 대문·OBS·샵·셀러 격리·권한·기본 복원·운영 경로 분리");
}

(async () => {
  const guard = load("src/lib/izbeau/readonly.ts");
  let calls = 0;
  for (const action of [
    "findMany",
    "findUnique",
    "findFirst",
    "count",
    "aggregate",
    "groupBy",
  ])
    await guard.readonlyPreviewQuery(
      { model: "User", action },
      async () => ++calls,
    );
  assert.equal(calls, 6);
  for (const action of [
    "create",
    "createMany",
    "update",
    "updateMany",
    "upsert",
    "delete",
    "deleteMany",
    "executeRaw",
    "queryRaw",
    "executeRawUnsafe",
    "queryRawUnsafe",
    "unknown",
  ])
    await assert.rejects(() =>
      guard.readonlyPreviewQuery(
        { model: "User", action },
        async () => ++calls,
      ),
    );
  await assert.rejects(() =>
    guard.readonlyPreviewQuery({ action: "findMany" }, async () => ++calls),
  );
  assert.equal(calls, 6);
  const deny = () => {
    throw Error("DB 접근 금지");
  };
  const totp = load("src/lib/totp.ts", {
    "@/lib/izbeau/readonly": guard,
    "@/lib/prisma": { prisma: new Proxy({}, { get: deny }) },
  });
  function code(secret) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0,
      value = 0,
      bytes = [];
    for (const c of secret) {
      value = (value << 5) | alphabet.indexOf(c);
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const h = crypto
      .createHmac("sha1", Buffer.from(bytes))
      .update(msg)
      .digest();
    const o = h[19] & 15;
    return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, "0");
  }
  const secret = totp.generateTotpSecret(),
    encrypted = totp.encryptSecret(secret);
  assert.equal(
    (await totp.verifyEnrolledTotp("existing", encrypted, code(secret))).ok,
    true,
  );
  assert.equal(
    (await totp.verifyEnrolledTotp("existing", encrypted, code(secret))).ok,
    false,
  );
  for (let i = 0; i < 10; i++)
    await totp.verifyEnrolledTotp("locked", encrypted, "bad");
  assert.equal(
    (await totp.verifyEnrolledTotp("locked", encrypted, code(secret))).reason,
    "LOCKED",
  );
  const pending = await totp.issuePendingSecret("new");
  assert.equal((await totp.completeEnrollment("new", code(pending))).ok, true);
  assert.ok(totp.resolveTotpSecret("new", null));
  assert.equal(
    (
      await totp.verifyEnrolledTotp(
        "new",
        totp.resolveTotpSecret("new", null),
        code(pending),
      )
    ).ok,
    false,
  );
  const config = load("src/lib/izbeau/config.ts", {
    "./metricAuto": load("src/lib/izbeau/metricAuto.ts"),
    "./banner-presets": load("src/lib/izbeau/banner-presets.ts"),
    "./home-video": load("src/lib/izbeau/home-video.ts"),
  });
  assert.equal(config.DEFAULTS.design, "E");
  const local = load("src/lib/izbeau/local-store.ts", {
    "server-only": {},
    "./config": config,
    "./readonly": guard,
  });
  assert.equal(Object.keys(await local.readLocalSettings()).length, 0);
  assert.equal(
    await local.writeLocalSetting("izbeau.design.active", '"B"', null),
    true,
  );
  assert.equal(
    await local.writeLocalSetting("izbeau.design.active", '"C"', null),
    false,
  );
  const results = await Promise.all([
    local.writeLocalSetting("izbeau.design.active", '"D"', '"B"'),
    local.writeLocalSetting("izbeau.design.active", '"E"', '"B"'),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  await assert.rejects(() =>
    local.writeLocalSetting("legacy.banner", "oops", null),
  );
  let role = "BUYER";
  const route = load("src/app/api/admin/izbeau/route.ts", {
    "@/lib/auth": { auth: async () => ({ user: { role } }) },
    "@/lib/prisma": { prisma: new Proxy({}, { get: deny }) },
    "@/lib/izbeau/config": config,
    "@/lib/izbeau/local-store": local,
    "@/lib/izbeau/settings": {
      isLocalPreview: () => true,
      getIzbeauSettings: async () => ({
        config: config.decodeSettings(await local.readLocalSettings()),
      }),
    },
  });
  const request = (value) => ({ json: async () => value });
  await checkSellerDesignSettings(guard, request);
  assert.equal(
    (await route.PUT(request({ section: "design", value: "A", version: null })))
      .status,
    403,
  );
  role = "SUPER_ADMIN";
  const prior = (await local.readLocalSettings())["izbeau.design.active"];
  assert.equal(
    (
      await route.PUT(
        request({ section: "design", value: "B", version: prior }),
      )
    ).status,
    200,
  );
  assert.equal((await route.GET()).status, 200);
  assert.equal(
    (
      await route.PUT(
        request({ section: "design", value: "A", version: prior }),
      )
    ).status,
    409,
  );
  let authConfig;
  let databaseUser = null;
  let queryCount = 0;
  const bcrypt = require("bcryptjs");
  const password = bcrypt.hashSync("synthetic-password-only", 4);
  load("src/lib/auth.ts", {
    "@/lib/authScope": load("src/lib/authScope.ts"),
    "@/lib/sessionGuard": { accountState: async () => databaseUser, forgetAccountState: () => {} },
    "@/lib/accountLabels": load("src/lib/accountLabels.ts"),
    "@/lib/loginLock": load("src/lib/loginLock.ts", {
      "@/lib/simpleRateLimit": { clientIp: () => "127.0.0.1" },
    }),
    "@/lib/socialPhone": { recordSocialPhone: deny },
    "next-auth": Object.assign(cfg => { authConfig = cfg; return {}; }, { CredentialsSignin: class extends Error {} }),
    "next-auth/providers/credentials": (cfg) => cfg,
    "next-auth/providers/kakao": (cfg) => cfg,
    "next-auth/providers/naver": (cfg) => cfg,
    "next-auth/providers/google": (cfg) => cfg,
    "@auth/prisma-adapter": { PrismaAdapter: () => ({}) },
    "next/headers": { cookies: async () => ({ get: () => null }) },
    "@/lib/prisma": {
      prisma: {
        sellerdaAgencyAccount: { findUnique: async () => null },
        user: {
          findUnique: async () => {
            queryCount++;
            return databaseUser;
          },
          update: deny,
        },
      },
    },
    "@/lib/referral": {
      SELLER_REF_COOKIE: "sb_ref",
      isValidSellerSlug: () => false,
      linkReferralForNewBuyer: deny,
    },
    "@/lib/impersonation": { verifyImpersonationToken: () => null },
    "@/lib/defaults": {
      randomAvatar: () => null,
      preferredProfileImage: (photo, avatar, image) =>
        photo || image || avatar || null,
    },
    "@/lib/totp": totp,
    "@/lib/izbeau/readonly": guard,
  });
  const authorize = authConfig.providers[0].authorize;
  databaseUser = {
    id: "synthetic-buyer",
    email: "buyer@example.invalid",
    password,
    isActive: true,
    role: "BUYER",
  };
  assert.equal(
    (
      await authorize({
        email: databaseUser.email,
        password: "synthetic-password-only",
      })
    ).role,
    "BUYER",
  );
  assert.equal(
    await authorize({ email: databaseUser.email, password: "wrong" }),
    null,
  );
  databaseUser = {
    ...databaseUser,
    id: "synthetic-admin",
    role: "SUPER_ADMIN",
    totpSecret: encrypted,
  };
  assert.equal(
    await authorize({
      email: databaseUser.email,
      password: "synthetic-password-only",
    }),
    null,
  );
  assert.equal(
    (
      await authorize({
        email: databaseUser.email,
        password: "synthetic-password-only",
        otp: code(secret),
      })
    ).mfaVerified,
    true,
  );
  databaseUser = null;
  assert.equal(
    await authConfig.callbacks.signIn({
      user: { email: "new@example.invalid" },
      account: { provider: "kakao" },
    }),
    "/auth/login?error=PreviewExistingOnly",
  );
  databaseUser = {
    id: "linked",
    role: "BUYER",
    email: "linked@example.invalid",
    accounts: [{ provider: "kakao", providerAccountId: "existing" }],
  };
  assert.equal(
    await authConfig.callbacks.signIn({
      user: databaseUser,
      account: { provider: "kakao", providerAccountId: "existing" },
      profile: {},
    }),
    true,
  );
  const session = await authConfig.callbacks.session({
    session: { user: {} },
    token: { role: "SUPER_ADMIN", sub: "synthetic-admin", mfaVerified: false },
  });
  assert.equal(session.user.role, "BUYER");
  assert.equal(session.user.mfaRequired, true);
  console.log(
    "PASS 기존 비밀번호 인증 / 잘못된 비밀번호·OTP 누락 차단 / 연결된 소셜 인증 / 신규 소셜 가입 차단 / 관리자 MFA 유지 (합성 계정, 실제 DB 호출 없음)",
  );
  console.log(
    "PASS 운영 DB 쓰기·원시 SQL 차단 / OTP 검증·재사용·잠금·로컬 등록 / E 기본값 / 로컬 설정 충돌 방지",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
