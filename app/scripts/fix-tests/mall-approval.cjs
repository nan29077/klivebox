// 일회용 로컬 MySQL에서 실제 결제 결과 처리기를 실행한다. 결제사 통신만 대체한다.
require("../klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
const url = new URL(process.env.KLIVEBOX_DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== "43861" || url.pathname !== "/klivebox_sim") throw Error("로컬 audit DB 전용");
process.env.SEEDPAY_MID = "fixture";
process.env.SEEDPAY_MERCHANT_KEY = "local-test-only";
const load = Module._load;
const approvals = [];
const refunds = [];
let respond, netOk = false;
let recordFailure = "";
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/seedpay") return {
    ...load.call(this, name, ...args),
    requestApproval: async (_url, p) => { approvals.push(p.tid); return respond(p.tid); },
    requestNetCancel: async () => ({ ok: netOk }),
    requestCancel: async ({ tid }) => { refunds.push(tid); return { resultCd: "0000" }; },
  };
  if (name === "@/lib/mall/core") {
    const core = load.call(this, name, ...args);
    return { ...core, markOrderPaid: async (...values) => {
      if (recordFailure === "write") throw Error("모의 DB 쓰기 실패");
      const order = await core.markOrderPaid(...values);
      if (recordFailure === "ack") throw Error("모의 커밋 응답 유실");
      if (recordFailure === "ack-after-cancel") {
        await core.cancelOrder(values[0], order.id, { refundPayment: async () => { refunds.push(order.pgTid); } });
        throw Error("정상 카드 취소 후 승인 커밋 응답 유실");
      }
      return order;
    } };
  }
  return load.call(this, name, ...args);
};
require("../mall-tests/react-cache-for-sim.cjs");
const { prisma: db } = require("@/lib/prisma");
const { buildSignVerifyHash } = require("@/lib/seedpay");
const { cancelOrder, cancelStalePendingMallOrders } = require("@/lib/mall/core");
const { POST } = require("@/app/api/mall/pay/result/route");
function notify(order, tid) {
  const date = "20261209120000", amount = "10000", no = order.orderNumber;
  return POST(new Request("http://localhost/test", { method: "POST", body: new URLSearchParams({
    resultCd: "0000", mbsReserved: order.id, ordNo: no, tid, goodsAmt: amount, mId: "fixture", ediDate: date,
    signData: buildSignVerifyHash(tid, "fixture", date, amount, no), netCancelUrl: "fixture",
  }) })).then(r => r.text());
}
async function main() {
  const user = await db.user.create({ data: { name: "구매자", email: randomUUID() + "@fixture.invalid" } });
  const createOrder = () => db.mallOrder.create({ data: {
    userId: user.id, orderNumber: randomUUID().replaceAll("-", ""), listAmount: 10000, itemAmount: 10000, finalAmount: 10000,
  } });
  const state = order => db.mallOrder.findUniqueOrThrow({ where: { id: order.id } });
  const order = await createOrder();
  let entered, release;
  const started = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  respond = async tid => { entered(); await gate; return { resultCd: "0000", tid }; };
  const first = notify(order, "transaction-one");
  const timeout = setTimeout(() => { throw Error("첫 번째 승인 요청 대기 시간 초과"); }, 15000);
  try { await started; } finally { clearTimeout(timeout); }
  try {
    for (const tid of ["transaction-two", "transaction-one"]) assert.doesNotMatch(await notify(order, tid), /paid=1/);
    assert.deepEqual(approvals, ["transaction-one"]);
    await assert.rejects(cancelOrder(db, order.id, { byUserId: user.id }), /승인 결과/);
    await db.mallOrder.update({ where: { id: order.id }, data: { createdAt: new Date(Date.now() - 3600000) } });
    await cancelStalePendingMallOrders(db);
    assert.equal((await state(order)).status, "PENDING");
  } finally { release(); }
  assert.match(await first, /paid=1/);
  assert.match(await notify(order, "transaction-one"), /paid=1/);
  assert.doesNotMatch(await notify(order, "transaction-two"), /paid=1/);
  assert.deepEqual(approvals, ["transaction-one"]);
  assert.equal((await state(order)).pgTid, "transaction-one");
  const declined = await createOrder();
  respond = async () => ({ resultCd: "9999", resultMsg: "모의 승인 거절" });
  await notify(declined, "declined");
  assert.equal((await state(declined)).status, "CANCELLED");
  respond = async () => { throw Error("모의 연결 끊김"); };
  const unknown = await createOrder();
  await notify(unknown, "unconfirmed");
  await notify(unknown, "another-attempt");
  assert.equal((await state(unknown)).status, "PENDING");
  assert.equal((await state(unknown)).pgTid, "unconfirmed");
  assert(!approvals.includes("another-attempt"));
  const malformed = await createOrder();
  respond = async () => ({});
  await notify(malformed, "missing-code");
  assert.equal((await state(malformed)).status, "PENDING");
  netOk = true;
  const reversed = await createOrder();
  await notify(reversed, "reversed");
  assert.equal((await state(reversed)).status, "CANCELLED");
  respond = async tid => ({ resultCd: "0000", tid });
  const write = await createOrder();
  recordFailure = "write";
  await notify(write, "write-failed");
  assert.deepEqual(refunds, ["write-failed"]);
  assert.equal((await state(write)).status, "CANCELLED");
  const ack = await createOrder();
  recordFailure = "ack";
  assert.match(await notify(ack, "committed"), /paid=1/);
  assert.deepEqual(refunds, ["write-failed"]);
  assert.equal((await state(ack)).status, "PAID");
  const cancelled = await createOrder();
  recordFailure = "ack-after-cancel";
  assert.doesNotMatch(await notify(cancelled, "already-refunded"), /paid=1/);
  assert.deepEqual(refunds, ["write-failed", "already-refunded"]);
  assert.equal((await state(cancelled)).status, "CANCELLED");
  console.log("동시 거래·재통지·취소·기한 만료·거절·망취소·결과 미확정·DB 쓰기 실패·커밋 응답 유실 통과");
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
