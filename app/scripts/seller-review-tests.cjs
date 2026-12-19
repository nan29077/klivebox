const { databaseUrl } = require("./klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
assert.equal(databaseUrl.pathname, "/klivebox_dev");
const { randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");
const Module = require("node:module"),
  load = Module._load;
let viewer;
const alerts = [];
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/auth") return { auth: async () => ({ user: viewer }) };
  if (name === "@/lib/notifications")
    return {
      ...load.call(this, name, ...args),
      writeAdminNotifications: async (_, v) => {
        alerts.push(v);
        return 1;
      },
      notifyAdmins: async (v) => {
        alerts.push(v);
      },
    };
  return load.call(this, name, ...args);
};
require("./mall-tests/react-cache-for-sim.cjs");
const { prisma: db } = require("@/lib/prisma");
const {
  listReviews,
  decideSeller,
  pendingSellerTotal,
} = require("@/lib/sellerReviews");
const { requestSeller } = require("@/lib/accountApply");
const { POST } = require("@/app/api/seller-approvals/route");
const check = require("@/app/api/auth/check-seller-status/route").POST;
const apply = require("@/app/api/my/apply-seller/route").POST;
const admin = { id: "klb-dev-admin", role: "SUPER_ADMIN" },
  partner = { id: "klb-dev-partner", role: "MIDDLE_ADMIN" },
  agency = { id: "klb-dev-partner-agency", role: "BUYER" },
  other = { id: "klb-dev-agency", role: "BUYER" };
const run = "review-" + randomUUID().slice(0, 12),
  pw = randomUUID(),
  ids = [];
const req = (payload) =>
  new Request("http://127.0.0.1:3099/api/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
const query = (who, status = "PENDING") =>
  listReviews(who, new URLSearchParams({ q: run, status }));
const find = async (who, u, status) =>
  (await query(who, status)).items.find((x) => x.userId === u.id);
const data = ({ key, userId }, approve = true) => ({
  key,
  userId,
  approve,
  reason: approve ? "" : "서류를 확인해 주세요.",
});
async function main() {
  const p = await db.middleAdminProfile.findUniqueOrThrow({
    where: { userId: partner.id },
  });
  const a = await db.kliveboxAgencyAccount.findUniqueOrThrow({
    where: { userId: agency.id },
  });
  const before = await pendingSellerTotal();
  async function make(label, role = "SELLER", aff = false, group = false) {
    const id = run + label;
    const u = await db.user.create({
      data: {
        id,
        name: id,
        role,
        email: id + "@fixture.invalid",
        password: await bcrypt.hash(pw, 4),
        ...(role === "SELLER"
          ? {
              sellerProfile: {
                create: {
                  isApproved: false,
                  shopName: id,
                  slug: id,
                  ...(aff ? { middleAdminId: p.id } : {}),
                  ...(group
                    ? {
                        groupStore: {
                          create: { coupon: randomUUID().slice(0, 12) },
                        },
                      }
                    : {}),
                },
              },
            }
          : {}),
      },
      include: { sellerProfile: true },
    });
    ids.push(id);
    if (aff)
      await db.mallSellerTag.create({
        data: { userId: id, agencyId: a.agencyId },
      });
    return u;
  }
  const single = await make("single"),
    joint = await make("joint", "SELLER", true),
    group = await make("group", "SELLER", true, true),
    move = await make("move", "SELLER", true);
  assert.equal((await query(admin)).pending, before + 4);
  assert.equal(await pendingSellerTotal(), before + 4);
  assert.equal((await query(agency)).total, 3);
  assert.equal((await query(partner)).total, 3);
  assert.equal((await query(other)).total, 0);
  for (const bad of [
    { ...admin, impersonating: true },
    { ...partner, channelSlotNo: 1 },
    { ...agency, mustResetPassword: true },
    { id: "klb-dev-buyer", role: "BUYER" },
    { ...other, role: "SUPER_ADMIN" },
  ])
    await assert.rejects(() => query(bad), { status: 403 });
  const singleRow = await find(admin, single);
  await assert.rejects(() => decideSeller(partner, data(singleRow)), {
    status: 403,
  });
  const jointRow = await find(partner, joint);
  await assert.rejects(() => decideSeller(other, data(jointRow)), {
    status: 403,
  });
  const moved = await find(agency, move);
  await db.mallSellerTag.update({
    where: { userId: move.id },
    data: { agencyId: null },
  });
  await assert.rejects(() => decideSeller(agency, data(moved)), {
    status: 403,
  });
  await assert.rejects(() => decideSeller(admin, data(moved)), { status: 409 });
  console.log(
    "본인 소속·무소속·변경된 소속·대리 로그인·일반 구매자 권한 검사 통과",
  );
  const results = await Promise.allSettled([
    decideSeller(agency, data(jointRow)),
    decideSeller(partner, data(jointRow)),
  ]);
  assert.equal(
    results.filter((r) => r.status === "fulfilled").length,
    1,
    results.map((r) => r.reason?.message).join(" "),
  );
  assert.equal(await db.sellerReview.count({ where: { userId: joint.id } }), 1);
  assert.ok(await find(agency, joint, "APPROVED"));
  await db.mallSellerTag.update({
    where: { userId: joint.id },
    data: { agencyId: null },
  });
  assert.equal((await query(agency, "APPROVED")).total, 0);
  assert.equal((await find(partner, group)).kind, "GROUP");
  await decideSeller(partner, data(await find(partner, group)));
  assert.ok(
    await db.groupStore.findUnique({
      where: { sellerId: group.sellerProfile.id },
    }),
  );
  console.log(
    "중복 승인 1건만 처리, 이전 소속 이력 차단, 공동구매 정보 보존 통과",
  );
  viewer = admin;
  assert.equal(
    (await POST(req({ ...data(singleRow, false), reason: " " }))).status,
    400,
  );
  await decideSeller(admin, data(singleRow, false));
  assert.equal(await find(admin, single), undefined);
  assert.ok(await db.user.findUnique({ where: { id: single.id } }));
  const credentials = { email: single.email, password: pw };
  const status = async (input) => (await check(req(input))).json();
  assert.equal(
    (await status({ ...credentials, password: "invalid" })).rejection,
    undefined,
  );
  const hold = (await status(credentials)).rejection;
  assert.ok(hold.reason);
  assert.ok((await status({ ...credentials, reapplyId: hold.id })).reapplied);
  await assert.rejects(() => decideSeller(admin, data(singleRow)), {
    status: 409,
  });
  assert.equal((await POST(req(data(await find(admin, single))))).status, 200);
  const buyer = await make("buyer", "BUYER");
  viewer = buyer;
  assert.ok((await apply()).ok);
  const application = await find(admin, buyer);
  assert.equal(application.kind, "BUYER");
  await decideSeller(admin, data(application, false));
  assert.ok((await apply()).ok);
  const duplicate = await apply();
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).alreadyApplied, true);
  await decideSeller(admin, data(await find(admin, buyer)));
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: buyer.id } })).role,
    "SELLER",
  );
  console.log(
    "사유 필수, 본인만 확인, 재신청, 이전 요청 무효화, 구매자 전환 통과",
  );
  const mall = await make("mall", "BUYER");
  await db.accountApplication.create({
    data: {
      userId: mall.id,
      name: mall.name,
      phone: "01000000000",
      email: mall.email,
      type: "INFLUENCER",
      data: JSON.stringify({ agencyCode: "KLBPARTAG", channelName: mall.name }),
    },
  });
  const mallRow = await find(agency, mall);
  assert.equal(mallRow.kind, "MALL");
  assert.equal(await find(other, mall), undefined);
  await decideSeller(agency, data(mallRow));
  const mallNow = () =>
    db.mallAccountProfile.findUniqueOrThrow({ where: { userId: mall.id } });
  assert.equal((await mallNow()).kliveboxEnabled, false);
  await requestSeller(mall.id);
  const access = await find(partner, mall);
  assert.equal(access.kind, "ACCESS");
  await decideSeller(partner, data(access, false));
  assert.equal((await mallNow()).kliveboxEnabled, false);
  await requestSeller(mall.id);
  await decideSeller(agency, data(await find(agency, mall)));
  assert.equal((await mallNow()).kliveboxEnabled, true);
  assert.ok(
    alerts.length >= 3 &&
      alerts.every((x) => x.linkUrl === "/admin/seller-approvals"),
  );
  assert.equal((await query(admin)).pending, await pendingSellerTotal());
  console.log(
    "브랜드몰 가입과 라이브 이용 권한 분리, 반려·재신청·승인, 알림 링크·대기 건수 일치 통과",
  );
}
async function cleanup() {
  const where = { userId: { in: ids } };
  for (const key of [
    "notification",
    "sellerReview",
    "mallSellerTag",
    "mallAccountProfile",
    "accountApplication",
  ])
    await db[key].deleteMany({ where });
  await db.groupStore.deleteMany({
    where: {
      sellerId: {
        in: (
          await db.sellerProfile.findMany({ where, select: { id: true } })
        ).map((x) => x.id),
      },
    },
  });
  await db.sellerProfile.deleteMany({ where });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
    } finally {
      await db.$disconnect();
    }
  });
