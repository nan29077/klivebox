// @ts-nocheck — 개발용 시뮬레이션(빌드 타입 검사 제외). 로컬 시뮬레이션 DB에서만 실행한다.
// K 브랜드몰 돈 나누기(2026-11-30): 카드 결제 수수료를 먼저 빼고 → K 라이브 박스 수수료·셀러 적립금·에이전시/파트너 수수료 → 나머지 본사
//   설정 변경은 새 주문부터, 취소·반품은 빠짐, 파트너 수수료 정산·정산 후 반품 차감, 적립금 부담(본사/K 라이브 박스) 바꾸기
import "../klivebox-sim-guard.cjs";
import "./react-cache-for-sim.cjs";
import { PrismaClient } from "@/generated/prisma";
import { joinMall, placeOrder, markOrderPaid, confirmOrder, cancelOrder, partnerMallSettlementSummary, settlePartnerMall } from "@/lib/mall/core";
import { brandMallSplit } from "@/lib/mall/brandSplit";
import { agencyReport, kstMonth } from "@/lib/agency";
import { saveFeeConfig } from "@/lib/feeSettings";

const url = process.env.KLIVEBOX_DATABASE_URL || "";
// 몰 표 전체와 mall.*·fee.* 설정을 지우므로 개발 DB(klivebox_dev)에서는 실행하지 않는다.
if (/\/klivebox_dev(\?|$)/.test(url)) throw new Error("개발 DB 자료를 지우는 시뮬레이션입니다. 별도 DB(예: klivebox_sim)를 만든 뒤 KLIVEBOX_DATABASE_URL을 그 DB로 바꿔 실행하세요.");
if (!/localhost|127\.0\.0\.1/.test(url)) throw new Error("시뮬레이션은 로컬 DB에서만 실행합니다.");
const db = new PrismaClient();

// 2026-12 몰 판매가는 인터넷 최저가(쿠팡·네이버)와 방송 기준가가 있어야 정해진다(lib/klivebox/prices).
// 예전 시뮬레이션 금액을 그대로 쓰도록 정상가 = 인터넷 최저가, 방송 기준가 = 정상가의 절반으로 넣는다.
const mkProduct = async (args: any) => {
  const p = await db["mallProduct"].create(args);
  const list = Number(args.data.listPrice);
  await db.mallProductMarketPrice.upsert({ where: { productId: p.id }, create: { productId: p.id, coupangPrice: list, coupangSource: "MANUAL", naverPrice: list, naverSource: "MANUAL" }, update: { coupangPrice: list, naverPrice: list } });
  await db.mallLivePrice.upsert({ where: { productId: p.id }, create: { productId: p.id, livePrice: Math.floor(list / 2) }, update: { livePrice: Math.floor(list / 2) } });
  return p;
};
let pass = 0, fail = 0;
const ok = (c: boolean, label: string, d?: unknown) => { if (c) { pass++; console.log("  ✔", label); } else { fail++; console.log("  ✘", label, d === undefined ? "" : JSON.stringify(d)); } };
const n = (v: unknown) => Number(v ?? 0);
const setS = async (key: string, value: string) => db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
const sumCheck = (s: any) => s.cardFee + s.kliveboxRevenue + s.rewardByKlivebox + (s.reward - s.rewardByKlivebox) + s.agencyFee + s.partnerFee + s.hqSettle === s.sales + s.shipping;

async function reset() {
  for (const t of ["mall_partner_rewards", "mall_order_attributions", "mall_point_ledger", "mall_rewards", "mall_cs_requests", "mall_order_items", "mall_orders", "mall_cart_items", "mall_members", "mall_seller_codes", "mall_seller_rates", "mall_products", "mall_product_market_prices", "mall_live_prices", "mall_categories", "mall_seller_tags", "mall_agencies", "klivebox_partner_info", "test_accounts"])
    await db.$executeRawUnsafe(`DELETE FROM ${t}`).catch(() => {});
  await db.sellerProfile.deleteMany({ where: { slug: { startsWith: "bs-" } } });
  await db.middleAdminProfile.deleteMany({ where: { user: { email: { endsWith: "@bs.local" } } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@bs.local" } } });
  await db.setting.deleteMany({ where: { OR: [{ key: { startsWith: "mall." } }, { key: { startsWith: "fee." } }] } });
}
const mk = (name: string, role = "BUYER") => db.user.create({ data: { email: `${name.toLowerCase()}@bs.local`, name, role } });
let seq = 0;
const join = (u: any, code: string) => joinMall(db, u.id, code, { phone: "0108800" + String(1000 + ++seq).slice(-4), source: "KAKAO" });
const buy = async (u: any, productId: string, quantity = 1) => {
  const o = await placeOrder(db, { userId: u.id, items: [{ productId, quantity }] });
  await markOrderPaid(db, o.id, { pgProvider: "SIM" });
  return db.mallOrder.findUnique({ where: { id: o.id } });
};
const pr = (orderId: string) => db.mallPartnerReward.findMany({ where: { orderId } });
const rw = (orderId: string) => db.mallReward.findMany({ where: { orderId } });

async function main() {
  await reset();
  console.log("\n[준비] 파트너 P 소속 셀러 S, 에이전시 AG 소속 셀러 S2, 테스트 계정 셀러 T(파트너 P 소속), 상품 P1 30,000 / P2 12,000");
  const PU = await mk("P", "MIDDLE_ADMIN");
  const mp = await db.middleAdminProfile.create({ data: { userId: PU.id, name: "파트너P", isActive: true, isApproved: true } });
  const S = await mk("S", "SELLER");
  const sp = await db.sellerProfile.create({ data: { userId: S.id, slug: "bs-s", shopName: "S샵", middleAdminId: mp.id } });
  const S2 = await mk("S2", "SELLER");
  const sp2 = await db.sellerProfile.create({ data: { userId: S2.id, slug: "bs-s2", shopName: "S2샵" } });
  const ag = await db.mallAgency.create({ data: { name: "에이전시AG", code: "AGBS01" } });
  await db.mallSellerTag.create({ data: { userId: S2.id, agencyId: ag.id } });
  const T = await mk("T", "SELLER");
  const tp = await db.sellerProfile.create({ data: { userId: T.id, slug: "bs-t", shopName: "T샵", middleAdminId: mp.id } });
  await db.testAccount.create({ data: { userId: T.id, label: "테스트 셀러" } });
  const P1 = await mkProduct({ data: { name: "P1 앰플", listPrice: 30000, supplyPrice: 15000 } });
  const P2 = await mkProduct({ data: { name: "P2 크림", listPrice: 12000, supplyPrice: 6000 } });
  await db.mallSellerCode.create({ data: { sellerId: sp.id, code: "BSS", name: "S 코드" } });
  await db.mallSellerCode.create({ data: { sellerId: sp2.id, code: "BSS2", name: "S2 코드" } });
  await db.mallSellerCode.create({ data: { sellerId: tp.id, code: "BST", name: "T 코드" } });
  const [A, B, C, D] = await Promise.all(["A", "B", "C", "D"].map((x) => mk(x)));
  await join(A, "BSS"); await join(B, "BSS2"); await join(C, "BST"); await join(D, "BSS");

  console.log("\n[1] 기본값: 카드 2.86% · K 라이브 박스 3% · 셀러 적립 10% · 파트너 2% · 에이전시 2% · 적립금 부담 본사");
  const o1 = await buy(A, P1.id, 2); // 54,000
  ok(n(o1.cardRateSnap) === 2.86 && n(o1.hqRateSnap) === 3 && o1.partnerUserIdSnap === PU.id && n(o1.partnerRateSnap) === 2 && o1.rewardPayerSnap === "HQ", "A 주문: 주문 당시 율 기록(카드 2.86·K 라이브 박스 3·파트너 P 2%·부담 본사)", o1);
  const r1 = await rw(o1.id), p1 = await pr(o1.id);
  ok(r1.length === 1 && n(r1[0].baseAmount) === 52456 && n(r1[0].amount) === 5245, "셀러 적립 = (54,000 − 1,544) × 10% = 5,245", r1);
  ok(p1.length === 1 && p1[0].partnerUserId === PU.id && n(p1[0].baseAmount) === 52456 && n(p1[0].amount) === 1049 && p1[0].status === "PENDING", "파트너 P 수수료 = 52,456 × 2% = 1,049 (적립 예정)", p1);
  await markOrderPaid(db, o1.id);
  ok((await pr(o1.id)).length === 1 && (await rw(o1.id)).length === 1, "결제 완료가 두 번 와도 한 번만 생김");
  let s = await brandMallSplit(db);
  ok(s.sales === 54000 && s.cardFee === 1544 && s.netBase === 52456 && s.hqFee === 1574 && s.reward === 5245 && s.partnerFee === 1049 && s.agencyFee === 0 && s.hqSettle === 44588 && s.kliveboxRevenue === 1574, "나누기: 카드 1,544 / K 라이브 박스 1,574 / 적립 5,245 / 파트너 1,049 / 본사 44,588", s);
  ok(sumCheck(s), "합계 확인: 카드 + K 라이브 박스 + 적립 + 에이전시 + 파트너 + 본사 = 결제 금액");

  console.log("\n[2] 에이전시 소속 셀러 S2 + 배송비 3,000");
  const o2 = await buy(B, P2.id, 1); // 10,800 + 3,000
  ok(n(o2.agencyRateSnap) === 2 && o2.agencyIdSnap === ag.id && o2.partnerUserIdSnap === null, "B 주문: 에이전시 2% 기록, 파트너 없음", o2);
  ok((await pr(o2.id)).length === 0 && n((await rw(o2.id))[0]?.amount) === 1049, "파트너 수수료 없음, 셀러 적립 (10,800 − 309) × 10% = 1,049");
  s = await brandMallSplit(db);
  // o2: 카드 309 + 배송 86, 기준 10,491, K 라이브 박스 315, 적립 1,049, 에이전시 210, 본사 10,491−315−1,049−210+2,914 = 11,831
  ok(s.agencyFee === 210 && s.cardFee === 1544 + 395 && s.hqSettle === 44588 + 11831 && s.shipping === 3000, "에이전시 210(기준 10,491 × 2%), 배송비 3,000 − 카드 86 = 2,914는 본사 정산", s);
  ok(sumCheck(s), "합계 확인(배송비 포함)");
  const rep = await agencyReport(db, kstMonth(), { agencyId: ag.id });
  const row = (rep.rows ?? rep.agencies ?? rep).find?.((r: any) => r.id === ag.id) ?? (rep.rows ?? [])[0];
  ok(row && n(row.mallSales) === 10491, "에이전시 화면 K 브랜드몰 매출 = 카드 수수료 뺀 10,491", row ? { mallSales: row.mallSales } : rep);

  console.log("\n[3] 테스트 계정 셀러 T(파트너 P 소속) 회원 주문");
  const o3 = await buy(C, P2.id, 1);
  ok(o3.partnerUserIdSnap === null && (await pr(o3.id)).length === 0, "테스트 셀러 판매분은 파트너 수수료 없음", o3);

  console.log("\n[4] 설정 바꾸기 → 새 주문부터 (카드 3% · K 라이브 박스 4% · 파트너 P 1.5% · 적립금 부담 K 라이브 박스)");
  await saveFeeConfig({ cardRate: 3, mallPlatformRate: 4, mallRewardPayer: "KLIVEBOX" });
  await db.kliveboxPartnerInfo.upsert({ where: { middleAdminId: mp.id }, update: { mallRate: 1.5 }, create: { middleAdminId: mp.id, mallRate: 1.5 } });
  const before = await brandMallSplit(db);
  ok(before.hqSettle === s.hqSettle && before.hqFee === s.hqFee && before.cardFee === s.cardFee, "이미 받은 주문은 주문 당시 값 그대로", before);
  const o4 = await buy(D, P1.id, 1); // 27,000
  ok(n(o4.cardRateSnap) === 3 && n(o4.hqRateSnap) === 4 && n(o4.partnerRateSnap) === 1.5 && o4.rewardPayerSnap === "KLIVEBOX", "새 주문: 카드 3 · K 라이브 박스 4 · 파트너 1.5 · 부담 K 라이브 박스", o4);
  const r4 = await rw(o4.id), p4 = await pr(o4.id);
  ok(n(r4[0]?.amount) === 2619 && n(p4[0]?.amount) === 393, "적립 (27,000 − 810) × 10% = 2,619 · 파트너 26,190 × 1.5% = 393", { r: r4[0]?.amount, p: p4[0]?.amount });
  const after = await brandMallSplit(db);
  ok(after.rewardByKlivebox === 2619 && after.kliveboxRevenue === before.kliveboxRevenue + 1048 - 2619 && after.hqSettle === before.hqSettle + (26190 - 1048 - 393) + (n(o4.shippingFee) - Math.round(n(o4.shippingFee) * 0.03)), "적립금을 K 라이브 박스가 내면 K 라이브 박스 수익에서 빠지고 본사 정산에는 안 빠짐", { a: after, b: before });
  ok(sumCheck(after), "합계 확인(설정 바꾼 뒤)");

  console.log("\n[5] 취소·반품, 파트너 수수료 정산");
  await cancelOrder(db, o4.id, { byUserId: D.id });
  ok((await pr(o4.id))[0]?.status === "CANCELLED", "취소 → 파트너 수수료 취소");
  const afterCancel = await brandMallSplit(db);
  ok(afterCancel.hqSettle === before.hqSettle && afterCancel.partnerFee === before.partnerFee && afterCancel.orderCount === before.orderCount, "취소한 주문은 나누기에서 빠짐", afterCancel);
  let [ps] = await partnerMallSettlementSummary(db, PU.id);
  ok(ps.pending === 1049 && ps.payable === 0, "파트너 P: 적립 예정 1,049 (취소분 제외)", ps);
  await confirmOrder(db, o1.id);
  [ps] = await partnerMallSettlementSummary(db, PU.id);
  ok(ps.payable === 1049 && ps.pending === 0, "구매 확정 → 정산 가능 1,049", ps);
  await settlePartnerMall(db, PU.id);
  [ps] = await partnerMallSettlementSummary(db, PU.id);
  ok(ps.payable === 0 && ps.settledTotal === 1049, "정산 처리 → 정산 완료 1,049", ps);
  await cancelOrder(db, o1.id, { reason: "반품" });
  [ps] = await partnerMallSettlementSummary(db, PU.id);
  ok(ps.clawback === 1049 && ps.net === -1049, "정산 후 반품 → 다음 정산에서 1,049 차감", ps);

  console.log("\n[6] 입력 확인");
  const bad = async (raw: any, label: string) => { try { await saveFeeConfig(raw); ok(false, label); } catch (e) { ok(/숫자|골라/.test((e as Error).message), label, (e as Error).message); } };
  await bad({ cardRate: 11 }, "카드 수수료 10% 넘으면 거부");
  await bad({ cardRate: "abc" }, "카드 수수료 숫자 아니면 거부");
  await bad({ mallRewardPayer: "X" }, "적립금 부담 값 확인");
  await bad({ partnerMallRate: 31 }, "파트너 수수료 30% 넘으면 거부");
  const cfg = await saveFeeConfig({ cardRate: "", partnerMallRate: "", mallRewardPayer: "HQ" });
  ok(cfg.cardRate === 2.86 && !cfg.cardRateSet && cfg.partnerMallRate === 2 && cfg.mallRewardPayer === "HQ", "비우면 기본값(2.86% · 2% · 본사)으로", cfg);

  // 주문 후 에이전시와 수수료가 바뀌어도 결제일에 다시 배분하지 않는다.
  await db.kliveboxAgencyPartner.create({ data: { agencyId: ag.id, middleAdminId: mp.id, rate: 0.5, status: "APPROVED" } });
  await db.mallSellerTag.create({ data: { userId: S.id, agencyId: ag.id } });
  const purchase = await placeOrder(db, { userId: A.id, items: [{ productId: P1.id, quantity: 1 }] });
  await db.mallSellerTag.update({ where: { userId: S.id }, data: { agencyId: null } });
  await db.sellerProfile.update({ where: { id: sp.id }, data: { middleAdminId: null } });
  await markOrderPaid(db, purchase.id);
  const share = await db.kliveboxPartnerAgencyOrder.findUniqueOrThrow({ where: { channel_orderId: { channel: "MALL", orderId: purchase.id } } });
  const partner = (await pr(purchase.id))[0];
  ok(share.agencyId === ag.id && share.middleAdminId === mp.id && n(share.rate) === 0.5, "소속 해제 전 주문은 원래 에이전시·파트너·율 유지");
  ok(partner.partnerUserId === PU.id && n(share.fixedFee) === Math.round(n(partner.baseAmount) * .005) && n(partner.amount) + n(share.fixedFee) === Math.round(n(partner.baseAmount) * n(purchase.partnerRateSnap) / 100), "주문 당시 배분율로 원 단위 합계 일치");
  try {
    await cancelOrder(db, purchase.id, { pendingOnly: true });
    ok(false, "결제 뒤 대기 주문 자동 취소 차단");
  } catch (e) { ok(e.status === 409, "결제 뒤 대기 주문 자동 취소 차단"); }
  ok((await db.mallOrder.findUniqueOrThrow({ where: { id: purchase.id } })).status === "PAID" && (await pr(purchase.id))[0].status === "PENDING", "늦은 자동 취소 후 결제·정산 유지");

  let refunds = 0;
  const decline = async () => { throw new Error("모의 취소 거절"); };
  try { await cancelOrder(db, purchase.id, { refundPayment: decline }); } catch (e) { if (e.message !== "모의 취소 거절") throw e; }
  ok((await db.mallOrder.findUniqueOrThrow({ where: { id: purchase.id } })).status === "PAID", "PG 취소 실패 시 주문·정산 롤백");
  const refundPayment = async () => { refunds++; };
  await Promise.all([cancelOrder(db, purchase.id, { refundPayment }), cancelOrder(db, purchase.id, { refundPayment })]);
  ok(refunds === 1 && (await pr(purchase.id))[0].status === "CANCELLED", "동시 전액 취소 시 카드 취소·정산 회수 1회");

  console.log(`\n결과: ✔ ${pass} / ✘ ${fail}`);
  await db.$disconnect();
  if (fail) process.exit(1);
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
