// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-03 전체 점검 수정분 시뮬레이션 — 실제 API 처리 코드(route.ts)를 그대로 불러 시험 DB 에서 돌린다.
//  · 로그인 세션·시드페이 승인/취소·알림톡은 가짜로 바꾼다(실제 결제망·발송 없음)
//  · 일회용 로컬 DB 에서만 실행(운영 DB 주소면 바로 멈춤)
// 실행(app 폴더): KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1/<시험DB> npx tsx --tsconfig tsconfig.json scripts/settlement-tests/audit-fixes-sim.ts
// SIM_NO_TABLE=1 → order_coupon_uses 표가 없는 DB 에서 "표가 없어도 주문·결제·취소는 된다"만 확인
import "../klivebox-sim-guard.cjs";
import { randomUUID } from "node:crypto";

process.env.SEEDPAY_MID = "m";
process.env.SEEDPAY_MERCHANT_KEY = "local-simulation-only";
const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("시뮬레이션은 로컬 DB에서만 실행합니다.");
const NO_TABLE = process.env.SIM_NO_TABLE === "1";

// ── 가짜 모듈 ─────────────────────────────────────────
let SESSION: any = null;
const pg = { approvals: 0, cancels: [] as any[], approvalHook: null as null | (() => Promise<void>), cancelResult: "0000" };
const alerts: any[] = [];
const noopProxy = new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : async () => undefined) });
{
  const Module = require("node:module");
  const origLoad = Module._load;
  const cache = new Map<string, any>();
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === "server-only") return {};
    if (request === "next/headers") return { headers: () => new Headers(), cookies: () => ({ get: () => undefined }) };
    if (request === "@/lib/auth") return { auth: async () => SESSION, signIn: async () => {}, signOut: async () => {}, handlers: {} };
    if (request === "@/lib/notifications") return new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : async (x: any) => { if (k === "notifyAdmins") alerts.push(x); }) });
    if (request === "@/lib/alimtalkTriggers" || request === "@/lib/buyerOrderNotify") return noopProxy;
    if (request === "@/lib/seedpay") {
      if (!cache.has(request)) {
        const real = origLoad.call(this, request, ...rest);
        cache.set(request, {
          ...real,
          ensureSeedpayConfigured: () => {},
          requestApproval: async (_url: string, p: any) => {
            pg.approvals++;
            if (pg.approvalHook) await pg.approvalHook();
            return { resultCd: "0000", resultMsg: "OK", tid: p.tid, method: "CARD" };
          },
          requestCancel: async (input: any) => {
            pg.cancels.push(input);
            return { resultCd: pg.cancelResult, resultMsg: pg.cancelResult === "0000" ? "취소 성공" : "실패" };
          },
          requestNetCancel: async () => ({ ok: true }),
        });
      }
      return cache.get(request);
    }
    return origLoad.call(this, request, ...rest);
  };
  const React = require("react");
  if (typeof React.cache !== "function") React.cache = (fn: unknown) => fn;
}

const { PrismaClient } = require("@/generated/prisma");
const db = new PrismaClient();
const TAG = "AFSIM" + randomUUID().slice(0, 6);
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail === undefined ? "" : JSON.stringify(detail)?.slice(0, 500)); }
};
const n = (v: any) => Math.round(Number(v ?? 0));

// route 불러오기
const R = (p: string) => require(p);
const ordersRoute = () => R("@/app/api/orders/route");
const abortRoute = () => R("@/app/api/orders/[id]/abort/route");
const cancelRoute = () => R("@/app/api/payments/seedpay/cancel/route");
const adminCancel = (body: any) => { SESSION = ADMIN; return cancelRoute().POST(json(body)); };
let ADMIN: any = null;
const approveRoute = () => R("@/app/api/orders/[id]/cancel-approve/route");
const prepareRoute = () => R("@/app/api/payments/seedpay/prepare/route");
const resultRoute = () => R("@/app/api/payments/seedpay/result/route");
const smartroResult = () => R("@/app/api/payments/smartropay/result/route");
const liveRoute = () => R("@/app/api/live/route");
const seedDataRoute = () => R("@/app/api/admin/seed-data/route");
const seedDummyRoute = () => R("@/app/api/admin/seed-dummy/route");

const json = (body: any) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const form = (fields: Record<string, string>) => {
  if (fields.resultCd === "0000" && fields.mid && fields.orderId) {
    fields.ediDate = "20261209120000";
    fields.signData = R("@/lib/seedpay").buildSignVerifyHash(fields.tid, fields.mid, fields.ediDate, fields.amount, fields.orderId);
  }
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return new Request("http://localhost/x", { method: "POST", body: f });
};
// Next 15(K 라이브 박스)는 params 가 Promise, Next 14(K 라이브 박스)는 객체 — 둘 다 되게
const params = (id: string) => ({ params: Object.assign(Promise.resolve({ id }), { id }) });
const as = (u: any, role: string) => { SESSION = { user: { id: u.id, role, email: u.email, name: u.name } }; };
async function call(fn: Promise<Response>) {
  const r = await fn;
  const text = await r.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text };
}

async function seed() {
  const mk = (role: string, label: string) => db.user.create({ data: { role, name: `${TAG}-${label}`, email: `${TAG}-${label}@sim.invalid` } });
  const [uA, uB, uBuyer, uAdmin, uRef] = [await mk("SELLER", "a"), await mk("SELLER", "b"), await mk("BUYER", "buyer"), await mk("SUPER_ADMIN", "admin"), await mk("SELLER", "ref")];
  const sellerA = await db.sellerProfile.create({ data: { userId: uA.id, slug: `${TAG}-a`.toLowerCase(), shopName: `${TAG} A`, isApproved: true } });
  const sellerB = await db.sellerProfile.create({ data: { userId: uB.id, slug: `${TAG}-b`.toLowerCase(), shopName: `${TAG} B`, isApproved: true } });
  const sellerRef = await db.sellerProfile.create({ data: { userId: uRef.id, slug: `${TAG}-r`.toLowerCase(), shopName: `${TAG} R`, isApproved: true, referralCommissionRate: 10 } });
  await db.buyerProfile.create({ data: { userId: uBuyer.id, referredBySellerId: sellerRef.id } });
  const prod = (label: string, extra: any) => db.product.create({
    data: { name: `${TAG} ${label}`, slug: `${TAG}-${label}`.toLowerCase(), basePrice: 10000, isActive: true, isApproved: true, totalStock: 5, freeShipping: false, shippingFee: 3000, ...extra },
  });
  const pA = await prod("pa", { sellerId: sellerA.id, totalStock: 100 });                       // 배송비 3,000
  const pAfree = await prod("pafree", { sellerId: sellerA.id, freeShipping: true, shippingFee: 0, totalStock: 50 });
  const pB = await prod("pb", { sellerId: sellerB.id });
  const liveA = await db.liveStream.create({ data: { sellerId: sellerA.id, title: "A방송", shareCode: `${TAG}A`, status: "ENDED", endedAt: new Date() } });
  const liveB = await db.liveStream.create({ data: { sellerId: sellerB.id, title: "B방송", shareCode: `${TAG}B`, status: "ENDED", endedAt: new Date() } });
  const cA = await db.liveCoupon.create({ data: { liveStreamId: liveA.id, code: `${TAG}CA`, discountType: "AMOUNT", discountValue: 1000, validDays: 30 } });
  const cA100 = await db.liveCoupon.create({ data: { liveStreamId: liveA.id, code: `${TAG}C100`, discountType: "PERCENT", discountValue: 100, validDays: 30 } });
  const cA60 = await db.liveCoupon.create({ data: { liveStreamId: liveA.id, code: `${TAG}C60`, discountType: "PERCENT", discountValue: 60, validDays: 30 } });
  const game = await db.game.create({ data: { sellerId: sellerA.id, type: "roulette", title: "게임", items: "[]" } });
  const gc = await db.gameCoupon.create({ data: { gameId: game.id, discountType: "AMOUNT", discountValue: 2000 } });
  const ugc = await db.userGameCoupon.create({ data: { userId: uBuyer.id, gameCouponId: gc.id, gameId: game.id, sellerId: sellerA.id, code: `${TAG}G1`, expiresAt: new Date(Date.now() + 86400000) } });
  return { uA, uB, uBuyer, uAdmin, sellerA, sellerB, sellerRef, pA, pAfree, pB, cA, cA100, cA60, ugc };
}

const ship = { shippingName: "시험", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1" };
async function order(s: any, sellerId: string, productId: string, qty = 1, couponCode?: string) {
  // 한 구매자로 여러 주문을 만든다 — 앞 주문을 지난 날짜로 옮겨 배송비가 묶이지 않게 한다(묶음은 shipping-tests/split-payment-sim.ts)
  await db.order.updateMany({ where: { userId: s.uBuyer.id, paymentStatus: "COMPLETED" }, data: { createdAt: new Date(Date.now() - 2 * 86400000) } });
  as(s.uBuyer, "BUYER");
  return call(ordersRoute().POST(json({ sellerId, items: [{ productId, quantity: qty }], ...ship, couponCode })));
}
async function markPaid(orderId: string) {
  await db.order.update({ where: { id: orderId }, data: { status: "PAID", paymentStatus: "COMPLETED", pgProvider: "seedpay", pgTid: "TID" + orderId.slice(-8), paidAt: new Date() } });
}
const stockOf = async (id: string) => n((await db.product.findUnique({ where: { id } })).totalStock);
const ucOf = async (couponId: string, userId: string) => db.userCoupon.findUnique({ where: { liveCouponId_userId: { liveCouponId: couponId, userId } } });

async function main() {
  if (NO_TABLE) await db.$executeRawUnsafe("DROP TABLE IF EXISTS order_coupon_uses");
  const s = await seed();
  ADMIN = { user: { id: s.uAdmin.id, role: "SUPER_ADMIN", email: s.uAdmin.email, name: "관리자" } };
  const settlement = R("@/lib/settlement");
  const fees = await settlement.getPlatformFees();

  if (NO_TABLE) {
    console.log("\n[표 없음] order_coupon_uses 표가 없는 DB");
    const o = await order(s, s.sellerA.id, s.pA.id, 1, s.cA.code);
    ok(o.status === 201 && n(o.body?.order?.discountAmount) === 1000, "쿠폰 주문 생성 정상(201, 할인 1,000)", o.body);
    as(s.uBuyer, "BUYER");
    const ab = await call(abortRoute().POST(new Request("http://x"), params(o.body.order.id)));
    ok(ab.status === 200, "결제창 이탈 처리 정상", ab.body);
    ok(await stockOf(s.pA.id) === 100, "재고 복원 정상");
    const o2 = await order(s, s.sellerA.id, s.pA.id, 1);
    await markPaid(o2.body.order.id);
    as(s.uAdmin, "SUPER_ADMIN");
    const c = await call(cancelRoute().POST(json({ orderId: o2.body.order.id })));
    ok(c.status === 200 && (await stockOf(s.pA.id)) === 100, "관리자 전액 취소·재고 복원 정상", c.body);
    return;
  }

  console.log("\n[A] 카드 취소 API — 최고관리자 전용");
  {
    const o = await order(s, s.sellerA.id, s.pAfree.id, 1);
    await markPaid(o.body.order.id);
    pg.cancels = [];
    as(s.uBuyer, "BUYER");
    const r1 = await call(cancelRoute().POST(json({ orderId: o.body.order.id, partialAmount: 3000 })));
    ok(r1.status === 403 && pg.cancels.length === 0, "구매자 본인이 직접 부르면 403, 시드페이 취소 안 함", r1);
    as(s.uA, "SELLER");
    const r2 = await call(cancelRoute().POST(json({ orderId: o.body.order.id })));
    ok(r2.status === 403, "셀러도 403(셀러는 취소 요청 흐름)", r2.status);
    const after = await db.order.findUnique({ where: { id: o.body.order.id } });
    ok(after.status === "PAID" && n(after.partialCancelAmount) === 0, "주문은 그대로(결제 완료, 환불 0원)");
    as(s.uAdmin, "SUPER_ADMIN");
    const r3 = await call(cancelRoute().POST(json({ orderId: o.body.order.id, partialAmount: 3000 })));
    ok(r3.status === 200 && pg.cancels.length === 1 && pg.cancels[0].ccAmt === 3000, "최고관리자는 부분취소 가능", r3.body);
  }

  console.log("\n[B-1] 라이브 쿠폰은 만든 셀러 주문에만");
  {
    const other = await order(s, s.sellerB.id, s.pB.id, 1, s.cA.code);
    ok(other.status === 409 && other.body.code === "COUPON_CHANGED" && !other.body.order, "다른 셀러의 쿠폰은 주문 생성 전 거절", other.body);
    ok(!(await ucOf(s.cA.id, s.uBuyer.id)), "쿠폰도 사용 처리되지 않음");
    const mine = await order(s, s.sellerA.id, s.pA.id, 1, s.cA.code);
    ok(mine.status === 201 && n(mine.body.order.discountAmount) === 1000 && n(mine.body.order.finalAmount) === 12000, "A 셀러 샵에서는 1,000원 할인(10,000 − 1,000 + 배송비 3,000 = 12,000)", mine.body?.order);
    s.couponOrder = mine.body.order.id;
  }

  console.log("\n[B-2] 결제 전 무효 주문의 쿠폰 되돌리기");
  {
    const uc1 = await ucOf(s.cA.id, s.uBuyer.id);
    ok(!!uc1?.usedAt, "주문 직후 쿠폰은 '사용함'");
    const rec = await db.orderCouponUse.findUnique({ where: { orderId: s.couponOrder } });
    ok(!!rec && rec.userCouponId === uc1.id && rec.createdUserCoupon === true, "주문-쿠폰 사용 기록 저장", rec);
    as(s.uBuyer, "BUYER");
    const ab = await call(abortRoute().POST(new Request("http://x"), params(s.couponOrder)));
    ok(ab.status === 200, "결제창 이탈 처리", ab.body);
    const uc2 = await ucOf(s.cA.id, s.uBuyer.id);
    ok(uc2 && uc2.usedAt === null, "이탈 뒤 쿠폰이 다시 '미사용'");
    ok(await stockOf(s.pA.id) === 100, "재고도 100개로 복원");
    const ab2 = await call(abortRoute().POST(new Request("http://x"), params(s.couponOrder)));
    ok(ab2.status === 200 && ab2.body.alreadyCancelled, "이탈 처리 두 번 불러도 안전");
    const again = await order(s, s.sellerA.id, s.pA.id, 1, s.cA.code);
    ok(again.status === 201 && n(again.body.order.discountAmount) === 1000, "같은 쿠폰으로 다시 주문하면 할인 적용", again.body?.order);
    const issued = await db.liveCoupon.findUnique({ where: { id: s.cA.id } });
    ok(n(issued.issuedCount) === 1, "발급 수는 1장 그대로(중복 증가 없음)", issued.issuedCount);
    // 30분 방치 정리 경로
    await db.order.update({ where: { id: again.body.order.id }, data: { createdAt: new Date(Date.now() - 40 * 60000) } });
    const { cleanupStalePendingOrders } = R("@/lib/orderCleanup");
    const del = await cleanupStalePendingOrders();
    ok(del >= 1 && !(await db.order.findUnique({ where: { id: again.body.order.id } })), "30분 방치 주문 정리됨");
    ok((await ucOf(s.cA.id, s.uBuyer.id)).usedAt === null, "방치 정리 뒤에도 쿠폰 '미사용'");
    // 게임 쿠폰
    const g = await order(s, s.sellerA.id, s.pA.id, 1, s.ugc.code);
    ok(g.status === 201 && n(g.body.order.discountAmount) === 2000, "게임 쿠폰 2,000원 적용", g.body?.order);
    const { voidPendingOrder } = R("@/lib/orderStock");
    await voidPendingOrder(g.body.order.id);
    ok((await db.userGameCoupon.findUnique({ where: { id: s.ugc.id } })).usedAt === null, "결제 실패 처리 뒤 게임 쿠폰 '미사용'");
    // 결제 완료 주문은 쿠폰을 돌리지 않음
    const p = await order(s, s.sellerA.id, s.pA.id, 1, s.cA.code);
    await markPaid(p.body.order.id);
    ok((await voidPendingOrder(p.body.order.id)) === "COMPLETED" && !!(await ucOf(s.cA.id, s.uBuyer.id)).usedAt, "결제 완료 주문은 무효 처리·쿠폰 되돌리기 안 함");
    s.paidCouponOrder = p.body.order.id;
  }

  console.log("\n[B-3] 결제 후 전액 취소 때만 재고 복원");
  {
    const base = await stockOf(s.pA.id);
    const o = await order(s, s.sellerA.id, s.pA.id, 2);
    ok(await stockOf(s.pA.id) === base - 2, `주문으로 재고 ${base} → ${base - 2}`);
    await markPaid(o.body.order.id);
    await db.order.update({ where: { id: o.body.order.id }, data: { cancelStatus: "REQUESTED", cancelType: "SAME_DAY", cancelAmount: 23000 } });
    as(s.uAdmin, "SUPER_ADMIN");
    pg.cancels = [];
    const ap = await call(approveRoute().POST(json({}), params(o.body.order.id)));
    const after = await db.order.findUnique({ where: { id: o.body.order.id } });
    ok(ap.status === 200 && after.status === "CANCELLED" && after.paymentStatus === "REFUNDED", "취소 승인 → 주문 취소·환불", ap.body);
    ok(pg.cancels.length === 1 && pg.cancels[0].ccAmt === 23000, "시드페이 전액(23,000) 취소 요청", pg.cancels);
    ok(await stockOf(s.pA.id) === base, `재고 ${base}개로 복원`);
    const ap2 = await call(approveRoute().POST(json({}), params(o.body.order.id)));
    ok(ap2.status === 400 && (await stockOf(s.pA.id)) === base, "다시 승인 눌러도 400, 재고 두 번 안 늘어남", ap2.status);

    // 관리자 부분취소 → 재고 그대로, 나머지 취소 → 그때 복원
    const o2 = await order(s, s.sellerA.id, s.pA.id, 1);
    await markPaid(o2.body.order.id);
    const b2 = await stockOf(s.pA.id);
    const pc = await call(adminCancel(({ orderId: o2.body.order.id, partialAmount: 5000 })));
    ok(pc.status === 200 && (await stockOf(s.pA.id)) === b2, "부분취소(5,000)는 재고 그대로", pc.body);
    const rest = await call(adminCancel(({ orderId: o2.body.order.id })));
    const a2 = await db.order.findUnique({ where: { id: o2.body.order.id } });
    ok(rest.status === 200 && a2.status === "CANCELLED" && n(a2.partialCancelAmount) === 13000, "나머지(8,000) 취소 → 전액 취소", rest.body);
    ok(pg.cancels.at(-1).ccAmt === 8000 && pg.cancels.at(-1).partCanFlg === "1", "두 번째는 남은 8,000원 부분취소로 요청");
    ok(await stockOf(s.pA.id) === b2 + 1, "전액이 된 순간 재고 1개 복원");
    // PG 호출 없이(수동) 전액 취소도 복원
    const o3 = await order(s, s.sellerA.id, s.pA.id, 1);
    await markPaid(o3.body.order.id);
    const b3 = await stockOf(s.pA.id);
    const sk = await call(adminCancel(({ orderId: o3.body.order.id, skipPgCancel: true })));
    ok(sk.status === 200 && (await stockOf(s.pA.id)) === b3 + 1, "PG 호출 없이(수동) 전액 취소도 재고 복원", sk.body);
    // PG 취소 실패면 아무것도 안 바뀜
    const o4 = await order(s, s.sellerA.id, s.pA.id, 1);
    await markPaid(o4.body.order.id);
    const b4 = await stockOf(s.pA.id);
    pg.cancelResult = "9999";
    const f4 = await call(adminCancel(({ orderId: o4.body.order.id })));
    pg.cancelResult = "0000";
    const a4 = await db.order.findUnique({ where: { id: o4.body.order.id } });
    ok(f4.status === 400 && a4.status === "PAID" && (await stockOf(s.pA.id)) === b4, "시드페이 취소 실패 → 주문·재고 그대로", f4.status);
    s.o4 = o4.body.order.id;
  }

  console.log("\n[B-4] 취소된 주문은 결제 안 함");
  {
    const o = await order(s, s.sellerA.id, s.pA.id, 1);
    const { voidPendingOrder } = R("@/lib/orderStock");
    await voidPendingOrder(o.body.order.id);
    as(s.uBuyer, "BUYER");
    const pr = await call(prepareRoute().POST(json({ orderId: o.body.order.id, payMethod: "CARD" })));
    ok(pr.status === 400 && pr.body?.code === "ORDER_CLOSED", "취소된 주문 결제 준비 → 400", pr.body);
    const ord = await db.order.findUnique({ where: { id: o.body.order.id } });
    pg.approvals = 0;
    const rs = await call(resultRoute().POST(form({ resultCd: "0000", tid: "T1", mid: "m", orderId: ord.orderNumber, amount: String(n(ord.finalAmount)), mbsReserved: ord.id, approvalUrl: "https://pay.seedpayments.co.kr/a" })));
    const a1 = await db.order.findUnique({ where: { id: ord.id } });
    ok(pg.approvals === 0 && a1.status === "CANCELLED" && a1.paymentStatus !== "COMPLETED", "취소된 주문에 결제 통지 → 승인 안 함, 주문 취소 그대로", { approvals: pg.approvals, status: a1.status });
    ok(/status=fail/.test(rs.text), "구매자에게 실패 화면");

    const pay = (ord: any, tid: string) => call(resultRoute().POST(form({ resultCd: "0000", tid, mid: "m", orderId: ord.orderNumber, amount: String(n(ord.finalAmount)), mbsReserved: ord.id, approvalUrl: "https://pay.seedpayments.co.kr/a" })));
    const fresh = async () => { const o = await order(s, s.sellerA.id, s.pA.id, 1); return db.order.findUnique({ where: { id: o.body.order.id } }); };

    // 승인하는 사이 구매자가 취소를 눌러도, 승인 요청 전에 주문을 잡아 두므로 취소는 미뤄지고 결제가 완료된다
    const ord2 = await fresh();
    const stockBefore = await stockOf(s.pA.id);
    pg.cancels = [];
    let during: any;
    pg.approvalHook = async () => { during = await voidPendingOrder(ord2.id); };
    const rs2 = await pay(ord2, "T2");
    pg.approvalHook = null;
    const a2 = await db.order.findUnique({ where: { id: ord2.id } });
    ok(during === "VERIFY", "승인 중에는 취소하지 않고 확인 중으로 답함", during);
    ok(a2.status === "PAID" && a2.paymentStatus === "COMPLETED" && !/status=fail/.test(rs2.text), "승인된 결제는 정상 주문으로 완료", a2.status);
    ok(pg.cancels.length === 0 && await stockOf(s.pA.id) === stockBefore, "카드 취소 없음, 재고는 팔린 상태 그대로", pg.cancels);

    // 그래도 승인 도중 주문이 취소된 상태가 되면(본사가 직접 정리 등) 카드를 자동 취소하고, 실패하면 본사에 알린다
    for (const [code, tid] of [["0000", "T2A"], ["9999", "T2B"]]) {
      const ordX = await fresh();
      const before = await stockOf(s.pA.id);
      pg.cancels = []; alerts.length = 0; pg.cancelResult = code;
      pg.approvalHook = async () => { await voidPendingOrder(ordX.id, {}, "seedpay", true); };
      const rsX = await pay(ordX, tid);
      pg.approvalHook = null; pg.cancelResult = "0000";
      const aX = await db.order.findUnique({ where: { id: ordX.id } });
      const name = code === "0000" ? "자동 취소 성공" : "자동 취소 실패";
      ok(aX.status === "CANCELLED" && aX.paymentStatus !== "COMPLETED" && /status=fail/.test(rsX.text), `${name}: 취소된 주문은 결제 완료로 바뀌지 않음`, aX.status);
      ok(pg.cancels.length === 1 && n(pg.cancels[0].ccAmt) === n(ordX.finalAmount) && await stockOf(s.pA.id) === before + 1, `${name}: 카드 전액 취소 요청 1회, 재고 한 번만 복원`, pg.cancels);
      ok(alerts.length === (code === "0000" ? 0 : 1) && alerts.every((x) => x.message.includes(tid) && x.message.includes("환불")), `${name}: 본사 환불 알림 ${code === "0000" ? "없음" : "1건"}`, alerts);
    }

    // 정상 결제
    const o3 = await order(s, s.sellerA.id, s.pA.id, 1);
    const ord3 = await db.order.findUnique({ where: { id: o3.body.order.id } });
    const sb3 = await stockOf(s.pA.id);
    const rs3 = await call(resultRoute().POST(form({ resultCd: "0000", tid: "T3", mid: "m", orderId: ord3.orderNumber, amount: String(n(ord3.finalAmount)), mbsReserved: ord3.id, approvalUrl: "https://pay.seedpayments.co.kr/a" })));
    const a3 = await db.order.findUnique({ where: { id: ord3.id } });
    ok(a3.status === "PAID" && a3.paymentStatus === "COMPLETED" && (await stockOf(s.pA.id)) === sb3, "정상 결제는 그대로 결제 완료", a3.status);
    ok(/checkout\/complete\?orderId=/.test(rs3.text) && !/status=fail/.test(rs3.text), "성공 화면");
    const rs3b = await call(resultRoute().POST(form({ resultCd: "9999", tid: "T3", mid: "m", orderId: ord3.orderNumber, amount: String(n(ord3.finalAmount)), mbsReserved: ord3.id })));
    ok((await db.order.findUnique({ where: { id: ord3.id } })).paymentStatus === "COMPLETED" && !/status=fail/.test(rs3b.text), "중복 통지(9999)가 와도 결제 완료 유지");
    // 금액 불일치는 예전처럼 실패
    const o5 = await order(s, s.sellerA.id, s.pA.id, 1);
    const ord5 = await db.order.findUnique({ where: { id: o5.body.order.id } });
    pg.approvals = 0;
    await call(resultRoute().POST(form({ resultCd: "0000", tid: "T5", mid: "m", orderId: ord5.orderNumber, amount: "100", mbsReserved: ord5.id, approvalUrl: "https://pay.seedpayments.co.kr/a" })));
    ok(pg.approvals === 0 && (await db.order.findUnique({ where: { id: ord5.id } })).status === "PENDING", "금액 불일치는 승인 없이 거절하고 주문은 결제 대기로 유지");
  }

  console.log("\n[B-5] 할인 상한");
  {
    const z = await order(s, s.sellerA.id, s.pAfree.id, 1, s.cA100.code);
    ok(z.status === 400 && z.body?.code === "ZERO_AMOUNT", "100% 쿠폰 + 무료배송 → 0원 주문 막음", z.body);
    ok(!(await ucOf(s.cA100.id, s.uBuyer.id)), "막힌 주문은 쿠폰도 쓰지 않음");
    const w = await order(s, s.sellerA.id, s.pA.id, 1, s.cA100.code);
    ok(w.status === 201 && n(w.body.order.finalAmount) === 3000, "100% 쿠폰 + 배송비 3,000 → 배송비만 결제", w.body?.order);
    await db.sellerProfile.update({ where: { id: s.sellerA.id }, data: { cartDiscountEnabled: true, cartDiscountRate: 50, cartDiscountThreshold: 1000 } });
    const c = await order(s, s.sellerA.id, s.pAfree.id, 2, s.cA60.code);
    ok(c.status === 400 && c.body?.code === "ZERO_AMOUNT", "장바구니 50% + 쿠폰 60% (합 110%) → 0원이라 막음", c.body);
    const d = await order(s, s.sellerA.id, s.pA.id, 2, s.cA60.code);
    ok(d.status === 201 && n(d.body.order.finalAmount) === 3000 && n(d.body.order.discountAmount) === 20000, "합 110% + 배송비 → 할인은 상품 금액(20,000)까지만", d.body?.order);
    await db.sellerProfile.update({ where: { id: s.sellerA.id }, data: { cartDiscountEnabled: false } });
    as(s.uA, "SELLER");
    const lv = await call(liveRoute().POST(new Request("http://localhost/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "쿠폰시험", coupon: { code: `${TAG}X150`, discountType: "PERCENT", discountValue: 150 } }) })));
    ok(lv.status === 400 && !(await db.liveCoupon.findUnique({ where: { code: `${TAG}X150` } })), "라이브 만들기 쿠폰 150% → 400, 방송·쿠폰 안 만듦", lv.body);
  }

  console.log("\n[B-6] 스마트로 결제 실패 정리");
  {
    const before = await stockOf(s.pA.id);
    const reused = await order(s, s.sellerA.id, s.pA.id, 1, s.cA.code);
    ok(reused.status === 409 && !reused.body.order, "이미 쓴 쿠폰 코드로 새 주문을 만들 수 없음");
    const o = await order(s, s.sellerA.id, s.pA.id, 1);
    const ord = await db.order.findUnique({ where: { id: o.body.order.id } });
    ok(await stockOf(s.pA.id) === before - 1, "주문으로 재고 1 감소");
    const r = await call(smartroResult().POST(form({ ResultCode: "9999", ResultMsg: "실패", Tid: "S1", Moid: ord.orderNumber, MallReserved: ord.id })));
    const a = await db.order.findUnique({ where: { id: ord.id } });
    ok(a.status === "CANCELLED" && a.paymentStatus === "FAILED" && (await stockOf(s.pA.id)) === before, "실패 → 주문 취소 + 재고 복원(예전에는 재고가 묶였음)", { status: a.status });
  }

  console.log("\n[B-7] 더미 데이터 API 실서버 차단");
  {
    const prev = process.env.NODE_ENV;
    (process.env as any).NODE_ENV = "production";
    as(s.uAdmin, "SUPER_ADMIN");
    const before = await db.order.count();
    const r1 = await call(seedDataRoute().POST());
    const r2 = await call(seedDummyRoute().POST(new Request("http://x", { method: "POST" })));
    (process.env as any).NODE_ENV = prev;
    ok(r1.status === 403 && r2.status === 403 && (await db.order.count()) === before, "실서버 설정에서 더미 데이터 2종 모두 403, 주문 안 생김", [r1.status, r2.status]);
  }

  console.log("\n[B-8] 부분환불 — 배송비 뺀 상품 결제액 기준");
  {
    // 셀러 직접 상품 10,000 + 배송비 3,000, 수수료 5% → 9,450
    const o = await order(s, s.sellerA.id, s.pA.id, 1);
    await markPaid(o.body.order.id);
    const id = o.body.order.id;
    const line = async () => (await settlement.getSellerSettlementSummary(s.sellerA.id, fees)).orders.find((x: any) => x.orderId === id);
    ok((await line()).settlementAmount === 9450, "환불 전 셀러 정산 9,450", (await line())?.settlementAmount);
    const prev = (await settlement.getSellerSettlementSummary(s.sellerA.id, fees, { orderId: id, additionalRefund: 5000 })).orders.find((x: any) => x.orderId === id);
    ok(prev.projectedPartialDeduction === 4725, "취소 전 안내: 5,000원 환불 시 4,725원 차감", prev.projectedPartialDeduction);
    as(s.uAdmin, "SUPER_ADMIN");
    await call(adminCancel(({ orderId: id, partialAmount: 5000 })));
    ok((await line()).settlementAmount === 4725, "5,000원 환불 뒤 셀러 정산 4,725 (= 9,450 × 50%) — 어제 방식이면 5,815", (await line())?.settlementAmount);
    // 추천 수수료(상품 10,000 × 10% = 1,000) → 절반
    const ref = await db.referralCommission.findFirst({ where: { orderId: id } });
    ok(ref && n(ref.commissionAmount) === 500, "추천 수수료 1,000 → 500 (상품 기준 50%)", ref?.commissionAmount);
    await call(adminCancel(({ orderId: id, partialAmount: 6000 })));
    const l2 = await line();
    ok(l2 && l2.settlementAmount === 0, "누적 11,000 환불(상품 10,000 + 배송비 1,000) → 셀러 정산 0원", l2?.settlementAmount);
    const ref2 = await db.referralCommission.findFirst({ where: { orderId: id } });
    ok(ref2.status === "CANCELLED", "추천 수수료도 취소");
    // 배송비 없는 주문은 예전과 같음
    const f = await order(s, s.sellerA.id, s.pAfree.id, 2);
    await markPaid(f.body.order.id);
    await call(adminCancel(({ orderId: f.body.order.id, partialAmount: 5000 })));
    const lf = (await settlement.getSellerSettlementSummary(s.sellerA.id, fees)).orders.find((x: any) => x.orderId === f.body.order.id);
    ok(lf.settlementAmount === Math.round(20000 * 0.945 * 0.75), "배송비 없는 주문: 20,000 중 5,000 환불 → 14,175 (예전과 같음)", lf.settlementAmount);
  }
}

main()
  .catch((e) => { fail++; console.error("시뮬레이션 오류:", e); })
  .finally(async () => {
    console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
    await db.$disconnect();
    process.exit(fail ? 1 : 0);
  });
