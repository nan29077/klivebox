/* 실제 DB·외부 발송을 사용하지 않는 가입/승인/사진 우선순위 회귀 검사. */
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  ts = require("typescript");
const cache = new Map();
function load(file, mocks = {}) {
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const req = (name) => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    if (name === "node:crypto") return crypto;
    if (name.startsWith("./") || name.startsWith("@/lib/")) {
      const target = name.startsWith("@/")
        ? path.resolve("src", name.slice(2) + ".ts")
        : path.resolve(path.dirname(file), name + ".ts");
      if (!cache.has(target)) cache.set(target, load(target));
      return cache.get(target);
    }
    throw Error("검사에서 허용하지 않은 모듈 접근: " + name);
  };
  vm.runInNewContext(
    "(function(require,module,exports){" + source + "\n})",
    { console, URL, Math },
    { filename: file },
  )(req, module, module.exports);
  return module.exports;
}
const defaults = load("src/lib/defaults.ts"),
  common = load("src/lib/accountAvatars.ts"),
  seller = load("src/lib/sellerAvatars.ts"),
  utils = load("src/lib/avatarUtils.ts"),
  avatars = load("src/lib/avatars.ts");
assert.equal(seller.SELLER_AVATARS.length, 30);
assert.equal(common.ACCOUNT_AVATARS.length, 50);
assert.equal(new Set(defaults.ALL_AVATARS).size, 80);
assert.equal(defaults.ALL_AVATARS.length, 80);
const hashes = new Set();
for (const src of defaults.ALL_AVATARS) {
  const bytes = fs.readFileSync(path.join("public", src));
  hashes.add(crypto.createHash("sha256").update(bytes).digest("hex"));
}
assert.equal(hashes.size, 80, "80개 서로 다른 원본");
for (const role of [
  "SELLER",
  "BUYER",
  "BRAND_ADMIN",
  "MIDDLE_ADMIN",
  "NODE",
  "SUPER_ADMIN",
]) {
  const pool =
    role === "SELLER" ? seller.SELLER_AVATARS : common.ACCOUNT_AVATARS;
  assert.equal(utils.getAvatarCount(role), pool.length);
  for (let i = 0; i < 100; i++) {
    assert.ok(pool.includes(avatars.getRandomAvatar(role)));
    assert.equal(
      utils.getAvatarByIdHash("account-" + i, role),
      defaults.pickRoleAvatar("account-" + i, role),
    );
  }
  assert.ok(pool.includes(utils.getDefaultAvatar(role, undefined, -1)));
}
for (let i = 1; i <= 10; i++)
  assert.equal(
    common.normalizeProfileAvatar("/avatars/라이브셀러_" + i + ".png"),
    seller.SELLER_AVATARS[i - 1],
  );
for (const [name, offset, count] of [
  ["관리자", 0, 5],
  ["중간관리자", 5, 5],
  ["브랜드사", 10, 6],
  ["여성구매회원", 16, 13],
  ["남성구매회원", 29, 13],
])
  for (let i = 1; i <= count; i++) {
    const url = "/avatars/" + name + "_" + i + ".png";
    assert.equal(
      common.normalizeProfileAvatar(url),
      common.ACCOUNT_AVATARS[offset + i - 1],
    );
    assert.equal(
      common.normalizeProfileAvatar(
        "https://klivebox.co.kr" + encodeURI(url) + "?v=old",
      ),
      common.ACCOUNT_AVATARS[offset + i - 1],
    );
  }
const photo = "https://images.example.com/my-photo.jpg";
assert.equal(common.normalizeProfileAvatar(photo), photo);
assert.equal(
  common.normalizeProfileAvatar("/uploads/%broken.jpg"),
  "/uploads/%broken.jpg",
);
const preferred = common.preferredProfileImage;
assert.equal(preferred(photo, common.ACCOUNT_AVATARS[0], null), photo);
assert.equal(preferred(null, photo, "https://provider.test/old.jpg"), photo);
assert.equal(preferred(null, common.ACCOUNT_AVATARS[0], photo), photo);
assert.equal(
  preferred(null, seller.SELLER_AVATARS[12], null),
  seller.SELLER_AVATARS[12],
);
assert.equal(
  preferred(null, "/avatars/관리자_1.png", null),
  common.ACCOUNT_AVATARS[0],
);
const response = {
  json: (body, options) => ({ body, status: options?.status || 200 }),
};
async function registration(role) {
  let saved;
  let creates = 0;
  const prismaMockTx = () => ({
    user: {
      create: async ({ data }) => {
        creates++;
        saved = data;
        return { id: "test-user" };
      },
    },
  });
  const route = load("src/app/api/auth/register/route.ts", {
    "next/server": { NextResponse: response },
    bcryptjs: { hash: async () => "<해시>" },
    "@/lib/prisma": {
      prisma: {
        user: {
          findUnique: async () => null,
          create: async ({ data }) => {
            creates++;
            saved = data;
            return { id: "test-user" };
          },
        },
        // 2026-12 가입은 트랜잭션 안에서 계정·셀러 태그를 함께 만든다.
        $transaction: async (fn) => fn(prismaMockTx()),
      },
    },
    "@/lib/klivebox/storefront": { storeDesigns: [{ id: "basic" }], findDesign: () => ({ id: "basic", initialBanner: null }) },
    "@/lib/klivebox/accounts": { groupCoupon: () => "TESTCOUPON" },
    "@/lib/sellerSlug": { withSellerSlug: async (_email, create) => create("test-slug") },
    "@/lib/partnerLink": { partnerByCode: async () => null },
    "@/lib/agency": { isOccupation: () => false, setSellerTag: async () => {} },
    "@/lib/partnerAgency": { resolveAgencyJoinCode: async () => null },
    "@/lib/simpleRateLimit": { signupBlocked: () => null, signupSucceeded: () => {} },
    "@/lib/defaults": defaults,
    "@/lib/settings": { getRegisterFieldSettings: async () => ({}) },
    "@/lib/referral": {
      isValidSellerSlug: () => false,
      linkReferralForNewBuyer: async () => {},
    },
    "@/lib/mentorReferral": {
      generateUniqueSellerReferralCode: async () => "TEST",
      findMentorByReferralCode: async () => null,
    },
    "@/lib/alimtalkTriggers": { notifySignupWelcome: async () => {} },
  });
  const result = await route.POST({
    json: async () => ({
      name: "검사용",
      email: "test@example.invalid",
      password: "test-only",
      role,
      gender: "female",
      phone: "01012345678",
    }),
  });
  assert.equal(result.status, 200);
  assert.equal(creates, 1);
  const expected = role === "SELLER" ? "SELLER" : "BUYER";
  assert.equal(saved.role, expected);
  assert.ok(
    (expected === "SELLER"
      ? seller.SELLER_AVATARS
      : common.ACCOUNT_AVATARS
    ).includes(saved.avatar),
  );
  assert.equal(
    preferred(null, saved.avatar, null),
    saved.avatar,
    "화면에서 재배정하지 않는다",
  );
}
async function approval(user) {
  let saved;
  const route = load("src/app/api/admin/sellers/approve/route.ts", {
    "next/server": { NextResponse: response },
    "@/lib/auth": { auth: async () => ({ user: { role: "SUPER_ADMIN" } }) },
    "@/lib/defaults": defaults,
    "@/lib/sessionGuard": { forgetAccountState: () => {} },
    "@/lib/sellerApproval": { markSellerApproved: async () => {} },
    "@/lib/prisma": {
      prisma: {
        // 2026-12 승인은 트랜잭션 안에서 신청 행을 잠그고 바꾼다.
        $transaction: async (fn) =>
          fn({
            $queryRaw: async () => [],
            sellerProfile: {
              findUnique: async () => ({ id: "seller", userId: "user", middleAdminId: null, user: { isActive: true, ...user } }),
              update: async () => ({ id: "seller", userId: "user" }),
            },
            user: {
              update: async ({ data }) => {
                saved = data;
              },
            },
          }),
      },
    },
  });
  await route.POST({ json: async () => ({ sellerId: "seller" }) });
  return saved;
}
(async () => {
  await registration("SELLER");
  await registration("BUYER");
  await registration("SUPER_ADMIN");
  assert.ok(
    seller.SELLER_AVATARS.includes(
      (
        await approval({
          role: "BUYER",
          avatar: common.ACCOUNT_AVATARS[0],
          image: null,
        })
      ).avatar,
    ),
  );
  for (const user of [
    { role: "SELLER", avatar: seller.SELLER_AVATARS[9], image: null },
    { role: "BUYER", avatar: photo, image: null },
    { role: "BUYER", avatar: common.ACCOUNT_AVATARS[0], image: photo },
  ])
    assert.equal(
      Object.hasOwn(await approval(user), "avatar"),
      false,
      "승인으로 직접 등록한 사진이나 기존 배정을 변경하지 않는다",
    );
  // node/* 계정 생성 API는 '총판 관리' 화면으로 옮겨져 410만 돌려주므로 검사에서 뺐다.
  for (const file of [
    "middle/sellers",
    "middle/brands",
    "admin/brands",
    "admin/middle-admins",
  ]) {
    const source = fs.readFileSync("src/app/api/" + file + "/route.ts", "utf8");
    assert.match(
      source,
      /avatar:\s*random(?:Seller|Account)Avatar\(/,
      file + " 계정 생성 시 저장",
    );
  }
  console.log(
    "프로필 회귀 검사 통과: 80종·가입·권한·승인·사진 우선순위·레거시 호환 (실제 DB/발송 0건)",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
