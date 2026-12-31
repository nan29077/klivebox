// DB·PG·알림 연결 없이 실제 정산 함수와 화면을 검사한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function load(relative, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../../src", relative), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const output = {};
  const resolve = name => {
    if (!Object.hasOwn(dependencies, name)) throw new Error("격리되지 않은 의존성 " + name);
    return dependencies[name];
  };
  new Function("exports", "require", js)(output, resolve);
  return output;
}

async function run() {
  const labels = load("lib/accountLabels.ts");
  const db = {};
  // 표 확인은 실제와 같이 "읽어지면 있음"으로만 본다(기억하지 않음).
  const tableReady = { createTableCheck: (probe) => Object.assign(() => probe().catch(() => false), { reset() {} }) };
  const split = load("lib/partnerSplit.ts", { "@/lib/prisma": { prisma: db }, "@/lib/accountLabels": labels, "@/lib/tableReady": tableReady });
  const agency = load("lib/agency.ts", {
    "@/lib/prisma": { prisma: db }, "@/lib/tableReady": tableReady, "@/lib/accountLabels": labels,
    "@/lib/settings": { getSettingsMap: async () => ({}) }, "@/lib/partnerSplit": split,
    "@/lib/cardFee": load("lib/cardFee.ts"), // 2026-11-30 K 브랜드몰 카드 결제 수수료
  });
  const date = day => new Date(day + "T12:00:00+09:00");
  let currentAgency = "A";
  db.sellerProfile = { findUnique: async () => ({ userId: "seller" }) };
  db.mallSellerTag = { findUnique: async () => ({ agencyId: currentAgency }) };
  db.mallAgency = { findUniqueOrThrow: async () => ({ id: currentAgency, mallRate: 2, kliveboxRate: 4 }) };
  db.testAccount = { findUnique: async () => null, findMany: async () => [] };
  db.setting = { findMany: async () => [] };
  const snap = await agency.orderAgencySnapshot(db, "s", "MALL");
  currentAgency = "B";
  assert.equal(snap.agencyIdSnap, "A");
  assert.equal((await agency.orderAgencySnapshot(db, "s", "KLIVEBOX")).agencyIdSnap, "B");
  currentAgency = null;
  assert.equal((await agency.orderAgencySnapshot(db, "s", "MALL")).agencyRateSnap, 0);

  const sale = { agencyId: "A", sellerId: "s", channel: "MALL", paidAt: date("2026-08-10"), refundAt: date("2026-09-10"),
    amount: 100000, rate: snap.agencyRateSnap, legacyRefundCounted: true };
  const closed = { channel: "MALL", agencyId: "A", month: "2026-08", rate: 2, sales: 100000, amount: 2000, paidAt: date("2026-09-01"), recoveredFee: 0 };
  const calc = agency.agencyChannelBalance;
  assert.equal(calc([sale], [closed], "2026-09").remaining, 2000);
  assert.equal(calc([sale], [closed], "2026-10").remaining, 2000);
  assert.equal(calc([sale], [], "2026-10").remaining, 0);
  assert.equal(calc([sale], [closed], "2026-08").gross, 100000);
  assert.equal(calc([{ ...sale, refundAt: date("2026-08-30") }], [closed], "2026-08").gross, 0);
  const fractional = { ...sale, refundAt: null, amount: 26, rate: 2 };
  assert.equal(calc([fractional, fractional], [], "2026-08").earned, 2);
  assert.equal(calc([{ ...sale, refundAt: date("2026-08-30") }], [closed], "2026-09").remaining, 0);
  const october = { ...sale, paidAt: date("2026-10-10"), refundAt: null, amount: 20000, rate: 5 };
  const partial = calc([sale, october], [closed], "2026-10");
  assert.deepEqual([partial.earned, partial.recovered, partial.fee, partial.remaining], [1000, 1000, 0, 1000]);
  const offset = { ...closed, month: "2026-10", sales: 20000, rate: 5, amount: 0, recoveredFee: 1000 };
  const november = calc([sale, { ...october, paidAt: date("2026-11-01"), amount: 60000 }], [closed, offset], "2026-11");
  assert.deepEqual([november.fee, november.recovered, november.remaining], [2000, 1000, 0]);
  const old = { ...closed, month: "2026-09", sales: -50000, amount: 0, recoveredFee: null };
  assert.equal(calc([sale], [closed, old], "2026-10").remaining, 1000);

  // 실제 월 조회가 환불 완료 상태까지 가져오고 현재 소속이 바뀐 이전 셀러의 실적도 계산하는지 확인.
  const queries = [];
  db.$queryRawUnsafe = async () => [{ c: 3 }];
  db.mallAgency.findMany = async () => [{ id: "A" }, { id: "B" }];
  db.mallSellerTag.findMany = async () => [{ userId: "seller", agencyId: "B" }];
  db.user = { findMany: async () => [{ id: "seller", name: "테스트", sellerProfile: { id: "s" } }] };
  db.mallAgencyPayout = { findMany: async () => [closed, { ...closed, channel: "KLIVEBOX" }] };
  db.mallOrder = { findMany: async () => [{ id: "o", agencyIdSnap: "A", agencyRateSnap: 2, captainSellerId: "s", paidAt: sale.paidAt, cancelledAt: sale.refundAt, itemAmount: 100000 }] };
  let pgHistory = {};
  db.order = { findMany: async q => {
    queries.push(q);
    return [{ id: "main", agencyIdSnap: "A", agencyRateSnap: 4, agencyBaseSnap: "SUPPLY", sellerId: "s", paidAt: sale.paidAt,
      refundedAt: sale.refundAt, paymentStatus: "REFUNDED", totalAmount: 100000, finalAmount: 100000, ...pgHistory, items: [
        { id: "i", productId: "p", totalPrice: 100000, quantity: 1, supplyPriceSnap: 60000, sellerFeeRateSnap: 5, isSellerProductSnap: false },
      ] }];
  } };
  db.product = { findMany: async () => [] };
  db.sellerProfile.findMany = async () => [];
  const ready = { findFirst: async () => null, findMany: async () => [] };
  db.kliveboxPartnerSplit = db.kliveboxPartnerSellerSplit = db.kliveboxOrderItemSplit = ready;
  const report = await agency.agencyReport(db, "2026-09", { withSellers: true });
  assert(queries[0].where.OR[1].paymentStatus.in.includes("REFUNDED"));
  assert.deepEqual(report.rows.map(r => [r.id, r.mallRemaining, r.mainRemaining, r.sellerCount]), [["A", 2000, 2400, 0], ["B", 0, 0, 1]]);

  // 실제 시드페이 방식: 최종 취소 누적액이 결제액과 같아도 이미 지급한 수수료는 남는다.
  pgHistory = { partialCancelAmount: 100000, pgAuthData: JSON.stringify({ cancels: [
    { at: date("2026-08-20"), ccAmt: 25000 }, { at: date("2026-09-10"), ccAmt: 75000 }
  ] }) };
  const pgRefund = await agency.agencyReport(db, "2026-09");
  assert.equal(pgRefund.rows[0].mainRemaining, 1800);
  pgHistory = { paymentStatus: "COMPLETED", status: "PAID", partialCancelAmount: 25000, partialCancelledAt: sale.refundAt,
    pgAuthData: JSON.stringify({ cancels: [{ at: sale.refundAt, ccAmt: 25000 }] }) };
  const partialRefund = await agency.agencyReport(db, "2026-09");
  assert.equal(partialRefund.rows[0].mainRemaining, 600);
  pgHistory = {};

  // 같은 채널·월에 대한 재시도는 최초 지급 기록을 유지한다.
  let receipt = null;
  let newerClosed = false;
  db.$transaction = async fn => fn(db);
  db.$queryRaw = async () => [];
  db.mallAgencyPayout.findUnique = async () => receipt;
  db.mallAgencyPayout.findFirst = async () => newerClosed ? { id: "newer" } : null;
  db.mallAgencyPayout.create = async ({ data }) => { assert.equal(receipt, null); receipt = data; };
  db.mallAgencyPayout.deleteMany = async () => { receipt = null; };
  const payInput = { agencyId: "A", month: "2026-08", channel: "MALL" };
  db.mallAgencyPayout.findMany = async () => [];
  db.mallOrder.findMany = async () => [{ id: "m", agencyIdSnap: "A", agencyRateSnap: 2, captainSellerId: "s",
    paidAt: sale.paidAt, itemAmount: 100000, cancelledAt: null }];
  assert.equal((await agency.markAgencyPaid(db, "admin", payInput)).amount, 2000);
  db.mallOrder.findMany = async () => [];
  assert.equal((await agency.markAgencyPaid(db, "admin", payInput)).amount, 2000);
  newerClosed = true;
  await assert.rejects(agency.unmarkAgencyPaid(db, payInput), /이후 월/);
  newerClosed = false;
  await agency.unmarkAgencyPaid(db, payInput);
  assert.equal(receipt, null);

  // 실패한 트랜잭션은 커밋되지 않는 모의 저장소. 기본값과 앞선 셀러 값의 부분 저장을 검사한다.
  let applied = [];
  db.$transaction = async fn => {
    const draft = [];
    const tx = { sellerProfile: { findMany: async () => [{ id: "one" }, { id: "two" }] },
      kliveboxPartnerSplit: { upsert: async q => draft.push(q.update.partnerRate) },
      kliveboxPartnerSellerSplit: { upsert: async q => draft.push(q.update.partnerRate) } };
    const result = await fn(tx);
    applied = draft;
    return result;
  };
  const rates = value => ({ partnerRate: 20, sellers: [{ sellerId: "one", partnerRate: 30 }, { sellerId: "two", partnerRate: value }] });
  await assert.rejects(split.savePartnerRates("p", rates(101), "u", db));
  assert.deepEqual(applied, []);
  await split.savePartnerRates("p", rates(40), "u", db);
  assert.deepEqual(applied, [20, 30, 40]);
  const snapMap = new Map([["fixed", { middleAdminId: "original", kind: "SUPPLIED", partnerRate: 10, bonusRate: 3, bonusBase: "SALE" }]]);
  const book = new split.SplitRateBook(new Map(), new Map(), new Map([["s", "new"]]), snapMap, { bonusRate: 3, bonusBase: "SALE" }, true);
  const resolve = id => book.resolve({ sellerId: "s", orderItemId: id, type: "supply" });
  assert.equal(resolve("previously-unaffiliated"), null);
  assert.equal(resolve("fixed").partnerId, "original");

  const request = { id: "r", sellerId: "s", status: "REQUESTED" };
  let earned = 900;
  const requests = { findUnique: async () => request, groupBy: async () => [{ status: request.status, _sum: { amount: 1000 } }],
    updateMany: async q => { request.status = q.data.status; return { count: 1 }; } };
  const payoutDb = { mallPayoutRequest: requests, $queryRawUnsafe: async () => [{ c: 1 }], $transaction: async fn => fn({
    $queryRaw: async () => [], mallPayoutRequest: requests,
    mallReward: { aggregate: async q => ({ _sum: { amount: q.where.status === "CONFIRMED" ? earned : 0 } }) },
  }) };
  const payout = load("lib/mall/payout.ts", { "@/lib/txRetry": { transactionWithRetry: (db, run) => db.$transaction(run) }, "@/lib/prisma": { prisma: payoutDb }, "@/lib/payout": {}, "@/lib/settings": {},
    "@/lib/accountLabels": labels, "@/lib/mall/core": { MallError: Error },
    "@/lib/notifications": { writeNotifications: async () => {} },
    "@/lib/payoutNotifications": { payoutResultNotice: () => ({}) } });
  for (const action of ["check", "approve", "pay"]) await assert.rejects(payout.processMallPayout("admin", "r", action), /부족/);
  assert.equal(request.status, "REQUESTED");
  earned = 1000;
  await payout.processMallPayout("admin", "r", "check");
  assert.equal(request.status, "REQUESTED");
  await payout.processMallPayout("admin", "r", "approve");
  assert.equal(request.status, "APPROVED");

  earned = 800;
  await assert.rejects(payout.processMallPayout("admin", "r", "pay"), /부족/);
  assert.equal(request.status, "APPROVED");

  // 주문 목록의 정상 구매자·운영자 응답과 역할별 공개 범위를 확인한다.
  let role = "BUYER";
  const requestedFilters = [];
  const orderRoutes = load("app/api/orders/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
    "node:crypto": require("node:crypto"), "node:util": require("node:util"), "@/lib/live/price": {}, "@/lib/auth": { auth: async () => ({ user: { role, id: "buyer" } }) },
    "@/lib/prisma": { prisma: { order: { findMany: async ({ where }) => {
      requestedFilters.push(where);
      return [{ id: "o", items: [], guestToken: "fixture", agencyRateSnap: 2, agencyIdSnap: "A", agencyBaseSnap: "SALE" }];
    } } } },
    ...Object.fromEntries(["cardFee", "partnerAgency", "liveChannel", "live/viewerLog", "agency", "margin", "partnerCommission", "shipping", "settlement",
      "shortform/order", "live/priceServer", "live/couponExpiry", "cartLive", "cartLimits", "orderStock", "guestOrder", "quickProduct", "productAccess", "partnerSplit", "orderCoupon", "shopOpen", "txRetry", "purchaseStock", "quickProductShipping", "shippingBundle"].map(name => ["@/lib/" + name, {}])),
  });
  const buyerList = await orderRoutes.GET();
  assert.deepEqual(requestedFilters[0], { userId: "buyer" });
  assert.equal(buyerList.body.orders[0].id, "o");
  for (const field of ["guestToken", "agencyIdSnap", "agencyRateSnap", "agencyBaseSnap"]) assert(!Object.hasOwn(buyerList.body.orders[0], field));
  role = "NODE";
  assert.equal((await orderRoutes.GET()).status, 403);
  assert.equal(requestedFilters.length, 1);
  role = "SUPER_ADMIN";
  assert.equal((await orderRoutes.GET()).status, 200);
  assert.deepEqual(requestedFilters[1], {});

  const { activeSidebarHref } = load("components/shared/activeSidebarHref.ts");
  const menus = ["/admin", "/admin/mall", "/admin/mall?tab=orders"].map(href => ({ href }));
  assert.equal(activeSidebarHref(menus, "/admin/mall", new URLSearchParams("tab=orders")), menus[2].href);
  assert.equal(activeSidebarHref(menus, "/admin/mall", new URLSearchParams("tab=codes")), menus[1].href);
  const detail = load("components/mall/OrderDetailView.tsx", {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"), "next/link": { default: () => null },
    "next/navigation": { useRouter: () => ({}) }, "lucide-react": { CheckCircle2: () => null },
    "@/lib/mall/format": { won: String }, "./MyView": { StatusChip: () => null },
  }).default;
  for (const status of ["PENDING", "PAID", "CONFIRMED", "CANCELLED", "RETURNED"]) {
    const html = renderToStaticMarkup(React.createElement(detail, { initial: { id: "o", items: [], createdAt: sale.paidAt, status }, justPaid: true }));
    assert.equal(html.includes("주문이 완료됐어요"), ["PAID", "CONFIRMED"].includes(status));
  }
  console.log("통과: 소속 이동·승인 전후 환불·두 채널 월 정산·잔액 이월·기존 지급·비율 저장 롤백·출금 잔액·메뉴·주문 화면");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
