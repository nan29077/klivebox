// @ts-nocheck — K 라이브 박스 전용: 파트너 배분 주문의 취소 전 안내 금액 = 실제 차감액 확인 (2026-12-03, 로컬 DB 전용)
import "../klivebox-sim-guard.cjs";
import { randomUUID } from "node:crypto";
if (!["127.0.0.1", "localhost"].includes(new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x").hostname)) throw new Error("로컬 DB 전용");
let SESSION: any = null;
{
  const Module = require("node:module"); const orig = Module._load;
  const noop = new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : async () => undefined) });
  Module._load = function (r: string, ...rest: any[]) {
    if (r === "server-only") return {};
    if (r === "next/headers") return { headers: () => new Headers(), cookies: () => ({ get: () => undefined }) };
    if (r === "@/lib/auth") return { auth: async () => SESSION };
    if (r === "@/lib/alimtalkTriggers" || r === "@/lib/notifications" || r === "@/lib/buyerOrderNotify") return noop;
    if (r === "@/lib/seedpay") { const real = orig.call(this, r, ...rest); return { ...real, requestCancel: async () => ({ resultCd: "0000", resultMsg: "ok" }) }; }
    return orig.call(this, r, ...rest);
  };
  const React = require("react"); if (typeof React.cache !== "function") React.cache = (f: any) => f;
}
const { PrismaClient } = require("@/generated/prisma");
const db = new PrismaClient();
const T = "AFP" + randomUUID().slice(0, 6);
let pass = 0, fail = 0;
const ok = (c: boolean, l: string, d?: any) => { c ? pass++ : fail++; console.log(c ? "  ✔" : "  ✘", l, c ? "" : JSON.stringify(d)); };
(async () => {
  const mk = (role: string, l: string) => db.user.create({ data: { role, name: `${T}-${l}`, email: `${T}-${l}@sim.invalid` } });
  const uP = await mk("MIDDLE_ADMIN", "p"), uS = await mk("SELLER", "s"), uB = await mk("BUYER", "b"), uAd = await mk("SUPER_ADMIN", "ad");
  const partner = await db.middleAdminProfile.create({ data: { userId: uP.id, name: `${T} 파트너` } });
  const seller = await db.sellerProfile.create({ data: { userId: uS.id, slug: `${T}-s`.toLowerCase(), shopName: T, isApproved: true, middleAdminId: partner.id } });
  await db.buyerProfile.create({ data: { userId: uB.id } });
  const p = await db.product.create({ data: { name: `${T} 본사`, slug: `${T}-iz`.toLowerCase(), basePrice: 10000, supplyPrice: 4000, priceModel: "SUPPLY", isActive: true, isApproved: true, totalStock: 10, freeShipping: false, shippingFee: 3000 } });
  await db.sellerShopProduct.create({ data: { sellerId: seller.id, productId: p.id, isApproved: true, isActive: true } });
  SESSION = { user: { id: uB.id, role: "BUYER" } };
  const r = await require("@/app/api/orders/route").POST(new Request("http://x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sellerId: seller.id, items: [{ productId: p.id, quantity: 1 }], shippingName: "a", shippingPhone: "010", shippingAddress: "x" }) }));
  const o = (await r.json()).order;
  ok(r.status === 201 && Number(o.finalAmount) === 13000, "본사 공급 상품 10,000 + 배송비 3,000 주문", o);
  await db.order.update({ where: { id: o.id }, data: { status: "PAID", paymentStatus: "COMPLETED", pgTid: "T" + o.id, pgProvider: "seedpay", paidAt: new Date() } });
  const st = require("@/lib/settlement"); const fees = await st.getPlatformFees();
  const line = async (pv?: any) => (await st.getSellerSettlementSummary(seller.id, fees, pv)).orders.find((x: any) => x.orderId === o.id);
  const before = (await line()).settlementAmount;
  const pv = (await line({ orderId: o.id, additionalRefund: 5000 })).projectedPartialDeduction;
  SESSION = { user: { id: uAd.id, role: "SUPER_ADMIN" } };
  const c = await require("@/app/api/payments/seedpay/cancel/route").POST(new Request("http://x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: o.id, partialAmount: 5000 }) }));
  const after = (await line()).settlementAmount;
  console.log(`  (셀러 정산 ${before} → ${after}, 안내 ${pv}, 예전 안내식 ${Math.round(5000 * 0.945)})`);
  ok(c.status === 200 && after === Math.round(before / 2), "5,000원 환불 → 셀러 정산이 정확히 절반(상품 결제액 기준 50%)", { before, after });
  ok(pv === before - after, "취소 전 안내 금액 = 실제 차감액", { pv, diff: before - after });
  await db.$disconnect(); console.log(`결과: 통과 ${pass} / 실패 ${fail}`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
