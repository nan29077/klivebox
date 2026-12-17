// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외). 실행 방법은 docs/MALL.md 참고.
// 폐쇄몰 시뮬레이션: 캡틴 → 크루A → 크루B → 크루C, 포인트, 취소·반품, 정산, 동시성
// 별도 시뮬레이션 DB(로컬 mariadb)에서만 실행한다.
import "../klivebox-sim-guard.cjs";
import "./react-cache-for-sim.cjs";
import { PrismaClient } from "@/generated/prisma";
import { parseMallExcel } from "@/lib/mall/excel";
import { worstCaseMargin } from "@/lib/mall/pricing";
import { MALL_RATE_DEFAULTS, validateMallRates, validateSellerOverride } from "@/lib/mall/rates";
import {
  joinMall, lookupCode, setMemberBenefit, placeOrder, markOrderPaid, confirmOrder, cancelOrder, advanceOrder,
  adjustPoints, captainSettlementSummary, settleCaptain, MallError,
} from "@/lib/mall/core";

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
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail ?? ""); }
};
const n = (v: unknown) => Number(v ?? 0);
async function expectErr(p: Promise<unknown>, label: string, contains?: string) {
  try { await p; ok(false, label, "오류가 나야 하는데 성공함"); }
  catch (e) { ok(e instanceof MallError && (!contains || e.message.includes(contains)), label, (e as Error).message); }
}
const points = async (userId: string) => n((await db.mallMember.findUnique({ where: { userId } }))?.pointBalance);
const ledgerSum = async (userId: string) => n((await db.mallPointLedger.aggregate({ where: { userId }, _sum: { delta: true } }))._sum.delta);

async function reset() {
  for (const t of ["mall_point_ledger", "mall_rewards", "mall_cs_requests", "mall_order_items", "mall_orders", "mall_cart_items", "mall_members", "mall_seller_codes", "mall_seller_rates", "mall_products", "mall_product_market_prices", "mall_live_prices", "mall_categories"])
    await db.$executeRawUnsafe(`DELETE FROM ${t}`);
  await db.$executeRawUnsafe(`DELETE FROM mall_personal_invites`);
  await db.sellerProfile.deleteMany({ where: { slug: { startsWith: "sim-" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@sim.local" } } });
  await db.setting.deleteMany({ where: { key: { startsWith: "mall." } } });
  await db.setting.deleteMany({ where: { key: { startsWith: "fee." } } }); // 카드 결제 수수료 기본 2.86%
}
const mkUser = (name: string, role: "SELLER" | "BUYER" = "BUYER") =>
  db.user.create({ data: { email: `${name.toLowerCase()}@sim.local`, name, role } });

async function main() {
  await reset();
  console.log("\n[준비] 셀러 S·S2, 회원 A~H, 상품 P1(정상가 30,000/공급 15,000/재고 10), P2(12,000/6,000/재고 무제한)");
  console.log("  공통 비율(기본값): 셀러 단계 할인 10%·적립 10% / 셀러 본인 구매 10% (크루 초대 혜택은 철회)");
  const S = await mkUser("S", "SELLER");
  const sp = await db.sellerProfile.create({ data: { userId: S.id, slug: "sim-s", shopName: "캡틴샵" } });
  const S2 = await mkUser("S2", "SELLER");
  const sp2 = await db.sellerProfile.create({ data: { userId: S2.id, slug: "sim-s2", shopName: "VIP샵" } });
  const [A, B, C, D, E, F, G] = await Promise.all(["A", "B", "C", "D", "E", "F", "G"].map((x) => mkUser(x)));
  const [A2, B2] = await Promise.all(["A2", "B2"].map((x) => mkUser(x)));
  const P1 = await mkProduct({ data: { name: "P1 앰플", listPrice: 30000, supplyPrice: 15000, stock: 10 } });
  const P2 = await mkProduct({ data: { name: "P2 크림", listPrice: 12000, supplyPrice: 6000 } });
  await db.mallSellerCode.create({ data: { sellerId: sp.id, code: "CAPT10", name: "구독자 쿠폰", isCoupon: true, maxUses: 3 } });
  await db.mallSellerCode.create({ data: { sellerId: sp2.id, code: "VIP", name: "VIP 코드" } });

  // 전화번호: 사람마다 다른 번호(카카오·네이버로 받은 번호처럼 확인된 번호로 가정)
  const PH: Record<string, string> = {};
  let seq = 0;
  const ph = (u: { id: string }) => (PH[u.id] ??= "0109000" + String(1000 + ++seq).slice(-4));
  const jm = (u: { id: string }, code?: string | null, phone?: string | null) => joinMall(db, u.id, code ?? null, phone === null ? null : { phone: phone ?? ph(u), source: "KAKAO" });
  const [H, L] = await Promise.all(["H", "L"].map((x) => mkUser(x)));

  console.log("\n[1] 가입·소속 (셀러 쿠폰·코드로만, 전화번호 1개당 1명)");
  await expectErr(jm(A, "NOSUCHCODE", null), "번호 없어도 잘못된 코드는 먼저 알려 줌(문자 인증 전에)", "등록되지 않은");
  await expectErr(jm(A, "capt10", null), "확인된 전화번호 없이 가입 차단", "PHONE_REQUIRED");
  const mA = await jm(A, "capt10");
  ok(mA.entryType === "SELLER" && mA.captainSellerId === sp.id && mA.phone === ph(A) && mA.phoneSource === "KAKAO", "A: 셀러 S 코드(소문자 입력) → S 소속, 번호 저장");
  await expectErr(jm(B, mA.inviteCode), "회원끼리 초대 코드로 가입 차단(크루 초대 철회)", "지금 쓸 수 없어요");
  await expectErr(jm(D), "코드 없이 가입 차단", "코드");
  await expectErr(jm(D, "   "), "빈 코드 가입 차단", "코드");
  await expectErr(jm(A, "VIP"), "A: 소속 변경 시도 차단(평생 소속)", "이미 소속이 정해진");
  await expectErr(jm(G, "NOPE99"), "없는 코드 차단", "등록되지 않은");
  const mS = await joinMall(db, S.id, "CAPT10");
  ok(mS.entryType === "SELF" && mS.captainSellerId === sp.id, "셀러 S는 코드·번호와 관계없이 셀러 본인 구매 회원(SELF)");
  await expectErr(jm(G, mS.inviteCode), "셀러 본인 회원의 내부 코드로도 가입 차단", "쓸 수 없어요");
  await jm(B, "CAPT10");
  await jm(D, "CAPT10");
  await expectErr(jm(E, "CAPT10"), "E: 선착순 3명 소진 후 차단", "소진");
  ok((await db.mallSellerCode.findUnique({ where: { code: "CAPT10" } }))?.usedCount === 3, "쿠폰 사용 수 3");
  await expectErr(jm(C, "VIP", ph(A)), "이미 몰 회원인 번호로 다른 계정 가입 차단", "이미 등록된");
  const [X, Y] = await Promise.all(["X", "Y"].map((x) => mkUser(x)));
  const dup = await Promise.allSettled([jm(X, "VIP", "01077770000"), jm(Y, "VIP", "01077770000")]);
  ok(dup.filter((r) => r.status === "fulfilled").length === 1, "같은 번호로 동시에 두 계정 가입 → 1명만 성공", dup.map((d) => d.status));
  for (let i = 0; i < 3; i++) await jm(await mkUser("V" + i), "VIP");
  ok((await db.mallSellerCode.findUnique({ where: { code: "VIP" } }))?.usedCount === 4, "인원 제한을 비워 둔 코드는 무제한 가입(동시 가입 실패분은 세지 않음)");
  await jm(C, "VIP");
  await jm(E, "VIP");

  console.log("\n[1-2] 1인 전용 초대(받은 번호로만 1번)");
  const vip = await db.mallSellerCode.findUnique({ where: { code: "VIP" } });
  const pH = "01055551234";
  await db.mallPersonalInvite.create({ data: { token: "PTESTTOKEN01", sellerId: sp2.id, codeId: vip!.id, phone: pH, expiresAt: new Date(Date.now() + 86400_000) } });
  await db.mallPersonalInvite.create({ data: { token: "PTESTOLD0001", sellerId: sp2.id, codeId: vip!.id, phone: "01055550000", expiresAt: new Date(Date.now() - 1000) } });
  const lk = await lookupCode(db, "ptesttoken01");
  ok(lk.kind === "SELLER" && lk.personalPhone === pH && lk.sellerId === sp2.id, "토큰 확인 → 셀러 S2·받은 번호", lk);
  await expectErr(jm(H, "PTESTTOKEN01", "01055559999"), "다른 번호 계정은 1인 초대 사용 불가", "초대받은 분");
  const usedBefore = (await db.mallSellerCode.findUnique({ where: { code: "VIP" } }))!.usedCount;
  const mH = await jm(H, "PTESTTOKEN01", pH);
  ok(mH.entryType === "SELLER" && mH.captainSellerId === sp2.id, "받은 번호 계정 → S2 소속");
  ok((await db.mallPersonalInvite.findUnique({ where: { token: "PTESTTOKEN01" } }))?.usedByUserId === H.id, "초대 사용 처리(누가 썼는지 기록)");
  ok((await db.mallSellerCode.findUnique({ where: { code: "VIP" } }))!.usedCount === usedBefore + 1, "1인 초대도 기준 코드 사용 수에 포함");
  await expectErr(jm(F, "PTESTTOKEN01", "01055551111"), "이미 쓴 1인 초대 재사용 차단", "이미 사용한");
  await expectErr(jm(F, "PTESTOLD0001", "01055550000"), "기간 지난 1인 초대 차단", "기간이 지난");

  console.log("\n[2] A(셀러 단계) 주문: P1 x2 → 정상가 60,000 / 10% 할인 / 무료배송");
  const o1 = await placeOrder(db, { userId: A.id, items: [{ productId: P1.id, quantity: 2 }] });
  ok(n(o1.listAmount) === 60000 && n(o1.discountAmount) === 6000 && n(o1.itemAmount) === 54000 && n(o1.shippingFee) === 0 && n(o1.finalAmount) === 54000 && n(o1.rewardRate) === 10, "금액: 60,000 → 54,000, 배송비 0, 적립률 10% 기록", o1);
  ok(n((await db.mallProduct.findUnique({ where: { id: P1.id } }))?.stock) === 8, "P1 재고 10 → 8");
  ok((await db.mallReward.count({ where: { orderId: o1.id } })) === 0, "결제 전에는 수익 없음");
  await markOrderPaid(db, o1.id, { pgProvider: "SIM" });
  await markOrderPaid(db, o1.id, { pgProvider: "SIM" });
  const r1 = await db.mallReward.findMany({ where: { orderId: o1.id } });
  ok(r1.length === 1 && r1[0].type === "CAPTAIN_COMMISSION" && r1[0].beneficiaryUserId === S.id && n(r1[0].baseAmount) === 52456 && n(r1[0].amount) === 5245 && r1[0].status === "PENDING", "결제 완료(2번 호출) → 54,000 − 카드 수수료 1,544 = 52,456의 10% → 셀러 S 적립 5,245 대기 1건", r1);
  await advanceOrder(db, o1.id, "PREPARING", { externalOrderNo: "IZ-1" });
  await advanceOrder(db, o1.id, "SHIPPING", { courier: "CJ", trackingNo: "123" });
  await expectErr(advanceOrder(db, o1.id, "PREPARING"), "배송 단계 역행 차단");
  await advanceOrder(db, o1.id, "DELIVERED");
  await confirmOrder(db, o1.id, A.id);
  ok((await db.mallReward.findUnique({ where: { id: r1[0].id } }))?.status === "CONFIRMED", "구매 확정 → 셀러 적립 확정");

  console.log("\n[3] B(셀러 S 코드) 주문: P2 x1 → 12,000 / 10% 할인 / 배송비 3,000 / 셀러 적립만");
  const o2 = await placeOrder(db, { userId: B.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(o2.discountRate) === 10 && n(o2.itemAmount) === 10800 && n(o2.shippingFee) === 3000 && n(o2.finalAmount) === 13800, "금액: 10,800 + 배송 3,000 = 13,800", o2);
  await markOrderPaid(db, o2.id);
  const r2 = await db.mallReward.findMany({ where: { orderId: o2.id } });
  ok(r2.length === 1 && r2[0].type === "CAPTAIN_COMMISSION" && r2[0].beneficiaryUserId === S.id && n(r2[0].amount) === 1049, "셀러 S 적립 1,049 대기((10,800 − 카드 수수료 309)의 10%)", r2);
  ok((await db.mallReward.count({ where: { type: "CREW_POINT" } })) === 0, "회원 포인트 적립(크루 초대)은 생기지 않음");

  console.log("\n[4] 예전 크루 회원(철회 전 데이터)이 있어도 혜택 없음");
  await db.mallMember.create({ data: { userId: L.id, inviteCode: "LEGACY01", entryType: "CREW", inviterUserId: A.id, discountRate: 10 } });
  const oL = await placeOrder(db, { userId: L.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(oL.discountRate) === 0 && oL.entryType === "NONE" && oL.rewardRate === null, "크루 회원 주문: 할인 0%, 적립 대상 아님", oL);
  await markOrderPaid(db, oL.id);
  ok((await db.mallReward.count({ where: { orderId: oL.id } })) === 0, "크루 회원 주문 → 누구에게도 적립 없음");

  console.log("\n[5] 관리자 지급 포인트로 결제 + 결제 후 취소");
  await adjustPoints(db, A.id, 540, "이벤트 지급");
  const o4 = await placeOrder(db, { userId: A.id, items: [{ productId: P2.id, quantity: 1 }], pointRequested: 99999 });
  ok(n(o4.itemAmount) === 10800 && n(o4.pointUsed) === 540 && n(o4.finalAmount) === 10800 + 3000 - 540, "할인 → 포인트(보유 540만 사용) → 결제 13,260", o4);
  ok((await points(A.id)) === 0, "포인트 즉시 차감");
  await markOrderPaid(db, o4.id);
  const r4 = await db.mallReward.findFirst({ where: { orderId: o4.id } });
  ok(n(r4?.amount) === 1050 && n(r4?.baseAmount) === 10503, "포인트 540 사용 후 상품에 배분된 카드 수수료 297원, 셀러 적립 1,050원", r4);
  await expectErr(cancelOrder(db, o4.id, { byUserId: B.id }), "남의 주문 취소 차단");
  await cancelOrder(db, o4.id, { byUserId: A.id, reason: "단순 변심" });
  ok((await points(A.id)) === 540, "취소 → 사용 포인트 540 환급");
  ok((await db.mallReward.findFirst({ where: { orderId: o4.id } }))?.status === "CANCELLED", "취소 → 셀러 적립 회수");
  const again = await cancelOrder(db, o4.id, { byUserId: A.id });
  ok(again?.status === "CANCELLED" && (await points(A.id)) === 540, "같은 주문 다시 취소해도 중복 환급 없음");

  console.log("\n[6] 회원가 해제·복구(셀러는 자기 회원만)");
  await expectErr(setMemberBenefit(db, { memberUserId: B.id, actorUserId: S2.id, revoke: true, sellerId: sp2.id }), "다른 셀러 회원은 해제 불가", "내가 데려온");
  await expectErr(setMemberBenefit(db, { memberUserId: S.id, actorUserId: S.id, revoke: true }), "셀러 본인 계정 해제 불가", "셀러 본인");
  await setMemberBenefit(db, { memberUserId: B.id, actorUserId: S.id, revoke: true, reason: "링크 무단 사용", sellerId: sp.id });
  const oRv = await placeOrder(db, { userId: B.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(oRv.discountRate) === 0 && n(oRv.itemAmount) === 12000 && oRv.entryType === "NONE" && oRv.rewardRate === null, "해제된 B: 정상가 12,000, 적립 대상 아님", oRv);
  await markOrderPaid(db, oRv.id);
  ok((await db.mallReward.count({ where: { orderId: oRv.id } })) === 0, "해제된 회원 주문 → 셀러 적립 없음");
  await setMemberBenefit(db, { memberUserId: B.id, actorUserId: S.id, revoke: false, sellerId: sp.id });
  const oRs = await placeOrder(db, { userId: B.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(oRs.discountRate) === 10 && n(oRs.rewardRate) === 10, "복구 → 다시 10% 할인·적립", oRs);
  await cancelOrder(db, oRs.id, { byUserId: B.id });
  // 관리자가 해제한 회원은 셀러가 복구·덮어쓰기 불가
  await setMemberBenefit(db, { memberUserId: B.id, actorUserId: "admin-x", revoke: true, reason: "관리자 판단" });
  await expectErr(setMemberBenefit(db, { memberUserId: B.id, actorUserId: S.id, revoke: false, sellerId: sp.id }), "관리자가 해제한 회원은 셀러가 복구 불가", "관리자만");
  await expectErr(setMemberBenefit(db, { memberUserId: B.id, actorUserId: S.id, revoke: true, sellerId: sp.id }), "관리자 해제를 셀러가 덮어쓰기 불가", "이미 관리자");
  ok((await db.mallMember.findUnique({ where: { userId: B.id } }))?.benefitRevokedBy === "admin-x", "해제한 사람(관리자) 기록 유지");
  await setMemberBenefit(db, { memberUserId: B.id, actorUserId: "admin-x", revoke: false });
  ok(!(await db.mallMember.findUnique({ where: { userId: B.id } }))?.benefitRevokedAt, "관리자는 복구 가능");

  console.log("\n[8] 셀러 정산과 정산 후 반품(차감)");
  let [sum] = await captainSettlementSummary(db, sp.id);
  ok(sum.payable === 5245 && sum.pending === 1049, "정산 가능 5,245 / 확정 대기 1,049(결제 완료 B 주문)", sum);
  await settleCaptain(db, sp.id);
  [sum] = await captainSettlementSummary(db, sp.id);
  ok(sum.payable === 0 && sum.settledTotal === 5245, "정산 처리 후 정산 가능 0, 누적 5,245", sum);
  await expectErr(settleCaptain(db, sp.id), "정산할 금액 없으면 차단");
  await cancelOrder(db, o1.id, { reason: "반품" });
  [sum] = await captainSettlementSummary(db, sp.id);
  ok(sum.clawback === 5245 && sum.net === -5245, "정산 후 반품 → 다음 정산에서 5,245 차감", sum);
  ok(n((await db.mallProduct.findUnique({ where: { id: P1.id } }))?.stock) === 10, "반품 → P1 재고 10 복구");

  console.log("\n[9] 재고·동시 주문");
  await expectErr(placeOrder(db, { userId: E.id, items: [{ productId: P1.id, quantity: 11 }] }), "재고 초과 주문 차단", "재고");
  const res = await Promise.allSettled([
    placeOrder(db, { userId: D.id, items: [{ productId: P1.id, quantity: 6 }] }),
    placeOrder(db, { userId: E.id, items: [{ productId: P1.id, quantity: 6 }] }),
  ]);
  const okCount = res.filter((r) => r.status === "fulfilled").length;
  const stock = n((await db.mallProduct.findUnique({ where: { id: P1.id } }))?.stock);
  ok(okCount === 1 && stock === 4, "재고 10에 6개씩 동시 주문 → 1건만 성공, 재고 4", { okCount, stock });
  await expectErr(placeOrder(db, { userId: F.id, items: [{ productId: P2.id, quantity: 1 }] }), "가입하지 않은 회원은 주문 불가", "회원");
  await db.mallProduct.update({ where: { id: P2.id }, data: { isSoldOut: true } });
  await expectErr(placeOrder(db, { userId: D.id, items: [{ productId: P2.id, quantity: 1 }] }), "품절 상품 주문 차단", "품절");
  await db.mallProduct.update({ where: { id: P2.id }, data: { isSoldOut: false } });

  console.log("\n[10] 포인트 전액 결제(0원) + 동시 포인트 사용");
  await adjustPoints(db, G.id, 1, "x").catch(() => null); // G는 회원 아님 → 실패
  await jm(G, "VIP");
  await adjustPoints(db, G.id, 20000, "이벤트 지급");
  const o7 = await placeOrder(db, { userId: G.id, items: [{ productId: P2.id, quantity: 1 }], pointRequested: 20000 });
  ok(o7.status === "PAID" && n(o7.finalAmount) === 0 && n(o7.pointUsed) === 13800, "10,800 + 배송 3,000 = 포인트 13,800, 결제 0원 → 바로 결제 완료", o7);
  ok((await db.mallReward.findFirst({ where: { orderId: o7.id } }))?.beneficiaryUserId === S2.id, "G를 데려온 셀러 S2에게만 적립");
  const both = await Promise.allSettled([
    placeOrder(db, { userId: G.id, items: [{ productId: P2.id, quantity: 1 }], pointRequested: 6200 }),
    placeOrder(db, { userId: G.id, items: [{ productId: P2.id, quantity: 1 }], pointRequested: 6200 }),
  ]);
  ok((await points(G.id)) >= 0, "남은 6,200P로 동시 2건 사용해도 잔액 음수 안 됨", { g: await points(G.id), both: both.map((b) => b.status) });

  console.log("\n[11] 셀러별 지정 비율이 공통값보다 우선");
  await db.mallSellerRate.create({ data: { sellerId: sp2.id, discountRate: 15, commissionRate: 12 } });
  const mA2 = await jm(A2, "VIP");
  await expectErr(jm(B2, mA2.inviteCode), "A2 내부 코드로 B2 가입 불가(크루 초대 철회)", "쓸 수 없어요");
  const o8 = await placeOrder(db, { userId: A2.id, items: [{ productId: P1.id, quantity: 1 }] });
  ok(n(o8.discountRate) === 15 && n(o8.itemAmount) === 25500 && n(o8.rewardRate) === 12, "S2가 데려온 A2: 셀러별 할인 15% (25,500), 적립률 12%", o8);
  await markOrderPaid(db, o8.id);
  ok(n((await db.mallReward.findFirst({ where: { orderId: o8.id } }))?.amount) === 2972, "S2 적립 (25,500 − 카드 수수료 729)의 12% = 2,972");
  await db.mallSellerRate.update({ where: { sellerId: sp2.id }, data: { discountRate: null } });
  const o10 = await placeOrder(db, { userId: A2.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(o10.discountRate) === 10 && n(o10.rewardRate) === 12, "셀러별 할인율을 비우면 공통 10%, 적립률 12%는 유지", o10);

  console.log("\n[12] 셀러 본인 구매");
  const o11 = await placeOrder(db, { userId: S2.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(o11.discountRate) === 10 && o11.entryType === "SELF", "S2 본인 구매: 가입 없이 자동, 공통 셀러 구매 할인 10%", o11);
  await db.mallSellerRate.update({ where: { sellerId: sp2.id }, data: { selfDiscountRate: 25 } });
  const o12 = await placeOrder(db, { userId: S2.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(o12.discountRate) === 25 && n(o12.itemAmount) === 9000, "셀러별 본인 구매 할인 25% 우선 (9,000)", o12);
  await markOrderPaid(db, o12.id);
  ok((await db.mallReward.count({ where: { orderId: o12.id } })) === 0, "셀러 본인 구매는 적립 없음");

  console.log("\n[13] 비율 변경은 다음 주문부터 (이미 주문한 건은 그대로)");
  const before = await placeOrder(db, { userId: A.id, items: [{ productId: P2.id, quantity: 1 }] });
  await db.setting.createMany({ data: [{ key: "mall.captainDiscountRate", value: "8" }, { key: "mall.captainCommissionRate", value: "7" }, { key: "mall.crewDiscountRate", value: "6" }, { key: "mall.crewPointRate", value: "3" }] });
  await markOrderPaid(db, before.id);
  const rb = await db.mallReward.findFirst({ where: { orderId: before.id } });
  ok(n(before.discountRate) === 10 && n(rb?.rate) === 10, "변경 전 주문은 결제가 나중이어도 할인 10%·적립 10% 유지", rb);
  const after = await placeOrder(db, { userId: A.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(after.discountRate) === 8 && n(after.rewardRate) === 7, "변경 후 A 주문: 할인 8%·적립 7%", after);
  const afterL = await placeOrder(db, { userId: L.id, items: [{ productId: P2.id, quantity: 1 }] });
  ok(n(afterL.discountRate) === 0, "예전 크루 설정값(6%)을 넣어도 크루 회원 할인 없음", afterL);
  await db.setting.deleteMany({ where: { key: { startsWith: "mall." } } });
  await db.setting.deleteMany({ where: { key: { startsWith: "fee." } } }); // 카드 결제 수수료 기본 2.86%

  console.log("\n[14] 장부 정합성");
  for (const u of [A, B, C, D, E, G, A2, L]) {
    const bal = await points(u.id), led = await ledgerSum(u.id);
    ok(bal === led, `${u.name}: 잔액 ${bal} = 장부 합계 ${led}`);
  }
  console.log("\n[15] 옵션 가격은 서버 값만 사용");
  const P3 = await mkProduct({ data: { name: "P3 쿠션", listPrice: 20000, supplyPrice: 9000, options: JSON.stringify([{ label: "21호", extraPrice: 0 }, { label: "대용량", extraPrice: 5000 }, { label: "품절색", extraPrice: 0, soldOut: true }]) } });
  await expectErr(placeOrder(db, { userId: E.id, items: [{ productId: P3.id, quantity: 1 }] }), "옵션 있는 상품을 옵션 없이 주문 차단", "옵션");
  await expectErr(placeOrder(db, { userId: E.id, items: [{ productId: P3.id, quantity: 1, optionLabel: "가짜옵션" }] }), "없는 옵션 차단", "옵션");
  await expectErr(placeOrder(db, { userId: E.id, items: [{ productId: P3.id, quantity: 1, optionLabel: "품절색" }] }), "품절 옵션 차단", "품절");
  const oo = await placeOrder(db, { userId: E.id, items: [{ productId: P3.id, quantity: 2, optionLabel: "대용량", extraPrice: 0 } as any] });
  const it10 = await db.mallOrderItem.findFirst({ where: { orderId: oo.id } });
  ok(n(it10?.unitListPrice) === 25000 && n(oo.discountRate) === 10 && n(it10?.unitPrice) === 22500, "옵션 추가금 5,000 반영(클라이언트가 보낸 값 무시), 10% 할인 단가 22,500", it10);
  await expectErr(placeOrder(db, { userId: E.id, items: [{ productId: P2.id, quantity: 0 }] }), "수량 0 차단", "수량");

  console.log("\n[16] 엑셀 행 검증");
  const ex = parseMallExcel([
    { 상품코드: "IZ-1", 상품명: "앰플", 정상가: "38,000", 공급가: 19000, 옵션: "로즈:0|레드:1,000원", 재고: "" },
    { 상품코드: "IZ-1", 상품명: "중복", 정상가: 1000, 공급가: 500 },
    { 상품명: "", 정상가: "", 공급가: "" },
    { 상품명: "역마진", 정상가: 1000, 공급가: 2000 },
    { 상품명: "가격없음", 공급가: 100 },
  ]);
  ok(ex.items.length === 1 && ex.items[0].listPrice === 38000 && ex.items[0].options[1].extraPrice === 1000 && ex.items[0].stock === null, "정상 행: 쉼표·원 표기 숫자 처리, 옵션 파싱, 빈 재고 = 무제한", ex.items[0]);
  ok(ex.errors.length === 3 && ex.errors.some((e) => e.includes("중복")) && ex.errors.some((e) => e.includes("공급가가 정상가보다")), "오류 행 3건(중복 코드·역마진·정상가 없음), 빈 줄은 무시", ex.errors);

  console.log("\n[17] 비율 검증·마진 경고");
  ok(validateMallRates({ ...MALL_RATE_DEFAULTS, captainDiscountRate: -1 }).errors.length === 1, "음수 비율 저장 거부");
  ok(validateSellerOverride({ discountRate: "", commissionRate: 12, selfDiscountRate: null }).value.discountRate === null && validateSellerOverride({ discountRate: 95 }).errors.length === 1, "셀러별 값: 빈 칸 = 공통값, 범위 밖 거부");
  ok(validateMallRates({ ...MALL_RATE_DEFAULTS, crewPointRate: 120 }).errors.length === 1, "범위 밖 비율 저장 거부");
  const wm = worstCaseMargin(30000, 15000, MALL_RATE_DEFAULTS);
  ok(wm.margin === 9300 && !wm.warn, "정상가 30,000/공급가 15,000 → 최악 마진 9,300원", wm);
  ok(worstCaseMargin(30000, 15000, MALL_RATE_DEFAULTS, { maxDiscount: 15, maxCommission: 12 }).margin === 7440, "셀러별 최대 할인 15%·적립 12% 반영 → 7,440원");
  ok(worstCaseMargin(10000, 9000, MALL_RATE_DEFAULTS).warn, "공급가가 높은 상품은 손해 경고");

  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
  await db.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
