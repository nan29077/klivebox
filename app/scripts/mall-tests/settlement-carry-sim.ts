import "../klivebox-sim-guard.cjs";
import "./react-cache-for-sim.cjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";
import { settleCaptain, settlePartnerMall, captainSettlementSummary, partnerMallSettlementSummary } from "@/lib/mall/core";
import { brandMallSplit } from "@/lib/mall/brandSplit";
import { getPlatformRevenue } from "@/lib/revenue";
const url = new URL(process.env.KLIVEBOX_DATABASE_URL || "");
if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "43861" || url.pathname !== "/klivebox_sim") throw Error("임시 로컬 audit DB가 필요합니다.");
const db = new PrismaClient();
const key = randomUUID();
async function simulate() {
  const user = await db.user.create({ data: { role: "SELLER", name: "검증", email: key + "@audit.invalid" } });
  const seller = await db.sellerProfile.create({ data: { userId: user.id, slug: key, shopName: "검증" } });
  const mallData = { userId: user.id, listAmount: 10000, itemAmount: 10000, finalAmount: 10000 };
  for (const kind of ["captain", "partner"]) {
    const settle = () => kind === "partner" ? settlePartnerMall(db, user.id) : settleCaptain(db, seller.id);
    const summary = async () => (kind === "partner" ? await partnerMallSettlementSummary(db, user.id) : await captainSettlementSummary(db, seller.id))[0];
    async function credit(amount: number) {
      const order = await db.mallOrder.create({ data: { ...mallData, orderNumber: randomUUID() } });
      const common = { orderId: order.id, amount, baseAmount: amount * 10, rate: 10, status: "CONFIRMED" as const };
      return kind === "partner" ? db.mallPartnerReward.create({ data: { ...common, partnerUserId: user.id } })
        : db.mallReward.create({ data: { ...common, sellerId: seller.id, type: "CAPTAIN_COMMISSION", beneficiaryUserId: user.id } });
    }
    const first = await credit(1000);
    assert.equal((await settle()).net, 1000);
    const cancel = { where: { id: first.id }, data: { status: "CANCELLED" as const, cancelledAt: new Date() } };
    if (kind === "partner") await db.mallPartnerReward.update(cancel); else await db.mallReward.update(cancel);
    await assert.rejects(settle, /이월/);
    await credit(400);
    assert.equal((await settle()).net, 0);
    assert.equal((await summary()).clawback, 600);
    await credit(1100);
    const concurrent = await Promise.allSettled([settle(), settle()]);
    assert.deepEqual(concurrent.flatMap(x => x.status === "fulfilled" ? [x.value.net] : []), [500]);
    assert.equal((await summary()).settledTotal, 1500);
  }
  const paidAt = new Date("2018-01-10T06:00:00Z");
  for (const [used, fee] of [[0,286], [5000,143], [10000,0]]) {
    const when = new Date(+paidAt + used);
    const previousFee = (await brandMallSplit(db, { equals: when })).cardFee;
    await db.mallOrder.create({ data: { ...mallData, orderNumber: randomUUID(), paidAt: when, status: "PAID", pointUsed: used, finalAmount: 10000 - used, cardRateSnap: 2.86 } });
    assert.equal((await brandMallSplit(db, { equals: when })).cardFee - previousFee, fee);
  }
  const createdAt = new Date("2012-01-10T00:00:00Z");
  const base = { createdAt, sellerId: seller.id, totalAmount: 10000, finalAmount: 10000, paymentStatus: "COMPLETED" as const };
  for (const rate of [2, 3.5, null]) await db.order.create({ data: { ...base, orderNumber: randomUUID(), cardRateSnap: rate } });
  await db.socialOrder.create({ data: { sellerId: seller.id, createdAt, orderType: "CARD", amount: 12000, partialCancelledAmount: 2000, cardRateSnap: 1, paymentStatus: "PAID", name: "검증", phone: "", address: "" } });
  for (const value of ["11", "21"]) {
    await db.setting.upsert({ where: { key: "fee.cardRate" }, update: { value }, create: { key: "fee.cardRate", value } });
    const rev = await getPlatformRevenue({ dateFilter: { createdAt, sellerId: seller.id } });
    assert.equal(rev.totalPgFee, 936);
    assert.equal(rev.estimatedPgOrders, 1);
  }
  console.log("정산 회귀 시뮬레이션 통과");
}
simulate().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
