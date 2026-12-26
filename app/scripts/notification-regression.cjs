// 실행: node scripts/notification-regression.cjs
// 실제 API 핸들러를 실행하고 DB, 사용자 세션, 결제사, 송금사를 모의 객체로 대체한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const src = path.join(__dirname, "../src");
const settings = { getPayoutFeeRate: async () => 0, getMiddleSettleDays: async () => 2 };
const paymentData = () => ({ aron: { method: "ALIPAY", amount: "10.00" } });
const seller = { id: "seller-profile", userId: "seller", shopName: "점검용 셀러" };
const order = {
  id: "order", orderNumber: "SIM-001", userId: "buyer", sellerId: seller.id, seller,
  status: "PAID", paymentStatus: "COMPLETED", paidAt: new Date(), finalAmount: 10000,
  cancelStatus: null, cancelRequestedAt: null, deliveryStatus: "DELIVERED", pgTid: "sim-tid", pgAuthData: null,
};
const summary = { withdrawableAmount: 25000, availableTotal: 25000, orders: [] };
const admins = [{ id: "admin-a" }, { id: "admin-b" }];
const empty = async () => [];
const none = async () => null;
const noop = async () => {};
const json = (body) => new Request("http://127.0.0.1", { method: "POST", body: JSON.stringify(body) });
const routeParams = { params: { id: order.id } };

function testEnvironment() {
  let session = null;
  let failAlerts = 0;
  let failAdminAlert = false;
  let pg = async () => ({ ok: true, entry: { respCode: "04" } });
  let pgCalls = 0;
  let refunds = 0;
  let aligoCalls = 0;
  let tail = Promise.resolve();
  const state = { order: { ...order }, cardForm: null, cs: null, notices: [], partial: null, payout: null, partner: null, agency: null, mall: null };
  function matches(record, where) {
    return record && Object.entries(where).every(([key, value]) => {
      if (key === "OR") return value.some((clause) => matches(record, clause));
      const current = record[key];
      if (value?.in) return value.in.includes(current);
      if (value?.lt != null) return current < value.lt;
      if (value?.not !== undefined) return current !== value.not;
      return current === value || (current instanceof Date && value instanceof Date && +current === +value);
    });
  }
  const model = (key) => ({
    findUnique: async ({ where }) => matches(state[key], where) ? { ...state[key] } : null,
    findFirst: async ({ where }) => matches(state[key], where) ? { ...state[key] } : null,
    findMany: empty,
    create: async ({ data }) => (state[key] = { id: key, ...data }),
    update: async ({ data }) => (state[key] = { ...state[key], ...data }),
    updateMany: async ({ where, data }) => {
      if (!matches(state[key], where)) return { count: 0 };
      state[key] = { ...state[key], ...data };
      return { count: 1 };
    },
  });
  const db = {
    $queryRaw: noop,
    $queryRawUnsafe: async () => [{ c: 1 }],
    // 잠금 아래 처리되는 트랜잭션을 직렬화하고 실패 시 모의 상태를 복원한다.
    $transaction: (run) => {
      const work = tail.then(async () => {
        const snapshot = structuredClone(state);
        try { return await run(db); }
        catch (error) { Object.assign(state, snapshot); throw error; }
      });
      tail = work.catch(() => {});
      return work;
    },
    user: {
      findMany: async ({ where }) => {
        assert.deepEqual(where, { role: "SUPER_ADMIN", isActive: true });
        return admins;
      },
      findUnique: async ({ where }) => ({ id: where.id }),
    },
    notification: {
      createMany: async ({ data, skipDuplicates }) => {
        if (failAlerts > 0) { failAlerts--; throw new Error("모의 알림 DB 저장 오류"); }
        if (failAdminAlert && data.some((item) => admins.some((admin) => item.userId === admin.id))) {
          failAdminAlert = false;
          throw new Error("셀러 알림 저장 후 관리자 일괄 저장 실패");
        }
        let count = 0;
        for (const notice of data) {
          if (skipDuplicates && notice.id && state.notices.some((item) => item.id === notice.id)) continue;
          state.notices.push({ id: `sim${state.notices.length}`, isRead: false, createdAt: new Date(), ...notice });
          count++;
        }
        return { count };
      },
      findMany: async ({ where, take }) => state.notices.filter((n) => matches(n, where))
        .sort((a, b) => +b.createdAt - +a.createdAt || b.id.localeCompare(a.id)).slice(0, take),
      count: async ({ where }) => state.notices.filter((n) => matches(n, where)).length,
      updateMany: async ({ where, data }) => state.notices.filter((n) => matches(n, where)).forEach((n) => Object.assign(n, data)),
      deleteMany: async ({ where }) => { state.notices = state.notices.filter((n) => !matches(n, where)); },
    },
    order: model("order"),
    socialOrder: model("cardForm"),
    mallCsRequest: model("cs"),
    partialCancelRequest: {
      ...model("partial"),
      findFirst: async ({ where }) => matches(state.partial, where) ? { ...state.partial, order: state.order } : null,
    },
    sellerProfile: { findUnique: async () => seller },
    payoutRequest: model("payout"),
    payoutRequestOrder: { findMany: empty, createMany: noop },
    depositTransfer: { findFirst: none },
    middleAdminProfile: { findUnique: async () => ({ name: "파트너", bankName: "모의은행", accountNumber: "01", accountHolder: "점검", isActive: true }) },
    middleManagerSettlement: model("partner"),
    mallAgency: { findUnique: async () => ({ id: "agency", name: "에이전시", bankName: "모의은행", accountNumber: "01", accountHolder: "점검", createdAt: new Date("2026-11-01") }) },
    mallAgencyPayout: { findMany: empty, aggregate: async () => ({ _sum: { amount: 0 } }) },
    kliveboxAgencyPayoutRequest: { ...model("agency"), groupBy: empty },
    mallPayoutRequest: { ...model("mall"), groupBy: empty },
    mallOrder: { findUnique: async () => ({ ...state.order, receiverPhone: "01000000000", items: [] }) },
    mallReward: { aggregate: async ({ where }) => ({ _sum: { amount: where.status === "CONFIRMED" ? 25000 : 0 } }) },
  };
  const fakes = {
    "next/server": { NextResponse: { json: (value, init) => Response.json(value, init) } },
    "@/lib/prisma": { prisma: db },
    "@/lib/txRetry": { transactionWithRetry: (client, run) => client.$transaction(run), isTxConflict: () => false, isDbBusy: () => false },
    "@/lib/auth": { auth: async () => session },
    "@/lib/live/hostRoom": { roomAuth: async () => session, studioAuth: async () => session },
    "@/lib/settings": settings,
    "@/lib/guestOrder": { canAccessOrder: (record, id) => record.userId === id },
    "@/lib/influencerApiGuard": { influencerApiBlock: none },
    // 2026-12 출금 신청 시 주민번호는 암호화 보관(lib/residentNo). 여기선 형식 확인만 그대로 흉내 낸다.
    "@/lib/residentNo": { normalizeResidentNo: (v) => { const d = String(v ?? "").replace(/\D/g, ""); return d.length === 13 ? d : null; }, saveSellerResidentNo: async () => {} },
    "@/lib/hq/readonly": { isReadonlyPreview: () => false },
    "@/lib/settlement": { getPlatformFees: noop, getSellerSettlementSummary: async () => summary, getRecipientSettlementSummary: async () => summary, getSupplierPaidAmounts: async () => ({ reserved: 0, inProgress: 0 }) },
    "@/lib/liveChannel": { slotOf: none, channelOrderEarnings: empty },
    "@/lib/shippingBundle": { orderShippingNotice: none, formShippingNotice: none },
    "@/lib/agency": { AgencyError: Error, kstMonth: (date) => date?.toISOString().slice(0, 7) ?? "2026-12", agencyMonthlyFees: async (_db, _id, months) => new Map(months.map(month => [month, 10000])) },
    "@/lib/quickProduct": { parseQuickProductItems: () => [] },
    "@/lib/quickProductStock": { toQuickStockOps: () => [] },
    "@/lib/quickProductWaiting": { notifyWaitingBuyers: noop },
    "@/lib/shopOrderForm": {},
    "@/lib/socialOrderInstallment": {},
    "@/lib/partnerAgency": { agencyLinks: empty },
    "@/lib/cardFee": {},
    "@/lib/settleRule": { resolveSettleRule: async () => ({ rule: {} }) },
    "@/lib/settleRuleShared": { monthSettleDate: () => new Date(), ruleLabel: () => "모의 규칙" },
    "@/lib/businessDays": { isSettlementReleased: () => true, toYmd: () => "2026-12-01" },
    "@/lib/mall/core": { MallError: Error },
    "@/lib/alimtalkEngine": { sendTemplatedAlimtalk: async () => { aligoCalls++; } },
    "@/lib/mall/server": { requireSuperAdmin: async () => ({ id: "admin-a" }), mallErrorResponse: () => Response.json({}, { status: 500 }) },
    ...Object.fromEntries(["rates", "pgCancel", "pricing", "orderView", "adminOrders", "marketPrice", "accounts", "livePrice"].map((name) => ["@/lib/mall/" + name, {}])),
    "@/lib/mall/linkedProduct": { rememberHeadOfficeMallVisibility: noop },
    "@/lib/cooconpg": {},
    "@/lib/bankCodes": {},
    "@/lib/commissionRules": { syncCommissionsForCancelSafe: noop },
    "@/lib/seedpay": { requestCancel: async () => { pgCalls++; return { resultCd: "0000" }; } },
    "@/lib/orderStock": {
      cancelPaidOrderAndRestock: async (id, data) => { refunds++; await db.order.update({ data: { ...data, status: "CANCELLED" } }); },
      cancelPaidOrderAndRestockInTx: async (tx, id, data) => { refunds++; await tx.order.update({ data: { ...data, status: "CANCELLED" } }); },
    },
    "@/lib/paymentLog": { logPayment: noop },
    "@/lib/utils": { feeMultiplier: () => 1 },
    "@/lib/aron": {
      ARON_PROVIDER: "aron", readAronCharge: () => paymentData().aron, verifyAronSignature: () => true,
      refundAronOrder: async (input) => { pgCalls++; return pg(input); },
    },
  };
  const allowed = new Set([
    "live/reminders",
    "notifications", "payoutNotifications", "payout", "accountLabels", "cancelSettlementImpact", "payoutTransfer",
    "partnerPayout", "agencyLedger", "mall/payout", "orderCancelData", "refundNotifications", "buyerOrderNotify",
    "aronOrderRefund", "seedpayCancelHint", "socialOrderCancel", "mall/orderNotify",
  ]);
  const loaded = new Map();
  function load(name) {
    if (loaded.has(name)) return loaded.get(name);
    const file = path.join(src, name + ".ts");
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    function requireMock(id) {
      if (Object.hasOwn(fakes, id)) return fakes[id];
      if (id === "node:crypto") return require(id);
      if (id.startsWith("@/lib/") && allowed.has(id.slice(6))) return load(id.slice(2));
      throw new Error(`모의 객체를 설정하지 않은 의존성: ${name} → ${id}`);
    }
    const quiet = { error() {}, warn() {} };
    new Function("require", "module", "exports", "console", code)(requireMock, module, module.exports, quiet);
    loaded.set(name, module.exports);
    return module.exports;
  }
  return {
    state, db, lib: (name) => load(`lib/${name}`), api: (name, method = "POST") => load(`app/api/${name}/route`)[method],
    as: (role, id) => { session = role ? { user: { role, id } } : null; },
    failAlerts: (count) => { failAlerts = count; },
    failAdminAlert: () => { failAdminAlert = true; },
    pg: (fn) => { pg = fn; },
    pgCalls: () => pgCalls,
    refunds: () => refunds,
    aligoCalls: () => aligoCalls,
    recipients: (...ids) => assert.deepEqual(state.notices.map((n) => n.userId).sort(), ids.sort()),
  };
}

const codes = async (response, expected) => {
  assert.equal(response.status, expected, await response.clone().text());
  return response.json();
};

async function main() {
  const payoutInput = { amount: 5000, bankName: "모의은행", accountNumber: "01", accountHolder: "점검", bizNumber: "9001011234567", agreedDisclaimer: true };
  {
    const e = testEnvironment();
    e.as("SELLER", "seller");
    await codes(await e.api("seller/payouts")(json(payoutInput)), 200);
    e.recipients("admin-a", "admin-b");
    const payout = e.state.payout;
    e.as("SUPER_ADMIN", "admin-a");
    await codes(await e.api("admin/payouts")(json({ payoutId: payout.id, action: "approve" })), 200);
    assert.equal(await e.lib("payoutTransfer").markPayoutPaid(payout, { allowRejected: false }), true);
    assert.equal(await e.lib("payoutTransfer").markPayoutPaid(payout, { allowRejected: false }), false);
    e.recipients("admin-a", "admin-b", "seller", "seller");
    assert.deepEqual(e.state.notices.slice(2).map((item) => item.type), ["payout_approved", "payout_paid"]);
  }
  {
    const e = testEnvironment();
    const partner = e.lib("partnerPayout");
    await partner.requestPartnerPayout("partner-id", { amount: 5000 });
    e.state.partner.middleAdmin = { userId: "partner-owner" };
    await partner.decidePartnerPayout({ id: "partner", action: "REJECTED", reason: "모의 사유" });
    const agency = e.lib("agencyLedger");
    await agency.requestAgencyPayout("agency", "agency-owner", { amount: 5000 });
    await agency.decideAgencyPayout("admin-a", { id: "agency", action: "PAID" });
    e.recipients("admin-a", "admin-a", "admin-b", "admin-b", "partner-owner", "agency-owner");
    assert.match(e.state.notices.find((item) => item.userId === "partner-owner").message, /모의 사유/);
  }
  {
    const e = testEnvironment();
    const mall = e.lib("mall/payout");
    const result = await mall.requestMallPayout({ id: "seller" }, payoutInput);
    e.failAlerts(1);
    await assert.rejects(mall.processMallPayout("admin-a", result.id, "approve"));
    assert.equal(e.state.mall.status, "REQUESTED");
    await mall.processMallPayout("admin-a", result.id, "approve");
    await mall.processMallPayout("admin-a", result.id, "reject", "모의 사유");
    e.recipients("admin-a", "admin-b", "seller", "seller");
  }
  {
    const e = testEnvironment();
    const request = () => e.api("orders/[id]/buyer-cancel-request")(json({ reason: "모의 반품" }), routeParams);
    e.as("BUYER", "buyer");
    e.failAdminAlert();
    await codes(await request(), 500);
    e.recipients();
    assert.equal(e.state.order.pgAuthData, null);
    const submitted = await Promise.all([request(), request()]);
    const confirmations = await Promise.all(submitted.map((response) => codes(response, 200)));
    assert.equal(confirmations.filter((result) => result.already).length, 1);
    e.recipients("admin-a", "admin-b", "seller");
    e.as("SUPER_ADMIN", "admin-a");
    await codes(await e.api("orders/[id]/cancel-approve", "PATCH")(json({ rejectReason: "모의 반려" }), routeParams), 200);
    assert.equal(e.state.order.deliveryStatus, "DELIVERED");
    assert.equal(e.state.order.paymentStatus, "COMPLETED");
    e.recipients("admin-a", "admin-b", "seller", "seller", "buyer");
  }
  {
    const e = testEnvironment();
    e.state.partial = { id: "partial", orderId: "order", status: "REQUESTED", requestedBy: "seller", amount: 1500 };
    e.as("SUPER_ADMIN", "admin-a");
    e.failAlerts(1);
    const reject = () => e.api("orders/[id]/partial-cancel-request", "PATCH")(json({ rejectReason: "모의 반려" }), routeParams);
    await codes(await reject(), 500);
    assert.equal(e.state.partial.status, "REQUESTED");
    await codes(await reject(), 200);
    assert.equal(e.state.partial.status, "REJECTED");
    e.recipients("buyer", "seller");
  }
  {
    const e = testEnvironment();
    e.as("SUPER_ADMIN", "admin-a");
    e.state.partial = { id: "partial", orderId: "order", status: "REQUESTED", requestedBy: "seller", amount: 1500 };
    const approve = (amount, requestId = "partial") => e.api("payments/seedpay/cancel")(json({ orderId: "order", requestId, partialAmount: amount }), routeParams);
    await codes(await approve(1500, "other-request"), 409);
    await codes(await approve(0), 400);
    assert.equal(e.pgCalls(), 0);
    await codes(await approve(1400), 200);
    await codes(await approve(1400), 409);
    assert.equal(e.pgCalls(), 1);
    assert.equal(e.state.partial.status, "APPROVED");
    e.recipients("buyer", "seller");
    assert.ok(e.state.notices.every((item) => item.message.includes("1,400원")));
  }
  for (const code of ["00", "99"]) {
    const e = testEnvironment();
    e.state.order = { ...order, pgProvider: "aron", pgAuthData: JSON.stringify(paymentData()), cancelStatus: "REQUESTED" };
    e.as("SUPER_ADMIN", "admin-a");
    const approve = () => e.api("orders/[id]/cancel-approve")(json({}), routeParams);
    assert.equal((await codes(await approve(), 200)).pending, true);
    assert.equal((await codes(await approve(), 200)).pending, true);
    assert.equal(e.pgCalls(), 1);
    assert.equal(e.refunds(), 0);
    assert.ok(e.state.notices.every((item) => !item.title.includes("완료")));
    const { number } = JSON.parse(e.state.order.pgAuthData).aronRefund;
    const callback = async (refundNumber) => e.api("payments/aron/refund-callback")(json({
      origOrderNum: order.orderNumber, orderNum: refundNumber, respCode: code,
    }));
    assert.equal(await (await callback("other-refund")).text(), "OK");
    assert.equal(e.refunds(), 0);
    assert.equal(await (await callback(number)).text(), "OK");
    assert.equal(await (await callback(number)).text(), "OK");
    assert.equal(e.refunds(), code === "00" ? 1 : 0);
    assert.equal(e.state.order.cancelStatus, code === "00" ? "COMPLETED" : "REQUESTED");
    assert.equal(e.state.order.paymentStatus, code === "00" ? "REFUNDED" : "COMPLETED");
    e.recipients("buyer", "buyer", "seller", "seller", ...(code === "00" ? [] : ["admin-a", "admin-b"]));
  }
  {
    const e = testEnvironment();
    e.as("SELLER", "seller");
    await codes(await e.api("orders/[id]/cancel-request")(json({}), routeParams), 200);
    e.recipients("admin-a", "admin-b");
    e.as("SUPER_ADMIN", "admin-a");
    await codes(await e.api("orders/[id]/cancel-approve")(json({}), routeParams), 200);
    assert.equal(e.state.order.paymentStatus, "REFUNDED");
    assert.equal(e.pgCalls(), 1);
    e.recipients("admin-a", "admin-b", "buyer", "seller");
  }
  {
    const e = testEnvironment();
    e.state.cardForm = {
      ...order, buyerUserId: "buyer", orderType: "CARD", paymentStatus: "PAID", amount: 10000, title: "카드 주문서",
    };
    e.as("SELLER", "seller");
    await codes(await e.api("social-orders/[id]/cancel")(json({ action: "request", reason: "모의 환불" }), routeParams), 200);
    e.as("SUPER_ADMIN", "admin-a");
    await codes(await e.api("admin/social-orders/[id]/cancel-process")(json({ action: "approve" }), routeParams), 200);
    assert.equal(e.state.cardForm.cancelStatus, "COMPLETED");
    assert.equal(e.pgCalls(), 1);
    e.recipients("admin-a", "admin-b", "buyer", "seller");
  }
  {
    const e = testEnvironment();
    e.state.cs = { id: "cs", userId: "buyer", title: "점검용 문의", status: "RECEIVED" };
    const patch = () => e.api("admin/mall/[resource]", "PATCH")(json({ id: "cs", status: "DONE" }), { params: { resource: "cs" } });
    await codes(await patch(), 200);
    await codes(await patch(), 200);
    e.recipients("buyer");
    assert.equal(e.state.notices[0].linkUrl, "/mall/my?tab=cs");
  }
  {
    const e = testEnvironment();
    e.db.buyerProfile = { findUnique: async () => ({ notifyOrder: false }) };
    const { notifyMallOrder } = e.lib("mall/orderNotify");
    for (const event of ["PAID", "SHIPPING", "DELIVERED", "CANCELLED", "RETURNED"]) await notifyMallOrder(order.id, event);
    e.recipients("admin-a", "admin-b", "buyer", "buyer");
    assert.equal(e.aligoCalls(), 0);
    e.db.buyerProfile.findUnique = async () => ({ notifyOrder: true });
    await notifyMallOrder(order.id, "SHIPPING");
    e.recipients("admin-a", "admin-b", "buyer", "buyer", "buyer");
    assert.equal(e.aligoCalls(), 1);
  }
  {
    const e = testEnvironment();
    const { writeNotifications } = e.lib("notifications");
    const data = (userId, n) => ({ userId, title: `알림 ${n}`, message: "", type: "system", eventKey: `test:${n}` });
    await writeNotifications(e.db, [...Array.from({ length: 32 }, (_, n) => data("buyer", n)), data("seller", 0), data("buyer", 0)]);
    e.as("BUYER", "buyer");
    const list = e.api("notifications", "GET");
    const get = (query) => list({ nextUrl: new URL(`http://127.0.0.1/?${new URLSearchParams(query)}`) });
    const first = await codes(await get({}), 200);
    assert.equal(first.items.length, 30);
    assert.equal(first.unreadCount, 32);
    const sellerNotice = e.state.notices.find((n) => n.userId === "seller");
    const read = e.api("notifications/read");
    await codes(await read(json({ ids: [] })), 200);
    await codes(await read(json({ ids: [sellerNotice.id, first.items[0].id] })), 200);
    await codes(await e.api("notifications/[id]", "DELETE")(json({}), { params: { id: sellerNotice.id } }), 200);
    assert.equal(e.state.notices.find((n) => n.id === sellerNotice.id).isRead, false);
    const older = await codes(await get({ before: first.nextCursor }), 200);
    assert.equal(older.items.length, 2);
    assert.equal(older.unreadCount, 31);
    assert.ok(older.items.every((item) => item.isRead === false));
    e.as(null);
    await codes(await read(json({ ids: [] })), 401);
  }
  console.log("알림 회귀 13개 시나리오 통과 (모의 DB·결제사·권한)");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
